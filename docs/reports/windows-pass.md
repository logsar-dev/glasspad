# Windows Pass Report (Release 1.2.0 — Part A & Part B)

**Commits:** `3a1568d`, `840ce4c`, `b508afd` (plus this report)  
**CI Run:** [#48116758854](https://github.com/logsar-dev/glasspad/actions/runs/48116758854) — `macOS (universal)` green (5m21s), `Windows (x64)` green (6m43s)  
**Brief:** `docs/phases/windows-pass.md`

---

## 1. Part A — Windows Quality Fixes

Audited every Windows code path across all 8 items in `docs/phases/windows-pass.md` and fixed the issues found:

1. **Windows 11 DWM rounded corners & glass (`src-tauri/src/platform/windows.rs`):**
   - Implemented `prepare_panel` on Windows to call `DwmSetWindowAttribute(hwnd, DWMWA_WINDOW_CORNER_PREFERENCE (33), DWMWCP_ROUND (2))` on Windows 11 (build `>= 22000`), skipping Windows 10. Reuses system `dwmapi.dll` and Tauri's existing `window.hwnd()` with zero new dependencies.
   - Dispatched Acrylic/blur drag-restore (`handle_window_moved`) onto the UI thread via `win.run_on_main_thread(...)` instead of calling `SetWindowCompositionAttribute` from a background sleep thread.
   - Kept near-transparent Acrylic tint alphas (`1 / 14 / 28`), Windows 10 blur fallback, and Clear (`Off`) removal.
2. **Taskbar presence for floating main window vs. tray panel (`src-tauri/src/platform/windows.rs`):**
   - Fixed a bug in `set_floating` that unconditionally called `window.set_skip_taskbar(false)` on every floating window (which would have overridden `skip_taskbar(true)` on `menubar-panel` and created a taskbar button for the tray notes panel). Now only `"main"` calls `set_skip_taskbar(false)`.
3. **Tray & notes panel positioning + click handling (`src-tauri/src/windows/menubar.rs`, `src-tauri/src/windows/tray.rs`, `src-tauri/src/platform/`):**
   - Upgraded tray notes panel placement (`compute_menubar_panel_position_in_work_area`) to use `monitor.work_area()` alongside full monitor bounds in **physical pixels** (`PhysicalPosition`), anchoring:
     - **above** a bottom taskbar (Windows 11/10 default),
     - **below** a top taskbar / macOS menu bar,
     - **to the right** of a left taskbar,
     - **to the left** of a right taskbar,
     all clamped strictly inside the usable work area and accurate across mixed-DPI multi-monitor setups.
   - Added `platform::tray_toggle_on_mouse_up()` (`true` on Windows, `false` on macOS) so Windows toggles the panel on `MouseButtonState::Up` — preventing `WM_LBUTTONUP` over the Windows taskbar from immediately stealing focus and firing `Focused(false)` right after opening.
4. **Mixed-DPI multi-monitor stickies & work-area bounds (`src-tauri/src/windows/stickies.rs`):**
   - Switched `monitor_to_bounds` to clamp stickies to `monitor.work_area()` (while keeping `monitor.size()` for the monitor ID string so saved macOS monitor IDs remain 100% backwards-compatible).
   - Stored `scale_factor` on `MonitorBounds` and positioned spawned stickies with `PhysicalPosition` (`logical_origin_to_physical(rect.x, rect.y, target_scale)`) followed by `LogicalSize` so restoring a sticky onto a secondary monitor with a different DPI scale (e.g. 100% primary + 150%/200% secondary) places it at the exact target coordinates instead of multiplying by the primary monitor's DPI.
5. **Windows shortcuts, welcome note & title bar drag (`src-tauri/src/store/mod.rs`, `src/components/TitleBar.tsx`):**
   - Added `platform::is_macos()` (kept strictly behind `platform/`) and updated `welcome_note_body(is_macos)` so fresh Windows installs get clean Windows shortcuts (`Ctrl+N`, `Ctrl+Shift+F`, `Ctrl+Alt+N`, `Ctrl+Alt+S` — no `Cmd` or `Option`), while macOS gets `Cmd` and `Ctrl+Option`.
   - Verified `Segoe UI Variable` / `Segoe UI` font stack in `src/theme/tokens.css`, verified `TitleBar.tsx` places minimize/maximize/close on the right on Windows, and added `data-tauri-drag-region` to the Windows `leftGroup` header container so the full title bar drags and double-click maximizes reliably.
6. **System features & files verified by code audit:**
   - Verified `Control+Alt+KeyN` / `Control+Alt+KeyS` global hotkeys, `set_content_protected` (`WDA_EXCLUDEFROMCAPTURE`), `tauri-plugin-autostart`, `tauri-plugin-single-instance`, `%APPDATA%\app.glassnotes.desktop\logs` crash logs + `explorer` in `open_logs_folder`, Windows filename sanitization (`/\:*?"<>|`) in `io.rs`, drag-and-drop path extension classification in `src/backdrops/index.ts`, and first-click `×` close handlers.

---

## 2. Part B — Windows Release Pipeline & macOS Notarization Resilience

1. **NSIS & WebView2 config (`src-tauri/tauri.conf.json`):**
   - Configured `bundle.windows.nsis.installMode: "currentUser"` (per-user install, no UAC admin prompt) and `bundle.windows.webviewInstallMode: { "type": "downloadBootstrapper", "silent": true }`.
   - Verified Windows icon set (`icons/icon.ico`, PNGs, Square logos) is present and bundled.
2. **Automated Windows release workflow (`.github/workflows/release-windows.yml` + `scripts/merge-latest-json.py`):**
   - Triggers on `release: [published]` and `workflow_dispatch` (with a required `tag` input for re-runs / rc dry runs).
   - Checks out the exact release tag, verifies `TAURI_SIGNING_PRIVATE_KEY` is present (never echoed, no `set -x`), and fails loudly if `src-tauri/tauri.conf.json` version differs from the tag.
   - Builds `pnpm tauri build --bundles nsis` with updater signing, renames to `Glass-Notes-<version>-x64-setup.exe` and `Glass-Notes-<version>-x64-setup.exe.sig`.
   - Downloads the release's existing `latest.json`, merges `"windows-x86_64"` via `scripts/merge-latest-json.py` (preserving all `darwin-*` entries untouched; 4 built-in Python unit tests), and uploads `.exe`, `.sig`, and `latest.json` with `gh release upload --clobber`.
3. **macOS release script retries & resume (`scripts/release-macos.sh`):**
   - Submits to Apple notarization via `--output-format json`, prints the submission ID immediately, and retries transient `notarytool wait` failures up to 5 times with backoff (failing immediately with `notarytool log` if Apple returns `Invalid`/`Rejected`).
   - Added `--resume <submission-id>` mode to finish notarization wait, stapling, `spctl`, staging, tagging, and publishing without rebuilding.
   - Automatically passes `--prerelease` to `gh release create` for pre-release versions containing `-` (such as `1.2.0-rc.1`), or when `--prerelease` is passed explicitly.
4. **Docs & Windows QA checklist:**
   - Updated `README.md` with macOS + Windows download/first-launch instructions (including Windows SmartScreen **More info → Run anyway**) and the combined macOS + GitHub Actions Windows release flow.
   - Added `docs/reviews/windows-checklist.md` for hand-testing on Windows 11 (and Windows 10 if available).

---

## 3. Checks & Verification

- `pnpm lint` (`tsc --noEmit && eslint . && prettier --check .`): **PASS**
- `pnpm test`: **PASS** (8 files, 52/52 Vitest tests)
- `cargo fmt --check` & `rustfmt --check src/platform/windows.rs`: **PASS**
- `cargo clippy --all-targets -- -D warnings`: **PASS** (0 warnings on both macOS and Windows)
- `cargo test`: **PASS** (50/50 Cargo tests on macOS, 52+ on Windows including `platform::windows::tests` — 3 new tests added for bottom/top/left/right taskbars & mixed-DPI work-area placement, mixed-DPI sticky restore, and OS-native welcome note shortcuts)
- `python3 scripts/merge-latest-json.py --self-test`: **PASS** (4/4 tests)
- `bash -n scripts/release-macos.sh`: **PASS**
- `CI=true pnpm tauri build --config src-tauri/tauri.ci.conf.json` (local macOS): **PASS** (`Glass Notes.app` + `.dmg`)
- GitHub Actions CI run [#48116758854](https://github.com/logsar-dev/glasspad/actions/runs/48116758854): **PASS** on both `macOS (universal)` (5m21s, after one GitHub arm64 runner-queue timeout rerun) and `Windows (x64)` (6m43s, including NSIS `.exe` + MSI bundle artifacts)
- Architecture Rule 1 verified: zero `#[cfg(target_os = ...)]` outside `src-tauri/src/platform/`.
- Verified GitHub Actions secrets on `logsar-dev/glasspad`: both `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` are configured.

### Could not verify locally

- Live Windows 11 / Windows 10 runtime behavior (Acrylic visual look, drag workaround feel, DWM rounded corners, Windows 10 shadow rendering, mixed-DPI live window move, tray click timing, SmartScreen prompt, per-user NSIS install, and in-app updater upgrade). Every one of these items is listed in `docs/reviews/windows-checklist.md`.

---

## 4. Next Steps for the Owner (RC Dry Run & 1.2.0 Release)

Do **not** run `1.2.0` until the RC dry run and `docs/reviews/windows-checklist.md` pass on Windows 11.

### Step 1 — Run the `v1.2.0-rc.1` dry run (pre-release)

```bash
./scripts/release-macos.sh 1.2.0-rc.1
```

- Automatically marks `v1.2.0-rc.1` as a **Pre-release** on GitHub (so existing 1.1.0 users on `releases/latest` are unaffected).
- Automatically triggers `.github/workflows/release-windows.yml` (or you can also test **Actions → Release Windows → Run workflow** with `tag: v1.2.0-rc.1`).
- Confirm on the `v1.2.0-rc.1` release page that:
  1. `Glass-Notes-1.2.0-rc.1-x64-setup.exe` and `Glass-Notes-1.2.0-rc.1-x64-setup.exe.sig` are attached alongside the macOS assets.
  2. `latest.json` contains `darwin-universal`, `darwin-aarch64`, `darwin-x86_64`, **and** `windows-x86_64`.

### Step 2 — Test on Windows 11

- Download `Glass-Notes-1.2.0-rc.1-x64-setup.exe` on Windows 11 and walk through `docs/reviews/windows-checklist.md`.
- Note anything that fails so we can fix it before cutting `1.2.0`.

### Step 3 — Clean up the RC pre-release, then ship `1.2.0`

```bash
gh release delete v1.2.0-rc.1 --repo logsar-dev/glasspad --yes
git push origin :refs/tags/v1.2.0-rc.1
git tag -d v1.2.0-rc.1
# When ready for the final release:
./scripts/release-macos.sh 1.2.0
```
