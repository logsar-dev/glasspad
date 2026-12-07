# Hotfix review — floating window crash and x-close

Reviewer: Claude. Read: the report, `platform/macos.rs` panel lifecycle,
`prepare_panel` call sites, crash log hook. CI run 47745344558 green (as reported).

**Verdict: accepted.** Strong root-cause work: the 1.0.0 crash was an
Objective-C exception from swapping a live window's class under AppKit's KVO
(`NSKVONotifying_*`), plus tauri-nspanel v2's missing retain and broken
`dealloc`, plus a WebKit teardown crash; x-close failed because
`core:window:allow-destroy` was missing and first clicks were swallowed. The fix
swaps the class once, before the first display, to an app-owned `NSPanel`
subclass with a normal `dealloc`, and never swaps it back. Crash messages now go
to `logs/crash-*.log`.

## Owner checks before releasing 1.1.0

- [ ] Click a sticky's x while another app is active: it closes on the first click.
- [ ] Main window (not floating) still shows in Mission Control, Cmd+` cycling
      and the Window menu. It is now always an NSPanel subclass; panels are
      sometimes left out of those. If it is missing, add
      `canBecomeMainWindow -> YES` to `GlassNotesPanel` (one method, like
      `canBecomeKeyWindow`) in 1.1.1.
- [ ] Float on Top over a full-screen app; menu bar panel over a full-screen app.
- [ ] Settings -> About -> Open logs folder opens Finder.
