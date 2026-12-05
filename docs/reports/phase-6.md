# Phase 6 Report — System features

## What was built

- **System tray / menu bar icon (`src-tauri/src/windows/tray.rs`, `src-tauri/icons/tray-template.png`, `src-tauri/Cargo.toml`)**:
  - Enabled Tauri's built-in `tray-icon` and `image-png` features (no new external dependencies).
  - Bundled a monochrome template icon (`tray-template.png`) for macOS (`icon_templated`) and full-color tray icon for Windows (`platform::tray_icon_bytes` / `platform::tray_icon_as_template`).
  - Menu includes the 5 most recently updated notes (`Store::list_recent_notes`, clicking focuses main window and opens the note via `app:open-note`), New Note, Show/Hide All Stickies, Stickies Only check item, Settings (`app:open-settings`), and Quit (`app.exit(0)` running the graceful flush coordinator).
  - Tray menu refreshes automatically whenever notes are created, updated, duplicated, deleted, restored, or when Stickies Only toggles.
- **macOS "Hide Dock icon" (`src-tauri/src/platform/macos.rs`, `platform/mod.rs`, `SettingsPopover.tsx`)**:
  - Added `platform::set_dock_visible` toggling `ActivationPolicy::Accessory` vs `ActivationPolicy::Regular` on macOS (no-op on Windows).
  - Exposed as a macOS-only toggle in Settings (`workspace.settings.hideDockIcon`), persisted and applied on launch.
- **Global hotkeys (`src-tauri/src/windows/hotkeys.rs`, `SettingsPopover.tsx`)**:
  - Defaults: `Control+Alt+KeyN` (`Ctrl+Option+N` on macOS / `Ctrl+Alt+N` on Windows) for **New quick note** (creates a note and pops it out as a sticky near the cursor), and `Control+Alt+KeyS` (`Ctrl+Option+S` / `Ctrl+Alt+S`) for **Show/Hide all stickies**.
  - Editable in Settings, saved in `workspace.settings.hotkeys`, applied live via `update_global_hotkeys`, and reports clear human-readable errors if a hotkey is invalid or already in use by another app.
- **Click-through per sticky (`src-tauri/src/windows/stickies.rs`, `platform/mod.rs`, `StickyApp.tsx`)**:
  - Per-sticky **Click-through** toggle in the sticky options menu (`set_ignore_cursor_events`), persisted in `stickies.click_through`.
  - Displays a `"Click-through"` badge in the sticky title bar while active; pressing the Show/Hide all stickies hotkey unconditionally turns click-through off for every sticky so the user is never stuck.
- **Hide from screen sharing (`src-tauri/src/platform/mod.rs`, `windows/stickies.rs`, `SettingsPopover.tsx`)**:
  - Global setting (`workspace.settings.hideFromScreenSharing`) applying `set_content_protected` to the main window, all open stickies, and every newly created or restored window.
- **Launch at login (`commands.rs`, `SettingsPopover.tsx`)**:
  - Uses `tauri-plugin-autostart` (`get_autostart` / `set_autostart`), off by default, toggled in Settings.
- **Single instance (`src-tauri/src/main.rs`)**:
  - Second-instance callback shows, unminimizes, and focuses the existing main window.

## Checks run

- `pnpm lint`: passed (0 errors, 0 warnings)
- `pnpm test`: 44/44 Vitest tests passed (6 test files)
- `cargo fmt --check` (including `rustfmt --check src/platform/windows.rs`): passed
- `cargo clippy --all-targets -- -D warnings`: passed
- `cargo test`: 34/34 Rust tests passed (including hotkey normalization/validation and tray title formatting)
- `CI=true pnpm tauri build` (macOS): succeeded (`Glass Notes.app`, `.dmg`) + launch smoke test passed
- **CI run**: [GitHub Actions run 47541645768](https://github.com/logsar-dev/glasspad/actions/runs/47541645768) — **green** on both `macOS (universal)` and `Windows (x64)`

## Decisions beyond the brief

- When the **Show/Hide all stickies** hotkey triggers while any visible sticky has click-through enabled, it unlocks click-through on all stickies and keeps them visible so a single press immediately restores editability; pressing again hides all stickies normally.
- Enabled Tauri's built-in `tray-icon` and `image-png` features on the existing `tauri` dependency rather than adding any external crate.

## Deferred to `windows-pass.md`

- Manual verification on Windows of the tray icon, global hotkeys, click-through, hide from screen sharing (`WDA_EXCLUDEFROMCAPTURE`), and launch at login (already tracked in `docs/phases/windows-pass.md`).
