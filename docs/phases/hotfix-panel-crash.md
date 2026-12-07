# Hotfix — crash when closing floating windows (ship inside 1.1.0)

Read `AGENTS.md` first. Do this before the owner releases 1.1.0.

## What happened

Installed 1.0.0 quit after ~80 minutes (crash report 2026-12-07 03:38, macOS
26.6.2, Apple Silicon): `SIGABRT`, "abort() called" from a Rust panic inside
`tao::platform_impl::platform::observer::control_flow_end_handler` on the main
thread. The panic message was lost (app started from Finder, stderr goes
nowhere). Our own code has no `unwrap`/`expect` outside tests, so the panic is
in library code during event handling.

Most likely cause (to confirm): windows converted to NSPanel by `tauri-nspanel`
(main window in float mode, every sticky with "Always on top", and now the
menu bar panel) are later `destroy()`ed or re-converted while still swizzled to
the panel class and still registered in tauri-nspanel's panel manager.
`stickies.rs` calls `win.destroy()` on such windows (close_sticky,
close_sticky_window_if_open, import reconcile), and `CONVERTED_PANELS` /
the nspanel manager keep entries for labels like `sticky-<id>` that are reused
when the same note is popped out again.

## Also reported by the owner

The **x button does not close** windows (seen on 1.0.0). This fits the same
cause: `close_sticky` / `close_sticky_window_if_open` call `win.destroy()` and
discard the error (`let _ =`), so a sticky that is still an NSPanel can fail to
close silently and stay on screen, and its stale panel entry can crash the app
later. Check the main window's x in float mode and the menu bar panel too.

## Fixes

1. **Never lose a panic message again.** In `main.rs`, before building the app,
   install `std::panic::set_hook` that writes the message, location, thread name,
   app version and a `std::backtrace::Backtrace::force_capture()` to
   `<app data>/logs/crash-<unix_ms>.log` (keep the newest 5) and then calls the
   default hook. Add "Open logs folder" to Settings -> About.
2. **Tear panels down safely before closing.** Add `platform::release_panel(window)`
   (macOS: if the window was converted, run the exit path of `set_floating(false)`
   so the original class, level, mask and collection behaviour are restored;
   remove the label from `CONVERTED_PANELS` and from tauri-nspanel's manager if
   it exposes removal; Windows: no-op). Call it before every `destroy()` /
   `close()` of a sticky, the main window and the menu bar panel, and in
   `WindowEvent::CloseRequested` / `Destroyed` handlers.
2b. **Closing must work and must never fail silently.** After `release_panel`,
   close the window; if `destroy()` returns an error, log it (`eprintln!` and the
   crash log folder) and fall back to `hide()` so the user always sees it go.
   Same for the main window x (in and out of float mode) and the menu bar panel.
   The x button in each window must close it on the first click, including when
   the app is not active (non-activating panels).
3. **Label reuse.** When a sticky for the same note is opened again, make sure no
   stale panel entry exists for `sticky-<id>` (clear on destroy, see 2).
4. **Reproduce and prove it.** Run the app with `pnpm tauri dev` from Terminal
   and stress it for 5 minutes: open and close the same sticky 30 times with
   Always on top on; toggle Always on top 30 times; toggle Float on Top on the
   main window 30 times; open/close the menu bar panel 50 times; Stickies Only
   on/off; import Replace with stickies open. No panic, no crash. Write what you
   did and saw in the report. If a panic does appear, quote its message and fix
   that cause too.
5. If a panic is found inside `tauri-nspanel` itself, check for a newer commit
   on its `v2` branch; update only with a note in the report (it is already a
   listed dependency).

## Done when

- [ ] Panic hook writes `logs/crash-*.log`; a test triggers a panic in a test
      binary and checks the file content (or unit-test the formatting function).
- [ ] The x closes a sticky (on top and not), the main window (floating and
      normal) and the menu bar panel on the first click, every time.
- [ ] Stress run in step 4 completes with no crash, on the 1.1.0 code.
- [ ] All local checks pass; CI green; `docs/reports/hotfix-panel-crash.md`.
- [ ] Owner then releases `./scripts/release-macos.sh 1.1.0` (menu bar panel + this fix).
