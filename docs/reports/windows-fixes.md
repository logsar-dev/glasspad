# Windows Fixes Report (1.2.0-rc.1 QA on Windows 11)

**Commits:** `a9698cd`, `3089aad`, `8d2d71e`, `11ab25f`, `3f69aa6` (plus this report)
**Tested on:** Windows 11 Pro 10.0.26200, 150% scaling, single 1920×1080 monitor,
with `pnpm tauri dev` and the installed `1.2.0-rc.1` NSIS build.
**Method:** WebView2 remote debugging (`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=…`)
to click UI, call commands and watch IPC traffic and the console, plus real
Win32 mouse/keyboard input (title-bar drags, tray icon clicks, global hotkeys),
Win32 window state (topmost, display affinity, DWM corners) and screenshots.

---

## 1. Reported bugs: New note and Float on Top / pop-out "do nothing"

**Root cause: one IPC deadlock.** On Windows, a synchronous Tauri command runs on
the main thread inside WebView2's IPC handler. `open_sticky`,
`open_sticky_from_menubar` and `create_note_from_menubar` were sync and build a
new webview window, which deadlocks there (wry#583, documented by Tauri). The
sticky's webview got created but the command never returned, and **every later
IPC call from every window hung**. New note, Float on Top, glass strength,
title-bar dragging (`start_dragging` is an IPC call) and autosave ("Saving…"
never cleared) all stopped. Frontend-only features (Settings panel, theme,
opacity slider) kept working, which is why the app looked half-alive. macOS
does not have this restriction, so it was never seen there.

Confirmed on the installed rc.1: launch → drag → New note works. Pop out a
sticky (Ctrl+Shift+S) → every command times out, dragging stops.

**Ruled out:** a main thread waiting on itself. The only blocking helper,
`run_on_main_thread_sync`, is macOS-only and already runs inline on the main
thread. All Windows `run_on_main_thread` calls (including the Acrylic
drag-restore) are fire-and-forget. Launch → drag (Clear and Medium glass) →
New note did not hang on rc.1 command code.

**Fix (`a9698cd`, `8d2d71e`, `src-tauri/src/commands.rs`):** every command that
can create a window is `async` and runs through a new `run_window_task` helper
(`spawn_blocking`): `open_sticky`, `open_sticky_from_menubar`,
`create_note_from_menubar`, `set_stickies_only`, `show_main_window`,
`open_note_in_main_from_menubar`, `close_sticky`. No OS checks were added
outside `platform/`. The regression test `window_creating_commands_are_async`
fails if any command reaching a window-creating helper becomes sync again.

## 2. Other fixes from the checklist pass

| Commit | Problem | Fix |
| --- | --- | --- |
| `3089aad` | Every sticky had its own taskbar button. | Owner decision: stickies are reached via the tray and Ctrl+Alt+S. Stickies are built with `skip_taskbar(true)` (no-op on macOS). Show/Hide All Stickies now treats a minimized sticky (e.g. after Win+D) as hidden and restores it. Test: `minimized_or_hidden_stickies_are_revealed_by_tray_toggle`. |
| `8d2d71e` | In Stickies Only, closing the last sticky left no window on screen. | `close_sticky` leaves Stickies Only when no other sticky is open, which shows the main window again. Both OSes. Test: `closing_last_sticky_leaves_stickies_only_mode`. |
| `11ab25f` | The sticky ⋯ menu was clipped in small stickies ("Show main window" off-screen). | Popover capped at the window height and scrolls. On a rolled-up sticky, ⋯ expands it first. Test: `shouldExpandBeforeMenu`. |
| `3f69aa6` | Launching a second copy showed the main window but left Stickies Only on (stale tray tick; next launch hid main again). | The single-instance callback goes through `stickies::show_main_window` and refreshes the tray menu. |

## 3. Checklist results (dev build with all fixes)

| Area | Result |
| --- | --- |
| New note (+), typing, "Saved" status | ✅ |
| Float on Top on/off (compact 360×480, restores size) | ✅ |
| Pop out (Ctrl+Shift+S, tray panel, ⋯ menus), Stickies Only, Show main window | ✅ |
| Sticky ×, tint, roll-up, always-on-top toggle, opacity | ✅ |
| Dragging main window and stickies by the title bar (real mouse input), before and after pop-out, Clear and Medium glass | ✅ (the other session's "sticky doesn't drag" came from its synthetic mouse; real drags moved and saved position) |
| Windows 11 rounded corners (DWM corner preference = round) on all windows | ✅ |
| Tray left-click: panel above the taskbar inside the work area, search focused, no taskbar button | ✅ |
| Tray panel closes on Esc and on click outside; New note in panel opens a sticky | ✅ |
| Tray right-click: native menu with 5 recent notes, New Note, Show/Hide All Stickies, Stickies Only, Settings, About, Quit | ✅ |
| Ctrl+Alt+N quick sticky; Ctrl+Alt+S hide/show all stickies | ✅ |
| Glass: Clear is see-through; Light/Medium/Heavy show frosted Acrylic | ✅ (see note below) |
| Hide from screen sharing (display affinity `WDA_EXCLUDEFROMCAPTURE` on main, stickies, panel) | ✅ |
| Launch at login (`HKCU\…\Run` entry added and removed) | ✅ |
| Single instance (second launch exits and brings back the main window) | ✅ after `3f69aa6` |
| No "Cmd"/"Option" in UI, tooltips or welcome note; Segoe UI Variable font | ✅ |

**Glass note (decision for the owner, not changed):** on Windows, Light, Medium and
Heavy look almost the same. Acrylic's blur radius is fixed by Windows; the
strength only changes the tint alpha (1 / 14 / 28 of 255, per the locked glass
rule). At 30% Surface Opacity the content behind becomes a soft frosted wash
in all three. If the levels should differ visibly, the tint alphas in
`platform/windows.rs` need raising. That changes the locked decision, so it
needs the owner's approval.

### Not verified on this PC

- Installer, SmartScreen, uninstall and updater (needs a CI-built installer from this commit).
- Mixed-DPI multi-monitor restore (one monitor available).
- Windows 10 blur fallback and shadow.
- Theme switching, backdrops, file drag-and-drop, import/export, Open logs folder,
  first-click close of the main window, title-bar double-click maximize.
  None of these were touched by these fixes.

### Small observations, not changed

- Dev console shows a `404` for `/favicon.ico` (`index.html` has no favicon link). Dev-only noise.
- WebView2 debugging only works when launched with the env var; nothing was added to the app for it.

## 4. Checks

- `pnpm lint`, `pnpm test` (53 tests), `cargo fmt --check`, `cargo clippy -- -D warnings`, `cargo test` (56 tests): all pass.
- CI: `3089aad` green on both jobs (run 48165595289). `8d2d71e`: Windows green; the macOS
  job was cancelled by GitHub ("not acquired by Runner … capacity constraints"), so no code ran.
  The push of this report triggers a full run covering all fixes.

## 5. Next steps for the owner

1. Build a new release candidate (e.g. `v1.2.0-rc.2`) from this commit and run the
   installer section of `docs/reviews/windows-checklist.md`. No release script was run here.
2. Decide whether Windows glass strengths should look more distinct (section 3 note).
