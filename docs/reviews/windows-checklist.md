# Windows owner checklist (1.2.0)

One pass by hand on Windows 11 (and Windows 10 22H2 if available) using the RC
installer (`Glass-Notes-1.2.0-rc.1-x64-setup.exe`) before cutting 1.2.0. Tick
each item; note anything wrong underneath it.

## Installer, SmartScreen, and Updates
- [ ] Download `Glass-Notes-<version>-x64-setup.exe` from the RC pre-release: SmartScreen shows "Windows protected your PC" once; clicking **More info → Run anyway** launches the installer.
- [ ] Per-user install completes without an Administrator (UAC) prompt; app icon appears cleanly in Start Menu, taskbar, and Alt+Tab.
- [ ] Uninstalling removes the app cleanly without deleting user notes in `%APPDATA%\app.glassnotes.desktop`.
- [ ] On a fresh launch with no existing database, the welcome note opens with **Windows shortcuts** (`Ctrl+N`, `Ctrl+Shift+F`, `Ctrl+Alt+N`, `Ctrl+Alt+S` — no `Cmd` or `Option`).
- [ ] Settings → About shows the correct version, GitHub Releases link opens in the default browser, and **Check for updates** reads `latest.json` cleanly (test an upgrade between two versions if available; verify notes, stickies, and settings survive).

## 1. Glass & Appearance
- [ ] Default Glass Strength is **Clear** (`Off`) and stays genuinely see-through at 30% Surface Opacity on both light and dark wallpapers.
- [ ] Switching Glass Strength to **Light**, **Medium**, and **Heavy** applies Windows 11 Acrylic (or plain blur on Windows 10) with near-transparent tint so Surface Opacity (30%–98%) drives readability.
- [ ] Theme switching (Dark / Light / System) updates the main window, stickies, and tray panel live, and follows Windows dark/light mode changes.
- [ ] Dragging a window with Acrylic enabled temporarily drops to plain tint while moving and smoothly restores Acrylic ~150 ms after releasing the mouse (no lag or rubber-banding).
- [ ] Text renders in **Segoe UI Variable** (Windows 11) / **Segoe UI** (Windows 10); Text Shadow toggles cleanly (auto below 50% opacity).

## 2. Window Frame & Controls
- [ ] Main window controls (minimize / maximize / close) sit on the **right** side of the custom title bar; red hover highlight on Close (`×`).
- [ ] Dragging anywhere along empty space on the title bar (including the title text and left/right spacer areas) moves the window smoothly.
- [ ] Double-clicking the title bar maximizes and restores the window reliably (does not immediately bounce back).
- [ ] Windows 11 displays clean native rounded corners (`DWMWA_WINDOW_CORNER_PREFERENCE`) on the main window, stickies, and tray panel, and squares cleanly when maximized.
- [ ] (Windows 10 if available) Verify `"shadow": true` renders a clean drop shadow without a white border artifact around transparent windows.

## 3. Float on Top & Stickies
- [ ] Toggle **Float on Top** (`Ctrl+Shift+F` or title bar button): main window shrinks to compact panel, stays above other apps, and remains visible in the Windows taskbar; toggling off restores prior size, position, and layout.
- [ ] Pop out notes as stickies (`Ctrl+Shift+S`, sidebar menu, or tab context menu); test Always on top, Roll up (button + double-click title bar), tint swatches, and per-sticky opacity (30%–98%).
- [ ] Type in a note open in both the main window and a sticky: changes stay live in sync without losing unsaved edits.
- [ ] Enable **Click-through** on a sticky: badge appears and clicks pass through to apps behind; press **Ctrl+Alt+S** to unlock click-through cleanly.
- [ ] Mixed-DPI multi-monitor test (e.g. 100% + 125%/150%/200% displays): move stickies onto the secondary monitor, quit, and relaunch — stickies reopen at their exact positions and sizes on the right monitor (and move onto the primary work area if a monitor is disconnected).
- [ ] **Stickies Only** mode hides the main window and survives relaunch; clicking **Show main window** from a sticky menu or tray restores it.

## 4. System Tray & Notes Panel
- [ ] Left-clicking the Glass Notes tray icon opens the frosted-glass notes panel (`320 x 460`) **above** a bottom taskbar, fully inside the usable work area (never overlapping the taskbar), with focus in the search box and **no** taskbar button for the panel.
- [ ] (If testing side or top taskbar on Windows 10) Panel opens beside a left/right taskbar or below a top taskbar, clamped inside the work area.
- [ ] Clicking outside the panel, pressing **Esc**, or left-clicking the tray icon a second time closes the panel cleanly (does not immediately reopen or flash closed on release).
- [ ] Right-clicking the tray icon opens the native menu (5 recent notes, New Note, Show/Hide All Stickies, Stickies Only, Settings, About, Quit).
- [ ] Clicking a note in the tray panel (or pressing Enter / **New note** / `Ctrl+N`) opens it as a sticky and closes the panel without raising the main window; right-click row offers Pin/Unpin, Open in main window, and Delete (with Undo).

## 5. System Features & Crash Logs
- [ ] While another app (e.g. Edge / Notepad) has focus, press **Ctrl+Alt+N** to open a new quick sticky near the cursor, and **Ctrl+Alt+S** to hide/show all stickies.
- [ ] Customize global hotkeys in Settings; verify invalid/conflicting hotkeys show a clear error and "Hide Dock icon" is **not** shown on Windows.
- [ ] Toggle **Hide from screen sharing** on: main window, stickies, and tray panel are invisible in screen capture (Windows Snipping Tool / Teams / OBS / Zoom) and survive relaunch.
- [ ] Toggle **Launch at login** on/off in Settings; verify `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` updates cleanly.
- [ ] Launching a second copy of Glass Notes focuses the existing window instead of opening a duplicate instance.
- [ ] Click **Open logs folder** in Settings → About: opens `%APPDATA%\app.glassnotes.desktop\logs` in File Explorer.

## 6. Files, Backdrops & Close (×)
- [ ] All main-window backdrops (None, Studio, Grid, Minimal, Reference Image) render cleanly under the glass tint and never inside stickies.
- [ ] Drag and drop `.md`, `.txt`, `.json`, and image files from File Explorer onto the main window; test Export note (`.md`/`.txt`), Export all notes, Export workspace (`.json`), and Merge/Replace workspace import.
- [ ] Verify **Ctrl** shortcuts appear in tooltips, menus, panel footer (`Ctrl+N`), and the welcome note (no `Cmd` or `Option` anywhere on Windows).
- [ ] **First-click Close (`×`):** Clicking `×` closes the main window (in both normal and Float on Top modes) and closes stickies (both Always on top ON and OFF) on the **first click**, including when another Windows app is currently active. Reopening the main window from the tray or a sticky works cleanly afterwards.
