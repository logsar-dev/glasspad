# Phase 5 — Sticky windows

Goal: any note can pop out as its own frosted sticky window. Read `AGENTS.md` first.
Phase 4 must be done.

## Steps

1. "Pop out as sticky" from the tab menu, the note-list menu and Cmd/Ctrl+Shift+S.
   Opens a window labelled `sticky-<noteId>` (one per note; popping out again
   focuses it). Default 280x280, placed near the cursor, cascading by 24 px.
2. Sticky view (`src/sticky/`): a 32 px title bar (note title, tint dot, menu,
   roll-up, close) and the CodeMirror editor with the same autosave.
3. Per-sticky options (menu on the title bar), saved in the `stickies` table:
   - Tint: Clear, Amber, Sage, Sky, Rose (CSS variable sets in `src/theme/tints.css`).
   - Opacity: 30%-98%.
   - Always on top: on/off (uses `platform::set_floating`).
   - Roll up: window shrinks to the 32 px title bar; double-click the bar or the
     button to expand to the saved height.
4. Saving geometry: on move/resize end (500 ms debounce) save x, y, w, h and the
   monitor id (name + size).
5. Restore at launch: reopen every saved sticky. If its monitor is missing, move
   it onto the primary monitor, fully visible.
6. "Stickies Only" mode (title-bar button and tray later): hides the main window
   while stickies stay; any sticky's menu has "Show main window". Saved in workspace.
7. Closing a sticky removes its row from `stickies` (the note stays). Deleting a
   note closes its sticky.
8. Live sync: a note open in a tab and a sticky at once updates both while typing.
9. Windows: apply the Acrylic drag workaround from Phase 3 to stickies too.

## Tests

- cargo test: sticky row save/restore, off-screen correction math.
- Vitest: tint and opacity application, roll-up state.

## Done when

- [ ] 10 stickies open at once drag and resize smoothly on both OSes.
- [ ] All stickies reappear correctly after relaunch, including after unplugging a monitor.
- [ ] Stickies Only mode works and survives relaunch.
- [ ] CI passes; `AGENTS.md` phase status updated.
