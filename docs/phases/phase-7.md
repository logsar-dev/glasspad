# Phase 7 — Backdrops and files

Goal: reference backdrops and safe import/export. Read `AGENTS.md` first. Phase 6 must be done.

## Steps

1. Backdrops (setting, main window only, drawn under the glass tint):
   None (default, see the real desktop), Studio (2-3 architectural images bundled
   in `src/backdrops/`, under 300 KB each), Grid (CSS), Minimal (flat colour),
   Reference Image.
2. Reference Image: choose a PNG/JPG/WebP via dialog or drop it on the window;
   copied into `<app data>/backdrops/`; fit (cover/contain) and dim (0-80%) controls.
3. Export (io.rs, using the dialog plugin's save dialog):
   - Current note as `.md` (body as is) or `.txt` (Markdown markers kept).
   - All notes as a folder of `.md` files.
   - Full workspace as `.json`: `{ "format": "glassnotes", "version": 1,
     "exportedAt", "notes": [...], "stickies": [...], "workspace": {...} }`.
4. Import:
   - `.md` / `.txt`: each file becomes a new note.
   - `.json`: validate format and version; ask "Merge" (skip existing ids) or
     "Replace everything" (backup first, then replace).
   - File picker and drag-and-drop on the main window; show a toast with counts.
5. Reject files over 10 MB and unknown formats with a clear message.

## Tests

- cargo test: JSON export -> wipe -> import gives identical data; merge skips
  duplicates; bad JSON rejected without changes.

## Done when

- [ ] Export, wipe, import restores identical notes, stickies and settings.
- [ ] Drag-and-drop import works on both OSes.
- [ ] CI passes; `AGENTS.md` phase status updated.
