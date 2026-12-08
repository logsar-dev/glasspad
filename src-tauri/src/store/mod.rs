pub mod backups;
pub mod derive;
pub mod id;
pub mod migrations;
pub mod search;
pub mod stickies;

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::platform;
use crate::store::derive::{derive_preview, derive_title, detect_has_tasks};
use crate::store::id::{new_uuid_v7, now_unix_ms};
use crate::store::migrations::{apply_migrations, SCHEMA_VERSION_KEY};
use crate::store::search::build_fts_prefix_query;
pub use crate::store::stickies::StickyRecord;

pub const DB_FILENAME: &str = "glassnotes.db";
const WELCOME_SEEDED_KEY: &str = "welcome_seeded";

pub fn welcome_note_body(is_macos: bool) -> String {
    let (primary, global_mod) = if is_macos {
        ("Cmd", "Ctrl+Option")
    } else {
        ("Ctrl", "Ctrl+Alt")
    };

    format!(
        "# Welcome to Glass Notes

Your frosted-glass notepad that stays out of your way until you need it.

## Getting Started
- Notes are stored locally as plain **Markdown** and autosaved automatically.
- Click checkboxes right inside your notes:
  - [ ] Create a new note (`{primary}+N`)
  - [ ] Float the main window above other apps (`{primary}+Shift+F`)
  - [ ] Pop a note out as a tinted sticky window (`{primary}+Shift+S`)
  - [ ] Drag and drop `.md`, `.txt`, `.json`, or a backdrop image onto this window
  - [x] Open Glass Notes for the first time

## Shortcuts
- `{primary}+N` — New note
- `{primary}+W` — Close active tab
- `{primary}+F` — Focus search
- `{primary}+\\` — Show or hide sidebar
- `{primary}+,` — Open Settings
- `{primary}+Shift+P` — Pin or unpin the active note
- `{primary}+Shift+F` — Float on Top
- `{primary}+Shift+S` — Pop out as sticky
- `Ctrl+Tab` / `Ctrl+Shift+Tab` — Switch tabs
- `{global_mod}+N` — Global quick sticky note
- `{global_mod}+S` — Global show or hide all stickies
"
    )
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Note {
    pub id: String,
    pub title: String,
    pub body: String,
    pub pinned: bool,
    pub has_tasks: bool,
    pub created_at: i64,
    pub updated_at: i64,
    pub deleted_at: Option<i64>,
}

/// Lightweight list item returned by `list_notes` and `search_notes` so the
/// sidebar does not transfer full note bodies over IPC.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct NoteListItem {
    pub id: String,
    pub title: String,
    pub preview: String,
    pub pinned: bool,
    pub has_tasks: bool,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NoteFilter {
    #[default]
    All,
    Pinned,
    Tasks,
}

pub struct Store {
    conn: Mutex<Connection>,
    app_data_dir: Option<PathBuf>,
}

impl Store {
    pub fn open(app_data_dir: &Path) -> Result<Self, String> {
        fs::create_dir_all(app_data_dir)
            .map_err(|err| format!("Failed to create app data directory: {err}"))?;

        let db_path = app_data_dir.join(DB_FILENAME);
        let mut conn = Connection::open(&db_path)
            .map_err(|err| format!("Failed to open database '{}': {err}", db_path.display()))?;

        configure_connection(&conn)?;
        apply_migrations(&mut conn)?;

        Ok(Self {
            conn: Mutex::new(conn),
            app_data_dir: Some(app_data_dir.to_path_buf()),
        })
    }

    #[cfg(test)]
    pub fn open_in_memory() -> Result<Self, String> {
        let mut conn = Connection::open_in_memory()
            .map_err(|err| format!("Failed to open in-memory database: {err}"))?;

        configure_connection(&conn)?;
        apply_migrations(&mut conn)?;

        Ok(Self {
            conn: Mutex::new(conn),
            app_data_dir: None,
        })
    }

    fn lock_conn(&self) -> Result<MutexGuard<'_, Connection>, String> {
        self.conn
            .lock()
            .map_err(|_| "Database connection mutex was poisoned".to_string())
    }

    /// Seeds a welcome note once on a fresh install. Recorded in
    /// `workspace.welcome_seeded` so deleting all notes later never resurrects it.
    pub fn seed_welcome_note_if_needed(&self) -> Result<Option<Note>, String> {
        let already_seeded = self.get_workspace(WELCOME_SEEDED_KEY)?.is_some();
        if already_seeded {
            return Ok(None);
        }

        let existing_count: i64 = {
            let conn = self.lock_conn()?;
            conn.query_row("SELECT COUNT(*) FROM notes", [], |row| row.get(0))
                .map_err(|err| format!("Failed to count existing notes: {err}"))?
        };

        self.set_workspace(WELCOME_SEEDED_KEY, &json!(true))?;

        if existing_count > 0 {
            return Ok(None);
        }

        self.create_note(Some(welcome_note_body(platform::is_macos())))
            .map(Some)
    }

    pub fn list_notes(&self, filter: NoteFilter) -> Result<Vec<NoteListItem>, String> {
        let conn = self.lock_conn()?;
        // Read only a short leading snippet from SQLite so large bodies are not
        // copied into memory when rendering the sidebar list.
        let sql = match filter {
            NoteFilter::All => {
                "SELECT id, title, substr(body, 1, 1024), pinned, has_tasks, created_at, updated_at
                 FROM notes
                 WHERE deleted_at IS NULL
                 ORDER BY pinned DESC, updated_at DESC, id DESC"
            }
            NoteFilter::Pinned => {
                "SELECT id, title, substr(body, 1, 1024), pinned, has_tasks, created_at, updated_at
                 FROM notes
                 WHERE deleted_at IS NULL AND pinned = 1
                 ORDER BY updated_at DESC, id DESC"
            }
            NoteFilter::Tasks => {
                "SELECT id, title, substr(body, 1, 1024), pinned, has_tasks, created_at, updated_at
                 FROM notes
                 WHERE deleted_at IS NULL AND has_tasks = 1
                 ORDER BY pinned DESC, updated_at DESC, id DESC"
            }
        };

        let mut stmt = conn
            .prepare(sql)
            .map_err(|err| format!("Failed to prepare list_notes query: {err}"))?;

        let rows = stmt
            .query_map([], list_item_from_row)
            .map_err(|err| format!("Failed to execute list_notes query: {err}"))?;

        let mut items = Vec::new();
        for row in rows {
            items.push(row.map_err(|err| format!("Failed to decode note list row: {err}"))?);
        }

        Ok(items)
    }

    /// Returns the `limit` most recently updated active notes (regardless of pin
    /// status) for quick access menus such as the system tray.
    pub fn list_recent_notes(&self, limit: usize) -> Result<Vec<NoteListItem>, String> {
        let conn = self.lock_conn()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, title, substr(body, 1, 1024), pinned, has_tasks, created_at, updated_at
                 FROM notes
                 WHERE deleted_at IS NULL
                 ORDER BY updated_at DESC, id DESC
                 LIMIT ?1",
            )
            .map_err(|err| format!("Failed to prepare list_recent_notes query: {err}"))?;

        let rows = stmt
            .query_map([limit as i64], list_item_from_row)
            .map_err(|err| format!("Failed to execute list_recent_notes query: {err}"))?;

        let mut items = Vec::new();
        for row in rows {
            items.push(row.map_err(|err| format!("Failed to decode recent note row: {err}"))?);
        }
        Ok(items)
    }

    pub fn get_note(&self, id: &str) -> Result<Option<Note>, String> {
        let conn = self.lock_conn()?;
        get_note_by_id(&conn, id)
    }

    pub fn create_note(&self, body: Option<String>) -> Result<Note, String> {
        let conn = self.lock_conn()?;
        let body = body.unwrap_or_default();
        let id = new_uuid_v7();
        let title = derive_title(&body);
        let has_tasks = detect_has_tasks(&body);
        let now = now_unix_ms();

        conn.execute(
            "INSERT INTO notes (id, title, body, pinned, has_tasks, created_at, updated_at, deleted_at)
             VALUES (?1, ?2, ?3, 0, ?4, ?5, ?6, NULL)",
            params![id, title, body, i64::from(has_tasks), now, now],
        )
        .map_err(|err| format!("Failed to create note: {err}"))?;

        Ok(Note {
            id,
            title,
            body,
            pinned: false,
            has_tasks,
            created_at: now,
            updated_at: now,
            deleted_at: None,
        })
    }

    pub fn update_note(&self, id: &str, body: String) -> Result<Note, String> {
        let conn = self.lock_conn()?;
        let title = derive_title(&body);
        let has_tasks = detect_has_tasks(&body);
        let now = now_unix_ms();

        let affected = conn
            .execute(
                "UPDATE notes
                 SET title = ?1, body = ?2, has_tasks = ?3, updated_at = ?4
                 WHERE id = ?5 AND deleted_at IS NULL",
                params![title, body, i64::from(has_tasks), now, id],
            )
            .map_err(|err| format!("Failed to update note '{id}': {err}"))?;

        if affected == 0 {
            return Err(format!("Note '{id}' not found"));
        }

        get_note_by_id(&conn, id)?.ok_or_else(|| format!("Note '{id}' not found after update"))
    }

    pub fn pin_note(&self, id: &str, pinned: bool) -> Result<Note, String> {
        let conn = self.lock_conn()?;
        let now = now_unix_ms();

        let affected = conn
            .execute(
                "UPDATE notes
                 SET pinned = ?1, updated_at = ?2
                 WHERE id = ?3 AND deleted_at IS NULL",
                params![i64::from(pinned), now, id],
            )
            .map_err(|err| format!("Failed to update pin state for note '{id}': {err}"))?;

        if affected == 0 {
            return Err(format!("Note '{id}' not found"));
        }

        get_note_by_id(&conn, id)?.ok_or_else(|| format!("Note '{id}' not found after pin update"))
    }

    pub fn duplicate_note(&self, id: &str) -> Result<Note, String> {
        let conn = self.lock_conn()?;
        let source = get_note_by_id(&conn, id)?
            .filter(|note| note.deleted_at.is_none())
            .ok_or_else(|| format!("Note '{id}' not found"))?;

        let new_id = new_uuid_v7();
        let title = derive_title(&source.body);
        let has_tasks = detect_has_tasks(&source.body);
        let now = now_unix_ms();

        conn.execute(
            "INSERT INTO notes (id, title, body, pinned, has_tasks, created_at, updated_at, deleted_at)
             VALUES (?1, ?2, ?3, 0, ?4, ?5, ?6, NULL)",
            params![new_id, title, source.body, i64::from(has_tasks), now, now],
        )
        .map_err(|err| format!("Failed to duplicate note '{id}': {err}"))?;

        Ok(Note {
            id: new_id,
            title,
            body: source.body,
            pinned: false,
            has_tasks,
            created_at: now,
            updated_at: now,
            deleted_at: None,
        })
    }

    pub fn delete_note(&self, id: &str) -> Result<(), String> {
        let conn = self.lock_conn()?;
        let now = now_unix_ms();

        let affected = conn
            .execute(
                "UPDATE notes
                 SET deleted_at = ?1, updated_at = ?2
                 WHERE id = ?3 AND deleted_at IS NULL",
                params![now, now, id],
            )
            .map_err(|err| format!("Failed to soft-delete note '{id}': {err}"))?;

        if affected == 0 {
            return Err(format!("Note '{id}' not found"));
        }

        // Remove any sticky row for the deleted note so it does not reopen on launch.
        stickies::delete_sticky(&conn, id)?;

        Ok(())
    }

    pub fn restore_note(&self, id: &str) -> Result<Note, String> {
        let conn = self.lock_conn()?;
        let now = now_unix_ms();

        let affected = conn
            .execute(
                "UPDATE notes
                 SET deleted_at = NULL, updated_at = ?1
                 WHERE id = ?2 AND deleted_at IS NOT NULL",
                params![now, id],
            )
            .map_err(|err| format!("Failed to restore note '{id}': {err}"))?;

        if affected == 0 {
            return Err(format!("Deleted note '{id}' not found"));
        }

        get_note_by_id(&conn, id)?.ok_or_else(|| format!("Note '{id}' not found after restore"))
    }

    pub fn search_notes(&self, query: &str) -> Result<Vec<NoteListItem>, String> {
        let Some(fts_query) = build_fts_prefix_query(query) else {
            return Ok(Vec::new());
        };

        let conn = self.lock_conn()?;
        // Weight title matches 5x higher than body matches; BM25 returns lower
        // (more negative) values for stronger matches in SQLite FTS5.
        let mut stmt = conn
            .prepare(
                "SELECT n.id, n.title, substr(n.body, 1, 1024), n.pinned, n.has_tasks, n.created_at, n.updated_at
                 FROM notes_fts
                 JOIN notes n ON n.rowid = notes_fts.rowid
                 WHERE notes_fts MATCH ?1 AND n.deleted_at IS NULL
                 ORDER BY bm25(notes_fts, 5.0, 1.0) ASC, n.pinned DESC, n.updated_at DESC, n.id DESC",
            )
            .map_err(|err| format!("Failed to prepare search query: {err}"))?;

        let rows = stmt
            .query_map([fts_query], list_item_from_row)
            .map_err(|err| format!("Failed to execute search query: {err}"))?;

        let mut items = Vec::new();
        for row in rows {
            items.push(row.map_err(|err| format!("Failed to decode search row: {err}"))?);
        }

        Ok(items)
    }

    pub fn get_workspace(&self, key: &str) -> Result<Option<Value>, String> {
        let conn = self.lock_conn()?;
        let raw: Option<String> = conn
            .query_row("SELECT value FROM workspace WHERE key = ?1", [key], |row| {
                row.get(0)
            })
            .optional()
            .map_err(|err| format!("Failed to read workspace key '{key}': {err}"))?;

        match raw {
            None => Ok(None),
            Some(serialized) => serde_json::from_str(&serialized)
                .map(Some)
                .map_err(|err| format!("Failed to parse workspace key '{key}' JSON: {err}")),
        }
    }

    pub fn set_workspace(&self, key: &str, value: &Value) -> Result<(), String> {
        if key.trim().is_empty() {
            return Err("Workspace key cannot be empty".to_string());
        }
        if key == SCHEMA_VERSION_KEY {
            return Err("Cannot overwrite internal workspace.schema_version".to_string());
        }

        let serialized = serde_json::to_string(value)
            .map_err(|err| format!("Failed to serialize workspace value for '{key}': {err}"))?;

        let conn = self.lock_conn()?;
        conn.execute(
            "INSERT INTO workspace (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, serialized],
        )
        .map_err(|err| format!("Failed to write workspace key '{key}': {err}"))?;

        Ok(())
    }

    /// Permanently removes all soft-deleted notes (`deleted_at IS NOT NULL`).
    pub fn purge_deleted(&self) -> Result<usize, String> {
        let conn = self.lock_conn()?;
        conn.execute("DELETE FROM notes WHERE deleted_at IS NOT NULL", [])
            .map_err(|err| format!("Failed to purge deleted notes: {err}"))
    }

    /// Creates today's backup once per day and rotates old backups down to the newest 7.
    pub fn run_daily_backup(&self) -> Result<Option<PathBuf>, String> {
        let Some(ref app_data_dir) = self.app_data_dir else {
            return Ok(None);
        };
        let conn = self.lock_conn()?;
        backups::run_daily_backup(&conn, app_data_dir)
    }

    pub fn list_stickies(&self) -> Result<Vec<StickyRecord>, String> {
        let conn = self.lock_conn()?;
        stickies::list_stickies(&conn)
    }

    pub fn get_sticky(&self, note_id: &str) -> Result<Option<StickyRecord>, String> {
        let conn = self.lock_conn()?;
        stickies::get_sticky(&conn, note_id)
    }

    pub fn upsert_sticky(&self, record: &StickyRecord) -> Result<StickyRecord, String> {
        let conn = self.lock_conn()?;
        stickies::upsert_sticky(&conn, record)
    }

    pub fn delete_sticky(&self, note_id: &str) -> Result<(), String> {
        let conn = self.lock_conn()?;
        stickies::delete_sticky(&conn, note_id)
    }

    pub fn app_data_dir(&self) -> Option<&Path> {
        self.app_data_dir.as_deref()
    }

    /// Returns all active (non-deleted) notes with full bodies for export.
    pub fn list_all_active_notes(&self) -> Result<Vec<Note>, String> {
        let conn = self.lock_conn()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, title, body, pinned, has_tasks, created_at, updated_at, deleted_at
                 FROM notes
                 WHERE deleted_at IS NULL
                 ORDER BY created_at ASC, id ASC",
            )
            .map_err(|err| format!("Failed to prepare export notes query: {err}"))?;

        let rows = stmt
            .query_map([], note_from_row)
            .map_err(|err| format!("Failed to execute export notes query: {err}"))?;

        let mut notes = Vec::new();
        for row in rows {
            notes.push(row.map_err(|err| format!("Failed to decode export note row: {err}"))?);
        }
        Ok(notes)
    }

    /// Returns all user workspace key/value pairs (excluding internal `schema_version`).
    pub fn list_all_workspace_entries(&self) -> Result<BTreeMap<String, Value>, String> {
        let conn = self.lock_conn()?;
        let mut stmt = conn
            .prepare("SELECT key, value FROM workspace WHERE key != ?1 ORDER BY key ASC")
            .map_err(|err| format!("Failed to prepare export workspace query: {err}"))?;

        let rows = stmt
            .query_map([SCHEMA_VERSION_KEY], |row| {
                let key: String = row.get(0)?;
                let raw: String = row.get(1)?;
                Ok((key, raw))
            })
            .map_err(|err| format!("Failed to execute export workspace query: {err}"))?;

        let mut entries = BTreeMap::new();
        for row in rows {
            let (key, raw) = row.map_err(|err| format!("Failed to decode workspace row: {err}"))?;
            let parsed: Value = serde_json::from_str(&raw)
                .map_err(|err| format!("Failed to parse workspace key '{key}': {err}"))?;
            entries.insert(key, parsed);
        }
        Ok(entries)
    }

    /// Merges an imported workspace snapshot into the existing store, skipping
    /// notes and stickies whose IDs already exist and only filling missing
    /// workspace keys.
    pub fn merge_workspace_snapshot(
        &self,
        notes: &[Note],
        stickies: &[StickyRecord],
        workspace: &BTreeMap<String, Value>,
    ) -> Result<(usize, usize, usize), String> {
        let mut conn = self.lock_conn()?;
        let tx = conn
            .transaction()
            .map_err(|err| format!("Failed to start merge transaction: {err}"))?;

        let mut imported_notes = 0usize;
        let mut skipped_notes = 0usize;

        for note in notes {
            if note.deleted_at.is_some() {
                skipped_notes += 1;
                continue;
            }
            let exists: Option<i64> = tx
                .query_row("SELECT 1 FROM notes WHERE id = ?1", [&note.id], |row| {
                    row.get(0)
                })
                .optional()
                .map_err(|err| format!("Failed to check existing note '{}': {err}", note.id))?;
            if exists.is_some() {
                skipped_notes += 1;
                continue;
            }

            let title = if note.title.trim().is_empty() {
                derive_title(&note.body)
            } else {
                note.title.clone()
            };
            let has_tasks = detect_has_tasks(&note.body);
            tx.execute(
                "INSERT INTO notes (id, title, body, pinned, has_tasks, created_at, updated_at, deleted_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, NULL)",
                params![
                    note.id,
                    title,
                    note.body,
                    i64::from(note.pinned),
                    i64::from(has_tasks),
                    note.created_at,
                    note.updated_at,
                ],
            )
            .map_err(|err| format!("Failed to import note '{}': {err}", note.id))?;
            imported_notes += 1;
        }

        let mut imported_stickies = 0usize;
        for sticky in stickies {
            let note_exists: Option<i64> = tx
                .query_row(
                    "SELECT 1 FROM notes WHERE id = ?1 AND deleted_at IS NULL",
                    [&sticky.note_id],
                    |row| row.get(0),
                )
                .optional()
                .map_err(|err| {
                    format!(
                        "Failed to check note for sticky '{}': {err}",
                        sticky.note_id
                    )
                })?;
            if note_exists.is_none() {
                continue;
            }

            let sticky_exists: Option<i64> = tx
                .query_row(
                    "SELECT 1 FROM stickies WHERE note_id = ?1",
                    [&sticky.note_id],
                    |row| row.get(0),
                )
                .optional()
                .map_err(|err| {
                    format!(
                        "Failed to check existing sticky '{}': {err}",
                        sticky.note_id
                    )
                })?;
            if sticky_exists.is_some() {
                continue;
            }

            stickies::upsert_sticky(&tx, sticky)?;
            imported_stickies += 1;
        }

        for (key, value) in workspace {
            if key.trim().is_empty() || key == SCHEMA_VERSION_KEY {
                continue;
            }
            let exists: Option<i64> = tx
                .query_row("SELECT 1 FROM workspace WHERE key = ?1", [key], |row| {
                    row.get(0)
                })
                .optional()
                .map_err(|err| format!("Failed to check workspace key '{key}': {err}"))?;
            if exists.is_none() {
                let serialized = serde_json::to_string(value)
                    .map_err(|err| format!("Failed to serialize workspace key '{key}': {err}"))?;
                tx.execute(
                    "INSERT INTO workspace (key, value) VALUES (?1, ?2)",
                    params![key, serialized],
                )
                .map_err(|err| format!("Failed to insert workspace key '{key}': {err}"))?;
            }
        }

        tx.commit()
            .map_err(|err| format!("Failed to commit merge transaction: {err}"))?;

        Ok((imported_notes, skipped_notes, imported_stickies))
    }

    /// Replaces all notes, stickies, and user workspace entries with an imported
    /// snapshot. Creates a SQLite backup first (when backed by disk) and rebuilds
    /// the FTS5 index cleanly inside the transaction.
    pub fn replace_workspace_snapshot(
        &self,
        notes: &[Note],
        stickies: &[StickyRecord],
        workspace: &BTreeMap<String, Value>,
    ) -> Result<(usize, usize), String> {
        let mut conn = self.lock_conn()?;
        if let Some(ref app_data_dir) = self.app_data_dir {
            backups::create_timestamped_backup(&conn, app_data_dir, "pre-import", now_unix_ms())?;
        }

        let tx = conn
            .transaction()
            .map_err(|err| format!("Failed to start replace transaction: {err}"))?;

        tx.execute("DELETE FROM stickies", [])
            .map_err(|err| format!("Failed to clear stickies: {err}"))?;
        tx.execute("DELETE FROM notes", [])
            .map_err(|err| format!("Failed to clear notes: {err}"))?;
        tx.execute(
            "DELETE FROM workspace WHERE key != ?1",
            [SCHEMA_VERSION_KEY],
        )
        .map_err(|err| format!("Failed to clear workspace entries: {err}"))?;

        let mut imported_notes = 0usize;
        for note in notes {
            if note.deleted_at.is_some() {
                continue;
            }
            let title = if note.title.trim().is_empty() {
                derive_title(&note.body)
            } else {
                note.title.clone()
            };
            let has_tasks = detect_has_tasks(&note.body);
            tx.execute(
                "INSERT INTO notes (id, title, body, pinned, has_tasks, created_at, updated_at, deleted_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, NULL)",
                params![
                    note.id,
                    title,
                    note.body,
                    i64::from(note.pinned),
                    i64::from(has_tasks),
                    note.created_at,
                    note.updated_at,
                ],
            )
            .map_err(|err| format!("Failed to restore note '{}': {err}", note.id))?;
            imported_notes += 1;
        }

        let mut imported_stickies = 0usize;
        for sticky in stickies {
            let note_exists: Option<i64> = tx
                .query_row(
                    "SELECT 1 FROM notes WHERE id = ?1 AND deleted_at IS NULL",
                    [&sticky.note_id],
                    |row| row.get(0),
                )
                .optional()
                .map_err(|err| {
                    format!("Failed to verify sticky note '{}': {err}", sticky.note_id)
                })?;
            if note_exists.is_none() {
                continue;
            }
            stickies::upsert_sticky(&tx, sticky)?;
            imported_stickies += 1;
        }

        for (key, value) in workspace {
            if key.trim().is_empty() || key == SCHEMA_VERSION_KEY {
                continue;
            }
            let serialized = serde_json::to_string(value)
                .map_err(|err| format!("Failed to serialize workspace key '{key}': {err}"))?;
            tx.execute(
                "INSERT INTO workspace (key, value) VALUES (?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![key, serialized],
            )
            .map_err(|err| format!("Failed to restore workspace key '{key}': {err}"))?;
        }

        // Ensure the contentless/external-content FTS5 index stays perfectly in sync.
        tx.execute("INSERT INTO notes_fts(notes_fts) VALUES('rebuild')", [])
            .map_err(|err| format!("Failed to rebuild FTS5 index after import: {err}"))?;

        tx.commit()
            .map_err(|err| format!("Failed to commit replace transaction: {err}"))?;

        Ok((imported_notes, imported_stickies))
    }
}

fn configure_connection(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA foreign_keys = ON;
         PRAGMA synchronous = NORMAL;
         PRAGMA busy_timeout = 5000;",
    )
    .map_err(|err| format!("Failed to configure SQLite pragmas: {err}"))
}

fn get_note_by_id(conn: &Connection, id: &str) -> Result<Option<Note>, String> {
    conn.query_row(
        "SELECT id, title, body, pinned, has_tasks, created_at, updated_at, deleted_at
         FROM notes
         WHERE id = ?1",
        [id],
        note_from_row,
    )
    .optional()
    .map_err(|err| format!("Failed to fetch note '{id}': {err}"))
}

fn note_from_row(row: &Row<'_>) -> rusqlite::Result<Note> {
    let pinned: i64 = row.get(3)?;
    let has_tasks: i64 = row.get(4)?;
    Ok(Note {
        id: row.get(0)?,
        title: row.get(1)?,
        body: row.get(2)?,
        pinned: pinned != 0,
        has_tasks: has_tasks != 0,
        created_at: row.get(5)?,
        updated_at: row.get(6)?,
        deleted_at: row.get(7)?,
    })
}

fn list_item_from_row(row: &Row<'_>) -> rusqlite::Result<NoteListItem> {
    let snippet: String = row.get(2)?;
    let pinned: i64 = row.get(3)?;
    let has_tasks: i64 = row.get(4)?;
    Ok(NoteListItem {
        id: row.get(0)?,
        title: row.get(1)?,
        preview: derive_preview(&snippet),
        pinned: pinned != 0,
        has_tasks: has_tasks != 0,
        created_at: row.get(5)?,
        updated_at: row.get(6)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Instant, SystemTime, UNIX_EPOCH};

    fn make_temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "glassnotes-test-{label}-{}-{nanos}",
            std::process::id()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn migrates_from_empty_db_and_is_idempotent() {
        let dir = make_temp_dir("migrations");
        let store = Store::open(&dir).unwrap();

        assert_eq!(
            store.get_workspace("schema_version").unwrap(),
            Some(json!(1))
        );

        {
            let conn = store.lock_conn().unwrap();
            let journal_mode: String = conn
                .query_row("PRAGMA journal_mode", [], |row| row.get(0))
                .unwrap();
            assert_eq!(journal_mode.to_ascii_lowercase(), "wal");

            let foreign_keys: i64 = conn
                .query_row("PRAGMA foreign_keys", [], |row| row.get(0))
                .unwrap();
            assert_eq!(foreign_keys, 1);
        }

        // Re-opening applies no duplicate migrations and preserves state.
        let created = store.create_note(Some("Persisted note".into())).unwrap();
        drop(store);

        let reopened = Store::open(&dir).unwrap();
        assert_eq!(
            reopened.get_workspace("schema_version").unwrap(),
            Some(json!(1))
        );
        assert_eq!(reopened.get_note(&created.id).unwrap(), Some(created));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn updates_title_and_has_tasks_and_returns_lightweight_previews() {
        let store = Store::open_in_memory().unwrap();
        let note = store
            .create_note(Some("\n  # First title\nplain body line".into()))
            .unwrap();
        assert_eq!(note.title, "First title");
        assert!(!note.has_tasks);

        let updated = store
            .update_note(&note.id, "## Sprint Plan\n- [ ] Write tests".into())
            .unwrap();
        assert_eq!(updated.title, "Sprint Plan");
        assert!(updated.has_tasks);

        let other = store
            .create_note(Some("Plain note\nSecond line".into()))
            .unwrap();
        store.pin_note(&other.id, true).unwrap();

        let all = store.list_notes(NoteFilter::All).unwrap();
        assert_eq!(all.len(), 2);
        assert_eq!(all[0].id, other.id); // pinned comes first
        assert_eq!(all[0].preview, "Second line");

        let pinned = store.list_notes(NoteFilter::Pinned).unwrap();
        assert_eq!(pinned.len(), 1);
        assert_eq!(pinned[0].id, other.id);

        let tasks = store.list_notes(NoteFilter::Tasks).unwrap();
        assert_eq!(tasks.len(), 1);
        assert_eq!(tasks[0].id, note.id);
        assert_eq!(tasks[0].preview, "- [ ] Write tests");
    }

    #[test]
    fn soft_delete_restore_and_purge() {
        let store = Store::open_in_memory().unwrap();
        let keep = store.create_note(Some("Keep me".into())).unwrap();
        let trash = store.create_note(Some("Delete me".into())).unwrap();

        store.delete_note(&trash.id).unwrap();
        assert_eq!(store.list_notes(NoteFilter::All).unwrap().len(), 1);
        assert!(store.search_notes("Delete").unwrap().is_empty());

        let deleted_row = store.get_note(&trash.id).unwrap().unwrap();
        assert!(deleted_row.deleted_at.is_some());

        let restored = store.restore_note(&trash.id).unwrap();
        assert!(restored.deleted_at.is_none());
        assert_eq!(store.list_notes(NoteFilter::All).unwrap().len(), 2);
        assert_eq!(store.search_notes("Delete").unwrap().len(), 1);

        // Soft-delete again and purge permanently.
        store.delete_note(&trash.id).unwrap();
        let purged = store.purge_deleted().unwrap();
        assert_eq!(purged, 1);
        assert!(store.get_note(&trash.id).unwrap().is_none());
        assert_eq!(store.list_notes(NoteFilter::All).unwrap().len(), 1);
        assert_eq!(store.list_notes(NoteFilter::All).unwrap()[0].id, keep.id);
    }

    #[test]
    fn search_supports_prefix_matching_and_ranks_title_above_body() {
        let store = Store::open_in_memory().unwrap();
        let body_match = store
            .create_note(Some(
                "Weekly log\nDiscussed architecture details today".into(),
            ))
            .unwrap();
        let title_match = store
            .create_note(Some("# Architecture decisions\nShort summary".into()))
            .unwrap();
        let _unrelated = store
            .create_note(Some("Shopping\nApples and coffee".into()))
            .unwrap();

        let results = store.search_notes("archit").unwrap();
        assert_eq!(results.len(), 2);
        assert_eq!(results[0].id, title_match.id);
        assert_eq!(results[0].preview, "Short summary");
        assert_eq!(results[1].id, body_match.id);

        // Updating body updates the FTS index too.
        store
            .update_note(&body_match.id, "Weekly log\nUpdated to groceries".into())
            .unwrap();
        let updated_results = store.search_notes("archit").unwrap();
        assert_eq!(updated_results.len(), 1);
        assert_eq!(updated_results[0].id, title_match.id);
    }

    #[test]
    fn duplicates_note_with_new_id_and_unpinned_state() {
        let store = Store::open_in_memory().unwrap();
        let original = store
            .create_note(Some("# Checklist\n- [ ] Pack laptop".into()))
            .unwrap();
        store.pin_note(&original.id, true).unwrap();

        let copy = store.duplicate_note(&original.id).unwrap();
        assert_ne!(copy.id, original.id);
        assert_eq!(copy.title, original.title);
        assert_eq!(copy.body, original.body);
        assert!(copy.has_tasks);
        assert!(!copy.pinned);

        let reloaded_original = store.get_note(&original.id).unwrap().unwrap();
        assert!(reloaded_original.pinned);
    }

    #[test]
    fn seeds_welcome_note_only_once_on_fresh_install() {
        let store = Store::open_in_memory().unwrap();
        let seeded = store.seed_welcome_note_if_needed().unwrap();
        assert!(seeded.is_some());
        let welcome = seeded.unwrap();
        assert_eq!(welcome.title, "Welcome to Glass Notes");
        assert!(welcome.has_tasks);

        // Deleting the welcome note and calling seed again must not recreate it.
        store.delete_note(&welcome.id).unwrap();
        store.purge_deleted().unwrap();
        assert!(store.seed_welcome_note_if_needed().unwrap().is_none());
        assert!(store.list_notes(NoteFilter::All).unwrap().is_empty());
    }

    #[test]
    fn workspace_round_trips_json_and_protects_schema_version() {
        let store = Store::open_in_memory().unwrap();
        assert_eq!(store.get_workspace("settings").unwrap(), None);

        let payload = json!({ "theme": "dark", "opacity": 0.72 });
        store.set_workspace("settings", &payload).unwrap();
        assert_eq!(store.get_workspace("settings").unwrap(), Some(payload));

        assert!(store.set_workspace("schema_version", &json!(99)).is_err());
    }

    #[test]
    fn backup_creates_readable_copy_and_keeps_newest_seven() {
        let dir = make_temp_dir("backups");
        let store = Store::open(&dir).unwrap();
        let note = store
            .create_note(Some("Backup test note\nImportant data".into()))
            .unwrap();

        let backups_dir = dir.join(backups::BACKUPS_DIR_NAME);
        let dates = [
            "2026-12-01",
            "2026-12-02",
            "2026-12-03",
            "2026-12-04",
            "2026-12-05",
            "2026-12-06",
            "2026-12-07",
            "2026-12-08",
            "2026-12-09",
        ];

        {
            let conn = store.lock_conn().unwrap();
            for date in &dates {
                let created = backups::run_backup_for_date(
                    &conn,
                    &backups_dir,
                    date,
                    backups::MAX_BACKUPS_TO_KEEP,
                )
                .unwrap();
                assert!(created.is_some());
            }

            // Re-running for an existing day skips rewriting the backup file.
            let skipped = backups::run_backup_for_date(
                &conn,
                &backups_dir,
                "2026-12-09",
                backups::MAX_BACKUPS_TO_KEEP,
            )
            .unwrap();
            assert!(skipped.is_none());
        }

        let mut remaining: Vec<String> = fs::read_dir(&backups_dir)
            .unwrap()
            .filter_map(|entry| entry.ok())
            .filter_map(|entry| entry.file_name().into_string().ok())
            .collect();
        remaining.sort();

        assert_eq!(
            remaining,
            vec![
                "glassnotes-2026-12-03.db",
                "glassnotes-2026-12-04.db",
                "glassnotes-2026-12-05.db",
                "glassnotes-2026-12-06.db",
                "glassnotes-2026-12-07.db",
                "glassnotes-2026-12-08.db",
                "glassnotes-2026-12-09.db",
            ]
        );

        // Verify the newest backup is a valid SQLite database containing our note.
        let backup_conn = Connection::open(backups_dir.join("glassnotes-2026-12-09.db")).unwrap();
        let backed_up_title: String = backup_conn
            .query_row("SELECT title FROM notes WHERE id = ?1", [&note.id], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(backed_up_title, "Backup test note");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn lists_and_searches_one_thousand_notes_under_50ms() {
        let store = Store::open_in_memory().unwrap();
        // ~2 KB Markdown body per note to match the realistic Phase 2 performance target.
        let filler_paragraph = "Glass Notes keeps floating frosted-glass Markdown notes local in SQLite with FTS5 full-text search and automatic daily backups. ";
        let filler_block = filler_paragraph.repeat(16); // ~2.1 KB

        {
            let mut conn = store.lock_conn().unwrap();
            let tx = conn.transaction().unwrap();
            for i in 0..1000 {
                let id = new_uuid_v7();
                let body = if i == 777 {
                    format!(
                        "# Quantum roadmap\nDetailed notes about frosted glass rendering\n\n{filler_block}\n- [ ] Verify 1,000-note latency"
                    )
                } else {
                    format!(
                        "# Daily note {i}\nRoutine status update and checklist item {i}\n\n{filler_block}\n- [ ] Task {i}"
                    )
                };
                assert!(body.len() >= 2000);
                let title = derive_title(&body);
                tx.execute(
                    "INSERT INTO notes (id, title, body, pinned, has_tasks, created_at, updated_at, deleted_at)
                     VALUES (?1, ?2, ?3, 0, 1, ?4, ?4, NULL)",
                    params![id, title, body, i as i64],
                )
                .unwrap();
            }
            tx.commit().unwrap();
        }

        let list_start = Instant::now();
        let listed = store.list_notes(NoteFilter::All).unwrap();
        let list_elapsed = list_start.elapsed();

        assert_eq!(listed.len(), 1000);
        assert!(listed
            .iter()
            .all(|item| item.preview.chars().count() <= 160));

        let search_start = Instant::now();
        let results = store.search_notes("quant").unwrap();
        let search_elapsed = search_start.elapsed();

        assert_eq!(results.len(), 1);
        assert_eq!(results[0].title, "Quantum roadmap");

        #[cfg(not(debug_assertions))]
        {
            assert!(
                list_elapsed.as_millis() < 50,
                "Expected 1,000-note list_notes under 50 ms in release, took {} ms",
                list_elapsed.as_millis()
            );
            assert!(
                search_elapsed.as_millis() < 50,
                "Expected 1,000-note search_notes under 50 ms in release, took {} ms",
                search_elapsed.as_millis()
            );
        }
        #[cfg(debug_assertions)]
        {
            let _ = (list_elapsed, search_elapsed);
        }
    }

    #[test]
    fn sticky_rows_save_update_restore_and_clear_on_note_delete() {
        let store = Store::open_in_memory().unwrap();
        let note = store
            .create_note(Some("# Sticky test\nBody line".into()))
            .unwrap();

        let initial = StickyRecord {
            note_id: note.id.clone(),
            monitor: "Built-in Retina Display:1512x982".to_string(),
            x: Some(120),
            y: Some(140),
            w: Some(280),
            h: Some(280),
            tint: "AMBER".to_string(),
            opacity: 1.5, // should clamp to 0.98
            rolled_up: false,
            on_top: true,
            click_through: false,
        };

        let saved = store.upsert_sticky(&initial).unwrap();
        assert_eq!(saved.tint, "amber");
        assert!((saved.opacity - 0.98).abs() < f64::EPSILON);

        let fetched = store.get_sticky(&note.id).unwrap().unwrap();
        assert_eq!(fetched, saved);
        assert_eq!(store.list_stickies().unwrap(), vec![saved.clone()]);

        // Update geometry, roll-up, and invalid tint fallback.
        let updated = store
            .upsert_sticky(&StickyRecord {
                tint: "unknown".to_string(),
                opacity: 0.1, // clamps to 0.3
                rolled_up: true,
                on_top: false,
                x: Some(300),
                y: Some(220),
                ..saved
            })
            .unwrap();
        assert_eq!(updated.tint, "clear");
        assert!((updated.opacity - 0.3).abs() < f64::EPSILON);
        assert!(updated.rolled_up);
        assert!(!updated.on_top);
        assert_eq!(store.get_sticky(&note.id).unwrap(), Some(updated));

        // Soft-deleting the note removes its sticky row.
        store.delete_note(&note.id).unwrap();
        assert!(store.get_sticky(&note.id).unwrap().is_none());
        assert!(store.list_stickies().unwrap().is_empty());
    }

    #[test]
    fn prunes_pre_import_backups_to_newest_three_without_touching_daily_backups() {
        let dir = make_temp_dir("pre-import-pruning");
        let store = Store::open(&dir).unwrap();
        store.create_note(Some("Backup subject".into())).unwrap();

        let backups_dir = dir.join(backups::BACKUPS_DIR_NAME);
        {
            let conn = store.lock_conn().unwrap();
            backups::run_backup_for_date(
                &conn,
                &backups_dir,
                "2026-12-06",
                backups::MAX_BACKUPS_TO_KEEP,
            )
            .unwrap();

            for ts in [1001_i64, 1002, 1003, 1004, 1005] {
                backups::create_timestamped_backup(&conn, &dir, "pre-import", ts).unwrap();
            }
        }

        let mut remaining: Vec<String> = fs::read_dir(&backups_dir)
            .unwrap()
            .filter_map(|e| e.ok())
            .filter_map(|e| e.file_name().into_string().ok())
            .collect();
        remaining.sort();

        assert_eq!(
            remaining,
            vec![
                "glassnotes-2026-12-06.db",
                "glassnotes-pre-import-1003.db",
                "glassnotes-pre-import-1004.db",
                "glassnotes-pre-import-1005.db",
            ]
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn formats_welcome_note_shortcuts_per_os() {
        let win = welcome_note_body(false);
        assert!(win.contains("`Ctrl+N`"));
        assert!(win.contains("`Ctrl+Shift+F`"));
        assert!(win.contains("`Ctrl+Alt+N`"));
        assert!(win.contains("`Ctrl+Alt+S`"));
        assert!(!win.contains("Cmd"));
        assert!(!win.contains("Option"));

        let mac = welcome_note_body(true);
        assert!(mac.contains("`Cmd+N`"));
        assert!(mac.contains("`Cmd+Shift+F`"));
        assert!(mac.contains("`Ctrl+Option+N`"));
        assert!(mac.contains("`Ctrl+Option+S`"));
    }
}
