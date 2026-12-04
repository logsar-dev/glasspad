# Phase 6 — System features

Goal: the app feels at home on each OS. Read `AGENTS.md` first. Phase 5 must be done.

## Steps

1. Tray / menu bar icon (template monochrome icon on macOS): menu with the
   5 most recent notes (opens in the main window), New Note, Show/Hide All
   Stickies, Stickies Only, Settings, Quit.
2. macOS option "Hide Dock icon" (activation policy Accessory) in settings.
3. Global hotkeys (global-shortcut plugin), editable in settings, saved in workspace:
   - Ctrl+Option+N / Ctrl+Alt+N: new quick note as a sticky near the cursor.
   - Ctrl+Option+S / Ctrl+Alt+S: show or hide all stickies.
   - Show a clear message if a hotkey is already taken by another app.
4. Click-through per sticky (`set_ignore_cursor_events`): toggle in the sticky
   menu; while on, the sticky shows a small "click-through" badge and the
   Show/Hide hotkey also turns click-through off for all stickies (so a user is
   never stuck).
5. Hide from screen sharing: a global setting using `set_content_protected` on
   every window (Windows 10 2004+; macOS sharingType none).
6. Launch at login (autostart plugin), off by default, a toggle in settings.
7. Single instance: launching again focuses the existing app.

## Done when

- [ ] Every item works on both OSes and survives relaunch.
- [ ] Stickies are invisible in a Zoom or Teams screen share when the setting is on.
- [ ] Hotkeys work while another app has focus.
- [ ] CI passes; `AGENTS.md` phase status updated.
