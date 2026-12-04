CREATE TABLE notes (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0,
  has_tasks INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);

CREATE INDEX idx_notes_active_sort
  ON notes(deleted_at, pinned DESC, updated_at DESC);

CREATE VIRTUAL TABLE notes_fts USING fts5(
  title,
  body,
  content='notes',
  content_rowid='rowid'
);

CREATE TRIGGER notes_ai AFTER INSERT ON notes BEGIN
  INSERT INTO notes_fts(rowid, title, body)
  VALUES (new.rowid, new.title, new.body);
END;

CREATE TRIGGER notes_ad AFTER DELETE ON notes BEGIN
  INSERT INTO notes_fts(notes_fts, rowid, title, body)
  VALUES ('delete', old.rowid, old.title, old.body);
END;

CREATE TRIGGER notes_au AFTER UPDATE ON notes BEGIN
  INSERT INTO notes_fts(notes_fts, rowid, title, body)
  VALUES ('delete', old.rowid, old.title, old.body);
  INSERT INTO notes_fts(rowid, title, body)
  VALUES (new.rowid, new.title, new.body);
END;

CREATE TABLE stickies (
  note_id TEXT PRIMARY KEY REFERENCES notes(id) ON DELETE CASCADE,
  monitor TEXT NOT NULL,
  x INTEGER,
  y INTEGER,
  w INTEGER,
  h INTEGER,
  tint TEXT NOT NULL DEFAULT 'clear',
  opacity REAL NOT NULL DEFAULT 0.7,
  rolled_up INTEGER NOT NULL DEFAULT 0,
  on_top INTEGER NOT NULL DEFAULT 1,
  click_through INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE workspace (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
