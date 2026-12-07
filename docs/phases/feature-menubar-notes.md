# Feature — Menu bar notes panel (release 1.1.0)

Goal: pick any note from the menu bar without opening the main window, like the
Recents sidebar in the Claude desktop app. Read `AGENTS.md` first. macOS first;
keep the Windows build compiling (on Windows the same panel opens from the tray
icon; hand-testing it goes to `windows-pass.md`).

## Behaviour

- **Left-click** the menu bar (tray) icon: a frosted-glass panel opens directly
  under the icon. Click the icon again, press Esc, or click anywhere outside: it
  closes.
- **Right-click** (or Control-click) the icon: the existing native tray menu
  (recent notes, New Note, Show/Hide All Stickies, Stickies Only, Settings,
  About, Quit). Nothing removed from it.
- Panel content, top to bottom:
  1. Search box, focused when the panel opens; filters as you type (use the
     existing `search_notes`; 150 ms debounce; empty box = full list).
  2. **Pinned** section (only if any pinned notes).
  3. **Recent** section: every other note, newest edit first.
  4. Each row: note title (one line, ellipsis) and a quiet relative time on the
     right ("2m", "3h", "Yesterday", "Dec 4"). A small tint dot if the note is
     open as a sticky.
  5. Footer: **New note** button (and Cmd+N inside the panel).
- **Click a row**: open that note as a sticky (or focus its sticky if already
  open), placed next to the panel / under the menu bar, then close the panel.
  The main window does not open or come to the front.
- **New note**: create a note, open it as a sticky with the cursor in it, close
  the panel.
- Keyboard: Up/Down move the selection, Enter opens it, Esc closes.
- Right-click a row: Pin/Unpin, Open in main window, Delete (with the usual
  undo toast in the sticky or main window).
- Live: the list updates from `note:changed`, `note:deleted`, `notes:reloaded`
  while open.

## Look

- Size 320 x 460 (min height fits 6 rows; scrolls after that). Rounded 12 px,
  same glass as the rest of the app (current Glass Strength, theme, Surface
  Opacity). Rows 36 px high, hover and selected states, sections with small
  uppercase labels like the Claude sidebar.
- Empty state: "No notes yet" + New note button. No search results: "No matches".

## Build notes

- New window label `menubar-panel`, created once at startup hidden; same React
  bundle, new view `src/menubar/` chosen by window label.
- Window: no frame, transparent, not resizable, skip taskbar, always on top,
  hidden on blur (`WindowEvent::Focused(false)` -> hide).
- Position from the tray click event's rect (Tauri `TrayIconEvent::Click` gives
  the icon position); keep it fully on the current screen.
- macOS: show it as a non-activating NSPanel (reuse `platform::set_floating`
  or `tauri-nspanel` directly) so it appears over full-screen apps and does not
  pull the main window forward. Set `hides_on_deactivate(false)` and hide it
  yourself on blur.
- Tray: set `show_menu_on_left_click(false)` and handle left click to toggle
  the panel; right click shows the menu.
- Reuse existing commands (`list_notes`, `search_notes`, `open_sticky`,
  `create_note`, `pin_note`, `delete_note`); add only what is missing (for
  example `toggle_menubar_panel`, `hide_menubar_panel`).
- Capabilities: the new window needs only the store, sticky and window
  permissions it uses.

## Tests

- Vitest: list grouping (pinned / recent), relative time labels, keyboard
  selection, search debounce.
- cargo test: panel position clamped to screen bounds.

## Done when

- [ ] Left-click icon opens the panel under it in under 150 ms; right-click
      shows the existing menu.
- [ ] Clicking a note opens it as a sticky; the main window stays hidden.
- [ ] Works over a full-screen app and on every desktop (Space).
- [ ] Closes on Esc, outside click, or second icon click.
- [ ] Search, keyboard navigation, New note and row right-click all work.
- [ ] All local checks pass; CI green; `docs/reports/feature-menubar-notes.md`
      written; hand checks appended to `docs/reviews/mac-checklist.md`.
- [ ] Owner releases it with `./scripts/release-macos.sh 1.1.0`.
