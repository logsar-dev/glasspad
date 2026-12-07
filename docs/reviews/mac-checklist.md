# macOS owner checklist

One pass by hand on the Mac before Phase 8. Tick each item; note anything wrong
underneath it. Agents: append the checks for each phase you finish.

## Phases 1-3
- [ ] Two windows stay in sync while typing (Phase 1).
- [ ] Type, press Cmd+Q at once, relaunch: text kept (Phase 2.1).
- [ ] Force-quit (Cmd+Option+Esc) loses at most the last 300 ms.
- [ ] Clear glass at 30%: background readable on a light and a dark wallpaper.
- [ ] Light Glass and Dark Glass both readable at 30% and 98%.
- [ ] Settings change every open window at once and survive relaunch.
- [ ] Floating Pane drags and resizes; Centered layout keeps a 760 px column.
- [ ] Title bar: close, minimise, zoom and double-click work.

## Phase 4 — Float on Top
- [ ] Click "Float on Top" (or press Cmd+Shift+F): main window shrinks to compact panel (no sidebar, tabs + editor) and stays above a full-screen browser and across macOS Spaces.
- [ ] Clicking the floating panel does not pull focus from the app behind until you click into the editor and type; typing autosaves normally.
- [ ] Toggling Float on Top off restores the previous window size, position, and layout (sidebar / Floating Pane).
- [ ] Quit while floating and relaunch: app reopens in Float on Top mode at the saved floating position and size.

## Phase 5 — Sticky windows
- [ ] Pop out a note from the sidebar menu, tab right-click menu, and Cmd+Shift+S; popping out the same note again focuses its existing sticky.
- [ ] Open 10 stickies at once: they cascade near the cursor and drag/resize smoothly.
- [ ] Change per-sticky tint (Clear, Amber, Sage, Sky, Rose), opacity (30%–98%), Always on top, and Roll up (button + double-click title bar); expand restores the prior height.
- [ ] Type in a note open in both a main tab and a sticky: changes stay live in sync without wiping unsaved edits.
- [ ] Close a sticky (note remains in sidebar); delete a note whose sticky is open (sticky closes automatically).
- [ ] Enable Stickies Only mode, relaunch, verify only stickies appear; use "Show main window" from a sticky menu to bring the main window back.
- [ ] Relaunch after unplugging or changing displays: stickies from missing monitors reappear fully visible on the primary display.

## Phase 6 — System features
- [ ] Menu bar monochrome icon appears cleanly in light and dark menu bars; menu lists the 5 most recent notes, New Note, Show/Hide All Stickies, Stickies Only, Settings, and Quit.
- [ ] Clicking a recent note in the menu bar opens and focuses it in the main window (even from Stickies Only mode).
- [ ] Toggle "Hide Dock icon" in Settings: Dock icon disappears while menu bar icon remains; survives relaunch.
- [ ] While another app (e.g. Safari) has focus, press Ctrl+Option+N to pop open a new sticky near the cursor, and Ctrl+Option+S to hide/show all stickies.
- [ ] Edit global hotkeys in Settings; try an invalid or conflicting hotkey and verify a clear error message appears.
- [ ] Enable Click-through on a sticky: "Click-through" badge appears and clicks pass through to apps behind; press Ctrl+Option+S to turn click-through off cleanly.
- [ ] Toggle "Hide from screen sharing" on: main window and stickies are invisible in a Zoom / Teams / QuickTime screen capture; survives relaunch.
- [ ] Toggle "Launch at login" on/off in Settings; launching a second copy of Glass Notes focuses the running app.

## Phase 7 — Backdrops and files
- [ ] Switch backdrops in Settings: None (real desktop), Studio (Atelier, Monolith, Courtyard), Grid, Minimal (colour swatches), and Reference Image — all appear in the main window under the glass tint, and never inside sticky windows.
- [ ] Choose a PNG/JPG/WebP reference image (and try dropping an image onto the main window); toggle Cover/Contain and adjust Dim (0%–80%); relaunch and confirm the backdrop restores.
- [ ] Export current note as `.md` and `.txt` (and via sidebar menu), export all notes to a folder of `.md` files, and export the full workspace as `.json`.
- [ ] Drag and drop `.md` / `.txt` files onto the main window: each becomes a new note with a count toast.
- [ ] Import a workspace `.json` file via file picker and drag-and-drop: test both **Merge** (skips existing IDs) and **Replace everything** (creates a pre-import backup in `backups/`, restores identical notes, stickies, settings, and search works).
- [ ] Try dropping an unsupported file or a file over 10 MB: clear error message appears and nothing changes.

## Phase 8 — Hardening and macOS 1.0 release
- [ ] Open Settings → About (and menu bar → About Glass Notes): shows the current version, clickable GitHub Releases link opens in browser, and "Check for updates" runs cleanly.
- [ ] After a workspace `.json` Replace or Merge import, open sticky windows immediately refresh with the imported text; running 4+ Replace imports keeps only the newest 3 `glassnotes-pre-import-*.db` files in `backups/`.
- [ ] Run `./scripts/release-macos.sh 1.0.0` (ad-hoc mode until Developer ID works): builds universal `.dmg` + `.app.tar.gz` + `.sig` + `latest.json` and publishes GitHub Release `v1.0.0`.
- [ ] Fresh download of `Glass-Notes-1.0.0-universal.dmg`: installs to Applications and opens cleanly (after one System Settings → Privacy & Security → Open Anyway in ad-hoc mode, or with no Gatekeeper warning in signed mode).
- [ ] Create notes, pop out a sticky, and tweak settings in `1.0.0`; then run `./scripts/release-macos.sh 1.0.1`.
- [ ] In `1.0.0`, trigger "Check for updates" (or relaunch): update prompt asks before installing; clicking "Install & Restart" upgrades to `1.0.1` and preserves all notes, stickies, and settings.

## Feature — Menu bar notes panel (1.1.0)
- [ ] Left-click the menu bar icon: frosted-glass panel (`320 x 460`, rounded `12 px`) opens directly under the icon in under 150 ms with focus in the search box; right-click (or Control-click) shows the existing native tray menu unchanged.
- [ ] Close the panel by pressing Esc, clicking outside, and clicking the menu bar icon a second time (must not immediately reopen).
- [ ] Open the panel over a full-screen app (e.g. full-screen Safari) and across macOS Spaces: panel appears above the full-screen app, accepts typing, and does not pull the main window forward.
- [ ] Type in the search box: filters notes cleanly (shows "No matches" when nothing matches); clear search returns Pinned (when present) then Recent newest-first with relative timestamps ("2m", "3h", "Yesterday", "Dec 4") and tint dots on open stickies.
- [ ] Use Up/Down arrow keys and Enter to open a note as a sticky beside the panel / under the menu bar; verify the panel closes and the main window stays hidden/behind.
- [ ] Click **New note** (and test Cmd+N inside the panel): creates a new note, opens it as a sticky with the cursor ready to type, and closes the panel.
- [ ] Right-click a row in the panel: test Pin/Unpin, Open in main window, and Delete (with Undo restoring the note).
- [ ] Edit or delete a note in a sticky while the panel is open: panel list and tint dots update live.
