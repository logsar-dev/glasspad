# Feature Report — Menu bar notes panel (1.1.0)

## What was built

- **Hidden startup `menubar-panel` window & tray toggle (`src-tauri/src/windows/menubar.rs`, `tray.rs`, `main.rs`, `commands.rs`, `platform/`)**:
  - Created the frameless, transparent, non-resizable, skip-taskbar, always-on-top `menubar-panel` window (`320 x 460`) once at startup hidden so opening it on left-click is instantaneous.
  - Switched tray icon configuration to `show_menu_on_left_click(false)` so **left-click** toggles the panel anchored directly under the menu bar icon (or above the tray icon on bottom Windows taskbars), clamped fully inside the active screen, while **right-click** (and Control-click on macOS) keeps the complete existing native tray menu unchanged.
  - Converted `menubar-panel` to a non-activating floating `NSPanel` via `platform::set_floating` (`hides_on_deactivate(false)`, `CanJoinAllSpaces | FullScreenAuxiliary`) and added `platform::focus_floating_window` (`panel.make_key_and_order_front(None)` on macOS) and `platform::hide_floating_window` (`panel.order_out(None)` + `hide()`) so the panel accepts keyboard input over full-screen apps and across Spaces without pulling the main window forward.
  - Hides the panel automatically on blur (`WindowEvent::Focused(false)`) with a 250 ms blur-hide guard so clicking the menu bar icon a second time cleanly dismisses the panel instead of reopening it.
  - Excluded `menubar-panel` from `QuitCoordinator`'s pending editor flush list (and still answered `app:will-quit`) so `Cmd+Q` stays instant.
  - Scoped `src-tauri/capabilities/default.json` to `["main", "sticky-*"]` and added minimal scoped capabilities in `src-tauri/capabilities/menubar-panel.json`.
- **Sticky opening & focus without raising main window (`src-tauri/src/windows/stickies.rs`, `menubar.rs`, `src/editor/MarkdownEditor.tsx`, `src/sticky/StickyApp.tsx`)**:
  - Added `open_sticky_from_menubar`, `create_note_from_menubar`, `open_note_in_main_from_menubar`, `toggle_menubar_panel`, and `hide_menubar_panel` commands.
  - Clicking a note or **New note** opens (or focuses) its sticky placed neatly beside the panel / under the menu bar, hides the panel, and focuses the sticky's `NSPanel` and CodeMirror editor (`autoFocus`) without opening or raising the main window.
- **Claude-style menu bar panel UI (`src/menubar/`, `src/main.tsx`)**:
  - Picked `<MenubarPanelApp />` from `getCurrentWindow().label === "menubar-panel"` using the same React bundle.
  - Rounded `12 px` frosted-glass shell matching the app's current Glass Strength, theme (including system follow), Surface Opacity, and Text Shadow.
  - Top search input (auto-focused on `menubar:opened`, 150 ms debounced `search_notes`, empty query loads full `list_notes`), followed by **Pinned** (hidden when empty) and **Recent** (newest edit first) sections with small uppercase labels.
  - `36 px` rows showing an optional sticky tint dot (when the note is open as a sticky), one-line ellipsis title, and quiet compact relative time (`"Just now"`, `"2m"`, `"3h"`, `"Yesterday"`, `"Dec 4"`).
  - Full keyboard navigation (`ArrowUp` / `ArrowDown` with scroll-into-view, `Enter` to open as sticky, `Esc` to close menu or panel, `Cmd/Ctrl+N` for New note), right-click row menu (`Pin` / `Unpin`, `Open in main window`, `Delete` with inline **Undo** toast), empty states (`"No notes yet"` + New note button; `"No matches"`), and live sync from `note:changed`, `note:deleted`, `notes:reloaded`, `sticky:changed`, and `workspace:changed`.

## Checks run

- `pnpm lint`: passed (0 errors, 0 warnings)
- `pnpm test`: 52/52 Vitest tests passed (8 test files, including `tests/menubar.test.ts` covering list grouping, relative time formatting, keyboard selection, and 150 ms search debounce)
- `cargo fmt --check` (including `rustfmt --check src/platform/windows.rs`): passed
- `cargo clippy --all-targets -- -D warnings`: passed
- `cargo test`: 44/44 Rust tests passed (including 4 new tests in `windows::menubar::tests` for top/bottom taskbar positioning, screen-bounds clamping, and sticky-near-panel cascade placement)
- `CI=true pnpm tauri build --config src-tauri/tauri.ci.conf.json` (macOS): succeeded (`Glass Notes.app`, `.dmg`) + launch smoke test passed
- **CI run**: [GitHub Actions run 47736985688](https://github.com/logsar-dev/glasspad/actions/runs/47736985688) — **green** on both `macOS (universal)` (4m39s) and `Windows (x64)` (5m34s)

## Decisions beyond the brief

- Triggered left-click toggle on `MouseButton::Left` + `MouseButtonState::Down` paired with a 250 ms blur-hide guard so opening feels immediate and clicking the icon a second time cleanly dismisses the panel rather than racing with `WindowEvent::Focused(false)`.
- Added an `autoFocus` prop to `MarkdownEditor` (enabled for `StickyApp`) so creating a note via **New note** or `Cmd+N` in the menu bar panel immediately places the cursor in the new sticky's editor.
- Rendered the **Undo** delete toast inline inside the menu bar panel when deleting a row from the panel's right-click menu so undo works immediately even when the main window is hidden and no stickies are open.

## Deferred to `windows-pass.md`

- Hand-testing the tray notes panel on Windows (positioning above the bottom taskbar, blur dismiss, opening stickies without raising the main window) — added to `docs/phases/windows-pass.md`.
