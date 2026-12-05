# Phase 2 — Core editor

Goal: a notepad good enough to use every day. Read `AGENTS.md` first. Phase 1 must be done.

Do ONLY this phase. Keep the Phase 0 glass as is; theme and settings come in Phase 3.

## Steps

1. Main window layout (`src/app/`): title bar, collapsible sidebar (left), tabs bar,
   editor. Remove the Phase 0 and Phase 1 temporary controls.
2. Sidebar:
   - Search box (FTS via `search_notes`, results as you type, 150 ms debounce).
   - Filters: All / Pinned / Tasks.
   - Note list: title, first line of preview, relative updated time; pinned first,
     then by `updated_at` newest first.
   - Row menu: Pin/Unpin, Duplicate, Pop out as sticky (disabled until Phase 5),
     Export (disabled until Phase 7), Delete.
   - Collapse with a button and with Cmd/Ctrl+\; width 240 px, remembered.
3. Editor (`src/editor/`): CodeMirror 6, Markdown mode, soft wrap, line height 1.6,
   no line numbers. Headings, bold, italic, code and links styled in place.
   `- [ ]` / `- [x]` render as clickable checkboxes that toggle the text.
4. Tabs: clicking a note opens it in a tab (or focuses its tab). Close with
   Cmd/Ctrl+W, middle-click or the x. Drag to reorder. Open tabs and active tab
   saved in `workspace` and restored on launch.
5. Autosave: 300 ms after the last keystroke, plus on blur, tab switch, window
   close and app quit. A quiet "Saved" indicator in the title bar.
6. Delete: soft delete, closes its tab, shows a toast "Note deleted · Undo" for
   8 seconds.
7. Empty states: no notes ("Press Cmd/Ctrl+N to start"), no search results,
   no tabs open.
8. Shortcuts (Cmd on macOS, Ctrl on Windows): N new note, W close tab, F focus
   search, Shift+P pin, Ctrl+Tab / Ctrl+Shift+Tab next / previous tab,
   Backspace with a note selected in the list = delete (with undo).
9. A new install starts with one welcome note explaining the basics.

10. Phase 1 review follow-ups (see `docs/reviews/phase-1-review.md`):
    - Make every store command `async` so database work runs off the UI thread.
    - `list_notes` / `search_notes` return list items with a 160-char `preview`
      instead of full bodies; open notes load their body with `get_note`.
    - The editor keeps its own unsaved text when a `note:changed` event arrives
      for the note it is editing; last save wins across windows.
    - `derive_title` strips leading Markdown markers (`#`, `>`, `-`, `*`, `[ ]`).
    - If the database cannot open, show a native error dialog (file path,
      "Open backups folder") before exiting.

11. Phase 2 review follow-ups, "Phase 2.1" (see `docs/reviews/phase-2-review.md`):
    - Flush every window before the app quits (`RunEvent::ExitRequested`,
      `app:will-quit` event, `ready_to_quit` command, 1 s timeout).
    - One save in flight per note, newest text wins; on failure show
      "Not saved", keep the note dirty, retry after 1 s, 2 s, 5 s.
    - Remote editor updates use `Transaction.addToHistory.of(false)`.
    - Cargo test: 1,000 notes, `list_notes` and `search_notes` under 50 ms
      in release builds.

## Tests

- Vitest: tab open/close/reorder, filter logic, autosave timing (fake timers),
  checkbox toggle text transform, shortcut mapping per OS.

## Done when

- [ ] Owner uses it as their daily notepad for a week without losing anything.
- [ ] 1,000 notes: list scrolls smoothly and search answers in under 50 ms.
- [ ] Tabs and active note restore after relaunch.
- [ ] All tests and CI pass on macOS and Windows.
- [ ] `AGENTS.md` phase status updated.
