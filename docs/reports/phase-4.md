# Phase 4 Report — Float on Top

## What was built

- **Platform floating layer (`src-tauri/src/platform/`)**:
  - Added `platform::init_plugins` and `platform::set_floating(window, bool)` as the sole cross-platform entry point.
  - **macOS (`platform/macos.rs`)**: registers `tauri_nspanel::init()`; converts the window to an `NSPanel` via `tauri-nspanel`, sets floating window level (`3`), collection behavior (`NSWindowCollectionBehaviorCanJoinAllSpaces | NSWindowCollectionBehaviorFullScreenAuxiliary`), `set_floating_panel(true)`, `set_hides_on_deactivate(false)`, `set_becomes_key_only_if_needed(true)`, and `NSWindowStyleMaskNonactivatingPanel`. On exit, restores the original ObjC `Class`, `styleMask`, `level`, and `collectionBehavior`, and cleanly re-applies `RawNSPanel::class()` on subsequent float toggles without re-calling `to_panel()`.
  - **Windows (`platform/windows.rs`)**: `set_always_on_top(floating)` and `set_skip_taskbar(false)` so the window remains in the taskbar while floating and returns to normal z-order on exit.
- **Main window geometry persistence (`src-tauri/src/windows/mod.rs`, `commands.rs`, `main.rs`)**:
  - Persists `MainWindowState` (`floating`, `normalRect`, `floatRect`) under `workspace.mainWindow`.
  - Enters float mode at saved `floatRect` (default `360x480`), lowers min window size to `300x300` while floating, and restores `normalRect` and `420x320` min size on exit.
  - Restores float state and saved bounds on launch and saves moved/resized bounds after a 300 ms debounce.
  - Added `get_main_window_state` and `set_float_mode` commands and emitted `workspace:changed` for `mainWindow`.
- **Frontend Float on Top UI (`src/components/TitleBar.tsx`, `src/app/App.tsx`, `src/app/shortcuts.ts`)**:
  - Added "Float on Top" toggle button in the custom title bar and `Cmd/Ctrl+Shift+F` shortcut.
  - Compact float layout hides the sidebar and disables the Floating Pane wrapper while keeping the tabs bar and full-width editor; toggling back restores the previous layout.

## Checks run

- `pnpm lint`: passed (0 errors, 0 warnings)
- `pnpm test`: 38/38 Vitest tests passed (5 test files)
- `cargo fmt --check` (including `rustfmt --check src/platform/windows.rs`): passed
- `cargo clippy --all-targets -- -D warnings`: passed
- `cargo test`: 24/24 Rust tests passed
- `CI=true pnpm tauri build` (macOS): succeeded (`Glass Notes.app`, `.dmg`) + launch smoke test passed
- **CI run**: [GitHub Actions run 47538333331](https://github.com/logsar-dev/glasspad/actions/runs/47538333331) — **green** on both `macOS (universal)` and `Windows (x64)`

## Decisions beyond the brief

- Lowered the main window minimum size from `420x320` to `300x300` while in float mode so the default `360x480` panel can be resized smaller, restoring `420x320` when exiting float mode.
- Used typed `cocoa::appkit::NSWindow` and `RawNSPanel` methods instead of `objc`'s `msg_send!` macro to avoid `unexpected_cfgs` warnings under `cargo clippy -- -D warnings`.

## Deferred to `windows-pass.md`

- Manual verification on Windows that the on-top panel stays above maximised normal apps and stays in the taskbar (already tracked in `docs/phases/windows-pass.md`).
