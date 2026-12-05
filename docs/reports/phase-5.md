# Phase 5 Report — Sticky windows

## What was built

- **Sticky persistence (`src-tauri/src/store/stickies.rs`, `store/mod.rs`)**:
  - CRUD on the `stickies` table (`list_stickies`, `get_sticky`, `upsert_sticky`, `delete_sticky`) filtering out soft-deleted notes, normalizing tints (`clear | amber | sage | sky | rose`), and clamping opacity (`0.3..=0.98`).
  - Soft-deleting a note automatically deletes its `stickies` row and closes its open sticky window if present.
- **Sticky window manager (`src-tauri/src/windows/stickies.rs`, `commands.rs`, `main.rs`, `events.rs`, `platform/macos.rs`)**:
  - Opens one window per note labelled `sticky-<noteId>` (popping out an already-open sticky focuses it), default `280x280`, placed near the cursor and cascading by `24 px`.
  - Saves geometry (`x, y, w, h` + monitor id `name:WxH`) after a 500 ms debounce on move/resize while preserving expanded height `h` when rolled up.
  - Restores all saved stickies on launch; if a sticky's saved monitor is disconnected or its coordinates fall off-screen, moves and clamps it fully onto the primary monitor.
  - Supports **Stickies Only** mode (`workspace.stickiesOnly`), hiding `main` while stickies stay open and restoring the mode on launch when stickies exist, plus `"Show main window"` from any sticky's options menu.
  - Updated `platform/macos.rs` to track per-label `NSWindow` pointers for `tauri-nspanel` so closing and reopening a sticky for the same note converts the new `NSWindow` cleanly.
  - Windows stickies automatically inherit the Phase 3 Acrylic drag workaround via `WindowEvent::Moved` -> `platform::handle_window_moved`.
- **Sticky UI & tints (`src/theme/tints.css`, `src/sticky/`, `src/main.tsx`, `src/app/`, `src/components/TitleBar.tsx`)**:
  - `src/main.tsx` switches between `<App />` (`main`) and `<StickyApp noteId={...} />` (`sticky-*`) from the window label using the single React bundle.
  - `src/theme/tints.css` provides Dark Glass and Light Glass CSS variable palettes for `clear`, `amber`, `sage`, `sky`, and `rose`.
  - 32 px draggable title bar with tint dot, note title, options menu (Tint, Opacity 30%–98%, Always on top, Roll up, Show main window), roll-up toggle (and double-click title bar), and close button.
  - CodeMirror editor with the same 300 ms autosave, serialized save queue, dirty guard for live sync, and `app:will-quit` flush.
  - Enabled `"Pop out as sticky"` in the sidebar row menu, added a tab right-click menu with `"Pop out as sticky"`, wired `Cmd/Ctrl+Shift+S`, and added the `"Stickies Only"` button to the main title bar.

## Checks run

- `pnpm lint`: passed (0 errors, 0 warnings)
- `pnpm test`: 42/42 Vitest tests passed (6 test files, including `tests/sticky.test.ts` and updated `tests/shortcuts.test.ts`)
- `cargo fmt --check` (including `rustfmt --check src/platform/windows.rs`): passed
- `cargo clippy --all-targets -- -D warnings`: passed
- `cargo test`: 30/30 Rust tests passed (including sticky CRUD/cascade and off-screen/monitor restoration math)
- `CI=true pnpm tauri build` (macOS): succeeded (`Glass Notes.app`, `.dmg`) + launch smoke test passed
- **CI run**: [GitHub Actions run 47539851813](https://github.com/logsar-dev/glasspad/actions/runs/47539851813) — **green** on both `macOS (universal)` and `Windows (x64)`

## Decisions beyond the brief

- Stored the expanded sticky height in `stickies.h` and skipped overwriting `h` while `rolled_up == true`, avoiding a schema migration while restoring the exact pre-roll-up height across sessions.
- Clicking **Stickies Only** when no stickies are open automatically pops out the active/first note first so the user always has a sticky window with `"Show main window"` visible (prior to Phase 6's tray menu).
- On launch, `workspace.stickiesOnly` hides `main` only when at least one sticky is restored so the app never launches with zero visible windows before Phase 6's tray exists.

## Deferred to `windows-pass.md`

- Manual verification on Windows of 10 simultaneous stickies dragging/resizing smoothly with Acrylic and restoring across monitors (already tracked in `docs/phases/windows-pass.md`).
