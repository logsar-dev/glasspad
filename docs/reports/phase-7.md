# Phase 7 Report — Backdrops and files

## What was built

- **Main-window backdrops (`src/backdrops/`, `src/app/App.tsx`, `src/components/SettingsPopover.tsx`)**:
  - Drawn in the main window only, behind the glass tint (`--surface-tint`) layer.
  - Supports **None** (default, see-through desktop), **Studio** (3 bundled architectural SVG scenes under `src/backdrops/`: `studio-atelier.svg`, `studio-monolith.svg`, `studio-courtyard.svg`, each ~2 KB), **Grid** (CSS drafting grid adapting to dark/light themes), **Minimal** (5 flat colour swatches), and **Reference Image**.
  - **Reference Image**: pick PNG/JPG/WebP via native dialog or drop onto the main window; validated for extension and `<= 10 MB`, copied into `<app data>/backdrops/`, served back via `read_backdrop_image` as a base64 data URL, with **Fit** (`cover` / `contain`) and **Dim** (`0%`–`80%`) controls.
- **Export (`src-tauri/src/io.rs`, `commands.rs`, `Sidebar.tsx`, `SettingsPopover.tsx`)**:
  - Current note as `.md` (body as is) or `.txt` (Markdown markers kept) via native save dialog; enabled `"Export (.md)"` in the sidebar note menu as well.
  - All active notes as a folder of `.md` files with sanitized unique filenames (appending short note ID suffix on title collisions).
  - Full workspace as `.json`: `{ "format": "glassnotes", "version": 1, "exportedAt", "notes": [...], "stickies": [...], "workspace": {...} }`.
- **Import (`src-tauri/src/io.rs`, `store/mod.rs`, `store/backups.rs`, `commands.rs`, `App.tsx`)**:
  - Enforces the `10 MB` file size limit and rejects unknown extensions/formats or malformed/mismatched-version JSON with clear messages and zero database modifications.
  - `.md` / `.txt`: imports each file as a new note and opens the first imported note.
  - `.json`: validates `format == "glassnotes"` and `version == 1`, then prompts for **Merge** (skips existing note/sticky IDs and preserves existing workspace keys) or **Replace everything** (runs a dedicated pre-import SQLite backup `glassnotes-pre-import-<ts>.db` first, replaces notes/stickies/workspace in a transaction, rebuilds `notes_fts`, reconciles open sticky windows, and re-applies global settings).
  - Supports both file picker and native drag-and-drop (`onDragDropEvent`) onto the main window with a drop-zone overlay and status toast displaying imported counts.

## Checks run

- `pnpm lint`: passed (0 errors, 0 warnings)
- `pnpm test`: 48/48 Vitest tests passed (7 test files, including `tests/backdrops.test.ts` and updated `tests/settings.test.ts`)
- `cargo fmt --check` (including `rustfmt --check src/platform/windows.rs`): passed
- `cargo clippy --all-targets -- -D warnings`: passed
- `cargo test`: 38/38 Rust tests passed (including JSON export -> wipe -> replace import round-trip + FTS5 search verification, merge duplicate skipping, bad JSON / wrong version / > 10 MB / unknown extension rejection, `.md`/`.txt`/folder export & import, and reference backdrop image copy/read)
- `cargo test --release lists_and_searches_one_thousand_notes_under_50ms`: passed (`0.03s`)
- `CI=true pnpm tauri build` (macOS): succeeded (`Glass Notes.app`, `.dmg`) + launch smoke test passed
- **CI run**: [GitHub Actions run 47543646047](https://github.com/logsar-dev/glasspad/actions/runs/47543646047) — **blocked by GitHub Actions billing / spending limit** (both `macOS (universal)` and `Windows (x64)` were refused by GitHub before starting step 1 with: *"The job was not started because recent account payments have failed or your spending limit needs to be increased. Please check the 'Billing & plans' section in your settings."*). No platform-specific Rust code was modified in Phase 7.

## Decisions beyond the brief

- Used crisp architectural SVGs (< 3 KB each) for the 3 Studio presets so they stay well under the 300 KB budget and scale cleanly at any display DPI.
- Served saved reference backdrop images from `<app data>/backdrops/` via a validated Rust command returning a `data:image/...;base64,...` URL (using a tiny built-in base64 encoder in `io.rs`) to avoid adding external crates or asset-protocol CSP complexity.
- Created a dedicated timestamped backup (`glassnotes-pre-import-<unix_ms>.db`) before **Replace everything** so it never overwrites the daily backup, and rebuilt `notes_fts` inside the replace transaction per the Phase 1 review guidance.

## Deferred to `windows-pass.md`

- Manual verification of drag-and-drop import on Windows (already tracked in `docs/phases/windows-pass.md`).
- Re-running GitHub Actions CI on commit `7ae4881` (or HEAD) once GitHub Actions billing / spending limit is restored to confirm green `Windows (x64)` and `macOS (universal)` CI runs for Phase 7.
