# Phase 1 review

Reviewer: Claude. Scope: all Rust store code, migrations, commands, events,
startup, capabilities and the Zustand stores were read. Nothing was run during
review; the agent's local results and CI run 47364230445 (green on macOS and
Windows) are taken as reported.

**Verdict: accepted.** The store is solid: WAL, foreign keys, transactional
migrations, FTS5 with sync triggers, safe query escaping, atomic backups with
rotation, good tests (14 Rust, 6 state). No blockers. The items below go into
Phase 2, because that phase is where they start to matter.

## Owner check (2 minutes, before Phase 2 is reviewed)

- [ ] `pnpm tauri dev` -> "Open second window" -> type in one window; the other
      updates almost at once.
- [ ] Type a note, force-quit (Cmd+Option+Esc), relaunch: the text is still there.

## Fix in Phase 2 (added to `docs/phases/phase-2.md`, step 10)

1. **Database work runs on the UI thread.** All store commands are plain
   `fn` commands, which Tauri runs on the main thread. With autosave every
   300 ms and search on every keystroke, a slow query will stutter typing and
   window dragging. Make every store command `async` so it runs off the main
   thread (`set_glass_strength` can stay as is).
2. **The note list sends every full body.** `list_notes` and `search_notes`
   return whole bodies for every note, and the plan targets 1,000 notes. Return
   a list item instead (id, title, `preview` = first 160 chars of the body after
   the title line, pinned, has_tasks, updated_at) and load the full body with
   `get_note` only when a note is opened.
3. **Incoming changes must not overwrite unsaved typing.** In Phase 2 the
   editor holds text for up to 300 ms before saving. When a `note:changed`
   event arrives for the note being edited in this window, the editor must keep
   its own text; only update it from the store when the editor is not focused
   or has no unsaved changes. Two windows editing the same note at the same
   time: last save wins (acceptable for 1.0).
4. **Titles keep Markdown symbols.** "# Shopping" becomes the title
   "# Shopping". Strip leading `#`, `>`, `-`, `*` and `[ ]` markers in
   `derive_title`, with a test.
5. **A database error closes the app silently.** If `Store::open` fails
   (corrupt file, disk full), setup returns an error and the app exits with
   only a console message. Show a native error dialog naming the file path and
   offering to open the backups folder, then exit.

## Notes for later phases

- **Never run `VACUUM` without rebuilding search.** `notes` uses a text primary
  key, so its hidden rowid can change on VACUUM, which would make search return
  the wrong notes. If VACUUM is ever added (Phase 7 "Replace everything" or
  Phase 8 maintenance), follow it with
  `INSERT INTO notes_fts(notes_fts) VALUES('rebuild')`.
- `id.rs` comment says `RandomState` is seeded from OS entropy on every call;
  std seeds once per thread and varies the keys after that. IDs are still unique
  and ordered, which is all they need. Fix the comment when touching the file.
- Capabilities now apply to every window (`"*"`). Fine for now; revisit in
  Phase 5 if sticky windows need fewer permissions than the main window.
