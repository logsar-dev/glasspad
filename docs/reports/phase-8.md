# Phase 8 Report — Hardening and macOS 1.0 release

## What was built

- **Phases 4–7 review follow-ups (`docs/reviews/phases-4-7-review.md`)**:
  - Broadcast `note:changed` for every active note and a `notes:reloaded` event after workspace JSON imports (`Merge` and `Replace`) so open sticky windows and the main window refresh immediately without stale text (`src-tauri/src/events.rs`, `commands.rs`, `src/state/sync.ts`, `src/sticky/StickyApp.tsx`).
  - Pruned `glassnotes-pre-import-*.db` files in `src-tauri/src/store/backups.rs` to keep only the newest 3 (`MAX_PRE_IMPORT_BACKUPS_TO_KEEP = 3`) while leaving daily backups untouched; added a `cargo test` covering pruning behavior.
- **CI updates (`.github/workflows/ci.yml`, `src-tauri/tauri.ci.conf.json`)**:
  - Kept CI on `push`, `pull_request`, and `workflow_dispatch` now that `logsar-dev/glasspad` is public.
  - Bumped `actions/checkout@v7`, `pnpm/action-setup@v6`, `actions/setup-node@v7`, and `actions/upload-artifact@v7`, eliminating the Node 20 deprecation warnings.
  - Added `src-tauri/tauri.ci.conf.json` (`bundle.createUpdaterArtifacts: false`) so unsigned CI builds work identically across bash/zsh and Windows PowerShell while `tauri.conf.json` keeps `createUpdaterArtifacts: true` for releases.
  - Re-ran CI on `main` and verified both Phase 7 and Phase 8 green on `macOS (universal)` and `Windows (x64)`.
- **1.0 polish (`src-tauri/icons/`, `src-tauri/src/store/mod.rs`, `src-tauri/src/windows/tray.rs`, `src/app/App.tsx`, `src/components/SettingsPopover.tsx`, `README.md`)**:
  - Regenerated the full app icon set (`icon.icns`, `icon.ico`, and PNG sizes via `pnpm tauri icon`) with a macOS-proportioned frosted-glass squircle sticky-note design.
  - Added an **About Glass Notes** modal (accessible from Settings → About and the menu bar → About Glass Notes) showing the live app version (`CARGO_PKG_VERSION`), a clickable GitHub Releases link opened via `platform::open_url`, and a manual **Check for updates** button.
  - Updated the first-run welcome note (`WELCOME_NOTE_BODY`) to cover all 1.0 features and shortcuts; confirmed zero `TEMP`/`TODO`/`FIXME` markers in `src/` and `src-tauri/src/`.
  - Added **First launch (macOS)** (ad-hoc Open Anyway instructions) and **Releasing (macOS)** sections to `README.md`.
- **Tauri updater (`src-tauri/tauri.conf.json`, `src-tauri/src/updater.rs`, `src/app/App.tsx`)**:
  - Configured `plugins.updater.pubkey` (from `~/.tauri/glasspad.key.pub`, public key only), `endpoints` pointing to `https://github.com/logsar-dev/glasspad/releases/latest/download/latest.json`, and `bundle.createUpdaterArtifacts: true`.
  - Added a background update checker (`updater::start_background_update_checker`) that checks shortly after launch and every 6 hours (`21_600 s`), emitting `app:update-available` so the UI asks the user before installing (**Later** / **Install & Restart**, flushing unsaved edits first).
- **Local macOS release script (`scripts/release-macos.sh`)**:
  - Automatically selects **Signed mode** when a `Developer ID Application` identity exists in the login keychain (sign, `xcrun notarytool submit --keychain-profile glasspad-notary --wait`, `xcrun stapler staple`, `spctl -a -vvv -t install`, `codesign --verify --deep --strict`) or **Ad-hoc mode** (`signingIdentity: "-"`, skips notarization with a clear warning, runs `codesign --verify --deep --strict`).
  - Verifies clean working tree, installed Apple targets, and all local checks (`pnpm lint`, `pnpm test`, `cargo fmt`, `cargo clippy`, `cargo test`, release 1,000-note perf test), prompts silently for the `~/.tauri/glasspad.key` password without echoing or storing it, bumps version in `package.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, and `src-tauri/tauri.conf.json`, builds `--target universal-apple-darwin`, stages space-free release asset names, generates `latest.json` (`darwin-universal`, `darwin-aarch64`, and `darwin-x86_64`), commits & tags `v<version>`, and publishes the GitHub Release via `gh release create`.

## Checks run

- `bash -n scripts/release-macos.sh`: passed
- `pnpm lint`: passed (0 errors, 0 warnings)
- `pnpm test`: 48/48 Vitest tests passed (7 test files)
- `cargo fmt --check` (including `rustfmt --check src/platform/windows.rs`): passed
- `cargo clippy --all-targets -- -D warnings`: passed
- `cargo test`: 40/40 Rust tests passed (including pre-import backup pruning and updater info/interval tests)
- `CI=true pnpm tauri build --config '{"bundle":{"createUpdaterArtifacts":false}}'` + 7 s macOS launch smoke test: passed
- **CI run**: [GitHub Actions run 47678674455](https://github.com/logsar-dev/glasspad/actions/runs/47678674455) — **green** on both `macOS (universal)` (4m26s) and `Windows (x64)` (4m25s), zero Node 20 deprecation warnings

## Decisions beyond the brief

- Included `darwin-aarch64` and `darwin-x86_64` alongside `darwin-universal` in `latest.json` (all pointing to the universal `.app.tar.gz` and its signature) because `tauri-plugin-updater` resolves `{os}-{arch}` at runtime on Apple Silicon and Intel Macs.
- Staged space-free release filenames (`Glass-Notes-<version>-universal.dmg`, `Glass-Notes-<version>-universal.app.tar.gz`, and `.sig`) before uploading to GitHub Releases so GitHub's space-to-dot filename normalization never breaks the download URL in `latest.json`.
- Added `src-tauri/tauri.ci.conf.json` for CI's unsigned build step so PowerShell on `windows-latest` does not strip JSON quotes from an inline `--config` flag.

## Remaining owner steps (Step 6)

Because agents never see or enter the private updater key password (`~/.tauri/glasspad.key`), the owner runs:

1. `./scripts/release-macos.sh 1.0.0` (ships macOS 1.0.0 in ad-hoc mode and creates GitHub Release `v1.0.0`).
2. Download and install `Glass-Notes-1.0.0-universal.dmg` (one-time Open Anyway), create a note/sticky/setting.
3. `./scripts/release-macos.sh 1.0.1` and confirm `1.0.0` updates itself to `1.0.1` while keeping all notes, stickies, and settings.
