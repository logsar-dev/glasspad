# Windows pass (after macOS 1.0)

Goal: bring the Windows build to the same quality as macOS and ship Windows 1.0.
Read `AGENTS.md` first. Starts only when the owner says so, after macOS 1.0 ships.

## Items deferred from earlier phases

- [ ] Phase 0: install the CI Windows build on Windows 11; Acrylic glass shows and
      "Clear" is see-through; window drags, minimises and closes.
- [ ] Phase 0 review item 6: check the window shadow on Windows 10; set
      `"shadow": false` if it draws a light border.
- [ ] Phase 3: Acrylic tint follows the theme and Surface Opacity; Acrylic drag
      workaround feels smooth.
- [ ] Phase 4: on-top panel stays above maximised apps.
- [ ] Phase 5: 10 stickies drag and resize smoothly; restore across monitors.
- [ ] Phase 6: tray icon, hotkeys, click-through, hide from screen sharing,
      launch at login, all on Windows.
- [ ] Phase 7: drag-and-drop import on Windows.
- [ ] Phase 8 (Windows half): Azure Trusted Signing, signed NSIS installer,
      updater on Windows, full manual QA checklist on a real Windows PC.
- [ ] Feature 1.1.0 (Menu bar notes panel): left-click tray icon opens panel
      above bottom taskbar; right-click keeps native tray menu; blur/Esc/second
      click dismisses; clicking a note opens a sticky without raising main window.

Agents: add any Windows item you defer during a phase to this list.
