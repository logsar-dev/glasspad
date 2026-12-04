# Phase 4 — Float on Top

Goal: one click turns the main window into a compact panel that stays above other
apps. Read `AGENTS.md` first. Phase 3 must be done.

## Steps

1. A "Float on Top" button in the title bar (and Cmd/Ctrl+Shift+F) toggles float mode.
2. Float mode: the main window shrinks to a compact layout (sidebar hidden, tabs
   bar kept, editor), default 360x480, stays on top. Toggling back restores the
   previous size, position and layout.
3. Floating size and position are saved separately from the normal window
   (`workspace.mainWindow.floatRect`) and restored on launch if the app quit floating.
4. macOS (`platform/macos.rs`): convert the main window to an NSPanel with
   `tauri-nspanel`; floating window level; collection behavior
   canJoinAllSpaces + fullScreenAuxiliary; non-activating so clicks do not steal
   focus from the app behind until you type. Convert back on exit.
5. Windows (`platform/windows.rs`): `set_always_on_top(true)`; keep it in the
   taskbar; restore normal z-order on exit.
6. Expose both through `platform::set_floating(window, bool)`; no OS checks elsewhere.
7. Sync: the floating window is the same window, so editing keeps working with
   the Phase 1 events; verify a sticky later can coexist (Phase 5).

## Done when

- [ ] macOS: the panel stays visible over a full-screen browser and on every desktop (Space).
- [ ] Windows: the panel stays above maximised normal apps.
- [ ] Typing in the panel works and saves; toggling back restores the old layout.
- [ ] Float state and position restore after relaunch.
- [ ] CI passes; `AGENTS.md` phase status updated.
