# Phase 1 — Store and sync

Goal: a reliable Rust data store that every window reads from and stays in sync with.
Read `AGENTS.md` first. Phase 0 must be done.

Do ONLY this phase. No editor UI, glass settings or stickies yet; a plain test
screen to exercise the commands is fine.

## Steps

1. `store/`: open `glassnotes.db` in the app data folder (Tauri `app_data_dir`),
   WAL mode, foreign keys on. Wrap the connection in a `Mutex` held in Tauri state.
2. Migrations: numbered SQL files (`store/migrations/0001_init.sql`, ...) applied in
   order on launch; current version kept in `workspace.schema_version`.
3. Migration 0001 creates:
   ```sql
   CREATE TABLE notes (
     id TEXT PRIMARY KEY,            -- UUID v7
     title TEXT NOT NULL,            -- first non-empty line of body, max 120 chars
     body TEXT NOT NULL,             -- Markdown
     pinned INTEGER NOT NULL DEFAULT 0,
     has_tasks INTEGER NOT NULL DEFAULT 0,  -- body contains "- [ ]" or "- [x]"
     created_at INTEGER NOT NULL,    -- Unix ms
     updated_at INTEGER NOT NULL,
     deleted_at INTEGER
   );
   CREATE VIRTUAL TABLE notes_fts USING fts5(title, body, content='notes', content_rowid='rowid');
   -- plus triggers keeping notes_fts in sync on insert/update/delete
   CREATE TABLE stickies (
     note_id TEXT PRIMARY KEY REFERENCES notes(id) ON DELETE CASCADE,
     monitor TEXT NOT NULL, x INTEGER, y INTEGER, w INTEGER, h INTEGER,
     tint TEXT NOT NULL DEFAULT 'clear', opacity REAL NOT NULL DEFAULT 0.7,
     rolled_up INTEGER NOT NULL DEFAULT 0, on_top INTEGER NOT NULL DEFAULT 1,
     click_through INTEGER NOT NULL DEFAULT 0
   );
   CREATE TABLE workspace (key TEXT PRIMARY KEY, value TEXT NOT NULL); -- JSON values
   ```
4. Commands in `commands.rs` (all return `Result<T, String>`):
   `list_notes(filter: all|pinned|tasks)`, `get_note(id)`, `create_note(body?)`,
   `update_note(id, body)` (recomputes title and has_tasks), `pin_note(id, pinned)`,
   `duplicate_note(id)`, `delete_note(id)` (soft), `restore_note(id)`,
   `search_notes(query)` (FTS5, prefix matching, ranked), `get_workspace(key)`,
   `set_workspace(key, value)`.
5. Purge: on launch, permanently delete notes whose `deleted_at` is set.
6. Backups: once per day on launch, copy the database (SQLite backup API) to
   `backups/glassnotes-YYYY-MM-DD.db`; keep the newest 7.
7. Events in `events.rs`: after every write, emit to all windows
   `note:changed {id}`, `note:deleted {id}`, `workspace:changed {key}`.
8. Interface `src/state/`: a Zustand notes store and workspace store that load
   via commands and update on events. Typed wrappers for every command in
   `src/state/api.ts`.
9. Test screen (temporary, marked `// TEMP: Phase 1`): list notes, add one, edit
   a textarea, delete with an Undo button, and a "Open second window" button
   that opens another window showing the same list.

## Tests

- cargo test: migrations from empty DB, title derivation, has_tasks detection,
  soft delete + restore, purge, search ranking and prefix match, duplicate,
  backup rotation (7 kept).
- Vitest: store reducers apply events correctly.

## Done when

- [ ] Editing in one window shows in the second window within 100 ms.
- [ ] Data survives a force-quit and relaunch.
- [ ] Search returns matches for partial words.
- [ ] All tests and CI pass on macOS and Windows.
- [ ] `AGENTS.md` phase status updated.
