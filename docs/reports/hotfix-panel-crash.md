# Hotfix Report — Crash When Closing Floating Windows & X-Close Bug

**Commits:** `355cdcb`, `71f2ec0` (plus this report)  
**CI Run:** [#47745344558](https://github.com/logsar-dev/glasspad/actions/runs/47745344558) — `macOS (universal)` green (7m6s), `Windows (x64)` green (5m36s)  
**Brief:** `docs/phases/hotfix-panel-crash.md`

---

## 1. Root Causes Found

### A. 1.0.0 `SIGABRT` crash in `tao::platform_impl::platform::observer::control_flow_end_handler`

Inspecting the original 1.0.0 crash report (`glass-notes-2026-12-07-033831.ips`) and reproducing the lifecycle live under `pnpm tauri dev` revealed **three** interacting macOS AppKit / `tauri-nspanel` defects:

1. **ObjC `NSException` from `object_setClass` clobbering AppKit KVO (`NSKVONotifying_*`):**
   - Frame 5 of the 1.0.0 crash report showed `___rust_foreign_exception` unwinding across `tao`'s `catch_unwind` in `control_flow_end_handler`.
   - Reproducing the sticky open/close loop live in `pnpm tauri dev` immediately reproduced the exact uncaught Objective-C exception:
     ```text
     *** Terminating app due to uncaught exception 'NSRangeException', reason:
     'Cannot remove an observer <_NSTouchBarFinderObservation> for the key path
     "nextResponder" from <TaoWindow> because it is not registered as an observer.'
     ```
   - On macOS, AppKit attaches `_NSTouchBarFinderObservation` via KVO on every displayed window's `"nextResponder"`, dynamically swizzling the window's `isa` to `NSKVONotifying_<Class>`. Calling `object_setClass` on a live window — either when toggling Float on Top after display or when swapping the class back on exit/close — destroys Foundation's `NSKVONotifying_*` subclass while the observer is still registered, crashing on the next `NSDisplayCycleFlush`.
2. **`tauri-nspanel` v2 (`18ffb9a2`, already HEAD of `v2`) refcount & `dealloc` bugs:**
   - `RawNSPanel::from_window` wraps `window.ns_window()` (a borrowed pointer) with `Id::from_retained_ptr` without retaining it and stores `ShareId<RawNSPanel>` permanently in a private `WebviewPanelManager` map with no `remove` API. Reopening a sticky with the same label (`sticky-<id>`) overwrites the map entry and calls `objc_release` on the previously destroyed `NSWindow`.
   - `RawNSPanel::dealloc` calls `[NSObject dealloc]` directly, skipping `[NSPanel dealloc]` and `[NSWindow dealloc]`.
3. **macOS 26 WebKit teardown crash caught during stress test (`glass-notes-2026-12-07-044242.ips`):**
   - Destroying multiple freshly-opened auto-focused sticky windows during Import Replace triggered `EXC_BAD_ACCESS` (`SIGSEGV` at `0x20`) inside `WebKit::WebViewImpl::requestCandidatesForSelectionIfNeeded()` when an in-flight text-candidate callback fired after the window was torn down without first resigning first responder.

### B. X-close button not closing windows

1. **Missing `core:window:allow-destroy` capability:** `src/app/App.tsx` registered `win.onCloseRequested(...)`, whose Tauri JS implementation calls `await this.destroy()` (`plugin:window|destroy`) when not prevented. Because `src-tauri/capabilities/default.json` only had `core:window:allow-close` and lacked `core:window:allow-destroy`, clicking the main window's red X failed silently with an ACL permission error in both normal and float modes.
2. **Swallowed first clicks on inactive windows / non-activating panels (`accept_first_mouse: false`):** Wry defaults `WryWebView::acceptsFirstMouse:` to `NO`. None of our windows (`main`, `sticky-*`, `menubar-panel`) enabled `acceptFirstMouse`, so clicks on the X button of an inactive window or non-activating `NSPanel` were swallowed by AppKit instead of firing the DOM click handler on the first click.
3. **Silent `win.destroy()` errors:** `stickies.rs` discarded `win.destroy()` results with `let _ =` and did not tear down panel state beforehand or fall back to `hide()`.

---

## 2. Fixes Implemented

1. **Panic hook & crash logs (`src-tauri/src/crash_log.rs`, `src-tauri/src/main.rs`, `src-tauri/src/commands.rs`, `src/app/App.tsx`):**
   - Installed `std::panic::set_hook` in `main()` before `tauri::Builder::default()` so startup and runtime panics are persisted to `<app data>/logs/crash-<unix_ms>.log` (version, timestamp, thread name, location, message, and `Backtrace::force_capture()`), keeping the newest 5 files, before chaining to the previous hook.
   - Added `crash_log::log_runtime_error` to record any non-fatal window-close or panel-teardown failures to both `stderr` and `<app data>/logs/runtime-errors.log`.
   - Added the `open_logs_folder` Tauri command and an **Open logs folder** button in Settings → About.
   - Added 3 Rust tests in `crash_log.rs`, including a test that triggers a real panic on a worker thread and verifies the generated `crash-*.log` contents and newest-5 pruning.
2. **KVO-safe macOS panel lifecycle (`src-tauri/src/platform/macos.rs`, `mod.rs`, `windows.rs`):**
   - Kept `tauri-nspanel` as the locked dependency (`v2` branch is already at its latest commit `18ffb9a2`) while bypassing its leaky `to_panel()` / `WebviewPanelManager` and broken `RawNSPanel::dealloc`.
   - Defined `GlassNotesPanel` as a clean `NSPanel` subclass (implementing only `canBecomeKeyWindow -> YES` so standard `[NSPanel dealloc]` → `[NSWindow dealloc]` runs cleanly).
   - Added `platform::prepare_panel(window)` called once at window creation (hidden / before the first RunLoop display cycle attaches KVO), with a guard never to swizzle an `NSKVONotifying_*` class.
   - Added `platform::release_panel(window)` (Windows: no-op) that runs on the main thread, resigns first responder (`makeFirstResponder:nil`) and orders the window out (`orderOut:nil`) so WebKit cancels in-flight text-candidate callbacks cleanly, resets floating/non-activating flags, restores level/style mask/collection behavior, and clears `SAVED_WINDOWS` / `CONVERTED_PANELS` without disturbing KVO's `NSKVONotifying_GlassNotesPanel` isa.
   - Ensured all AppKit/ObjC panel calls execute on the macOS main thread (`pthread_main_np` + `run_on_main_thread`).
3. **Safe window closing & label reuse (`src-tauri/src/windows/mod.rs`, `stickies.rs`, `menubar.rs`, `main.rs`):**
   - Added `windows::close_window_safely(&win)` calling `platform::release_panel` before `win.destroy()`, logging any error to `stderr` + `<app data>/logs/`, and falling back to `win.hide()` so windows never fail silently.
   - Wired `close_window_safely` across `close_sticky`, `close_sticky_window_if_open`, `reconcile_stickies_after_import`, and the new `close_main_window` command.
   - Wired `platform::release_panel` into `WindowEvent::CloseRequested`, `RunEvent::ExitRequested` (when allowing exit), and `RunEvent::Exit`, and cleared platform state before reusing `sticky-<id>` labels.
   - Added `windows::ensure_main_window` so closing the main window with X and later reopening it from a sticky, the menu bar panel, tray menu, single-instance launch, or macOS Dock click (`RunEvent::Reopen`) cleanly recreates and restores the main window.
4. **First-click X-close across all windows (`tauri.conf.json`, `capabilities/default.json`, `TitleBar.tsx`, `App.tsx`, `StickyApp.tsx`):**
   - Enabled `acceptFirstMouse: true` (`main`) and `.accept_first_mouse(true)` (`sticky-*` and `menubar-panel`).
   - Added `core:window:allow-destroy` and `core:window:allow-hide` to `src-tauri/capabilities/default.json`.
   - Marked window control groups and close buttons with `data-tauri-drag-region="false"`.
   - Routed main window close through `flushEditor()` → `storeApi.closeMainWindow()` (with `destroy()`/`hide()` fallbacks and `closingRef` reset on error).

---

## 3. Live Stress Test on macOS (1.1.0 Code)

Ran `pnpm tauri dev` from Terminal against an isolated temporary data directory (`/tmp/glassnotes-stress-run`, leaving the owner's real database untouched) driving the real macOS AppKit / Tao / Wry / WebKit event loop across 9 automated scenarios:

1. Open and close the same sticky (`sticky-<id>`) **35 times** with Always on top ON — **PASS** (12.9s)
2. Toggle Always on top **35 times** on an open sticky — **PASS** (16.3s)
3. Toggle Float on Top on the main window **35 times** — **PASS** (19.6s)
4. Close and reopen the main window (alternating floating and normal modes) **6 times** — **PASS** (23.2s)
5. Open and close the menu bar panel **55 times** (including opening/closing stickies from the panel) — **PASS** (32.4s)
6. Toggle Stickies Only on/off **10 times** with floating stickies open — **PASS** (34.6s)
7. Import Replace with 3 floating stickies open (**5 rounds**) — **PASS** (38.0s)
8. Live DOM first-click X-close verification on: on-top sticky, normal sticky, normal main window, floating main window, plus menu bar panel Escape dismissal — **PASS** (41.9s)
9. Sustained mixed soak (**25 additional cycles** of sticky open/close + main float toggle + menu bar panel open/close) — **PASS** (56.1s total)

Result: **0 panics, 0 crashes, 0 new `.ips` reports in `~/Library/Logs/DiagnosticReports/`, and 0 error logs in `<app data>/logs/`.**

---

## 4. Verification & Checks

- `pnpm lint` (`tsc --noEmit && eslint . && prettier --check .`): **PASS**
- `pnpm test`: **PASS** (8 files, 52/52 Vitest tests)
- `cargo fmt --check` & `rustfmt --check src/platform/windows.rs`: **PASS**
- `cargo clippy --all-targets -- -D warnings`: **PASS** (0 warnings)
- `cargo test`: **PASS** (47/47 Cargo tests, including 3 new `crash_log` tests)
- `CI=true pnpm tauri build --config src-tauri/tauri.ci.conf.json`: **PASS** (`Glass Notes.app` + `.dmg`)
- GitHub Actions CI run [#47745344558](https://github.com/logsar-dev/glasspad/actions/runs/47745344558): **PASS** on both `macOS (universal)` and `Windows (x64)`
- Architecture Rule 1 verified: zero `#[cfg(target_os = ...)]` outside `src-tauri/src/platform/`.

### Could not verify locally

- Windows runtime behavior (no Windows machine locally; Windows compilation, formatting, clippy, unit tests, and unsigned installer build all verified green on CI `windows-latest`).
- Physical mouse clicks across another active macOS app (first-mouse acceptance is enabled via Wry's `accept_first_mouse(true)` on every window and DOM X-button clicks were verified in live windows; a quick manual click from another active app is recommended when testing the 1.1.0 build).

---

## 5. Next Step (Owner)

Ready for the owner to run `./scripts/release-macos.sh 1.1.0` when ready (not run by the agent).
