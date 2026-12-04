pub mod backups;
pub mod derive;
pub mod id;
pub mod migrations;
pub mod search;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use rusqlite::{params, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::store::derive::{derive_title, detect_has_tasks};
use crate::store::id::{new_uuid_v7, now_unix_ms};
use crate::store::migrations::{apply_migrations, SCHEMA_VERSION_KEY};
use crate::store::search::build_fts_prefix_query;

const DB_FILENAME: &str = "glassnotes.db";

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

    pub fn list_notes(&self, filter: NoteFilter) -> Result<Vec<Note>, String> {
        let conn = self.lock_conn()?;
        let sql = match filter {
            NoteFilter::All => {
                "SELECT id, title, body, pinned, has_tasks, created_at, updated_at, deleted_at
                 FROM notes
                 WHERE deleted_at IS NULL
                 ORDER BY pinned DESC, updated_at DESC, id DESC"
            }
            NoteFilter::Pinned => {
                "SELECT id, title, body, pinned, has_tasks, created_at, updated_at, deleted_at
                 FROM notes
                 WHERE deleted_at IS NULL AND pinned = 1
                 ORDER BY updated_at DESC, id DESC"
            }
            NoteFilter::Tasks => {
                "SELECT id, title, body, pinned, has_tasks, created_at, updated_at, deleted_at
                 FROM notes
                 WHERE deleted_at IS NULL AND has_tasks = 1
                 ORDER BY pinned DESC, updated_at DESC, id DESC"
            }
        };

        let mut stmt = conn
            .prepare(sql)
            .map_err(|err| format!("Failed to prepare list_notes query: {err}"))?;

        let rows = stmt
            .query_map([], note_from_row)
            .map_err(|err| format!("Failed to execute list_notes query: {err}"))?;

        let mut notes = Vec::new();
        for row in rows {
            notes.push(row.map_err(|err| format!("Failed to decode note row: {err}"))?);
        }

        Ok(notes)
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

    pub fn search_notes(&self, query: &str) -> Result<Vec<Note>, String> {
        let Some(fts_query) = build_fts_prefix_query(query) else {
            return Ok(Vec::new());
        };

        let conn = self.lock_conn()?;
        // Weight title matches 5x higher than body matches; BM25 returns lower
        // (more negative) values for stronger matches in SQLite FTS5.
        let mut stmt = conn
            .prepare(
                "SELECT n.id, n.title, n.body, n.pinned, n.has_tasks, n.created_at, n.updated_at, n.deleted_at
                 FROM notes_fts
                 JOIN notes n ON n.rowid = notes_fts.rowid
                 WHERE notes_fts MATCH ?1 AND n.deleted_at IS NULL
                 ORDER BY bm25(notes_fts, 5.0, 1.0) ASC, n.pinned DESC, n.updated_at DESC, n.id DESC",
            )
            .map_err(|err| format!("Failed to prepare search query: {err}"))?;

        let rows = stmt
            .query_map([fts_query], note_from_row)
            .map_err(|err| format!("Failed to execute search query: {err}"))?;

        let mut notes = Vec::new();
        for row in rows {
            notes.push(row.map_err(|err| format!("Failed to decode search row: {err}"))?);
        }

        Ok(notes)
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

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::time::{SystemTime, UNIX_EPOCH};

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
    fn updates_title_and_has_tasks_and_filters_notes() {
        let store = Store::open_in_memory().unwrap();
        let note = store
            .create_note(Some("\n  First title\nplain body".into()))
            .unwrap();
        assert_eq!(note.title, "First title");
        assert!(!note.has_tasks);

        let updated = store
            .update_note(&note.id, "Sprint Plan\n- [ ] Write tests".into())
            .unwrap();
        assert_eq!(updated.title, "Sprint Plan");
        assert!(updated.has_tasks);

        let other = store.create_note(Some("Plain note".into())).unwrap();
        store.pin_note(&other.id, true).unwrap();

        let all = store.list_notes(NoteFilter::All).unwrap();
        assert_eq!(all.len(), 2);
        assert_eq!(all[0].id, other.id); // pinned comes first

        let pinned = store.list_notes(NoteFilter::Pinned).unwrap();
        assert_eq!(pinned.len(), 1);
        assert_eq!(pinned[0].id, other.id);

        let tasks = store.list_notes(NoteFilter::Tasks).unwrap();
        assert_eq!(tasks.len(), 1);
        assert_eq!(tasks[0].id, note.id);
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
            .create_note(Some("Architecture decisions\nShort summary".into()))
            .unwrap();
        let _unrelated = store
            .create_note(Some("Shopping\nApples and coffee".into()))
            .unwrap();

        let results = store.search_notes("archit").unwrap();
        assert_eq!(results.len(), 2);
        assert_eq!(results[0].id, title_match.id);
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
            .create_note(Some("Checklist\n- [ ] Pack laptop".into()))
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
}
