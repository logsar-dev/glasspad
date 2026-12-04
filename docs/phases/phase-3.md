# Phase 3 — Glass and settings

Goal: the full glass look with live settings. Read `AGENTS.md` first. Phase 2 must be done.

## Steps

1. Themes in `src/theme/`: Dark Glass and Light Glass as CSS variable sets
   (surface tint, text, secondary text, borders, accent, selection, shadows).
2. Settings (stored in `workspace.settings`, applied live to every window):
   - Theme: Dark Glass / Light Glass / Follow system.
   - Surface Opacity: 30%-98% slider, step 1 (tint layer alpha). Default 30%.
     `--surface-tint` must read its alpha from this setting; today it is
     hard-coded at 0.56, which hides the background.
   - Glass Strength: Clear / Light / Medium / Heavy (calls `apply_glass`).
     "Clear" is the UI label for `GlassStrength::Off`: no native blur, tint only,
     so the background stays readable. Clear is the default (owner tested:
     native blur alone hides too much of what is behind the window).
   - Text Size: 12-24 px slider, default 15.
   - Layout: Centered / Floating Pane.
3. Settings panel: opens from a gear in the title bar and Cmd/Ctrl+, ;
   a glass popover with the controls above and a "Reset to defaults" button.
4. Centered layout: editor column max width 760 px, centered.
5. Floating Pane layout: the sidebar+editor sit in a pane that can be dragged by
   its header and resized from its edges and corners inside the window; position
   and size saved as `paneRect` (as fractions of the window so it survives resizes).
6. Custom title bar finished: macOS buttons left (close, minimise, zoom),
   Windows buttons right (minimise, maximise, close); double-click toggles maximise.
7. Readability: optional "Text shadow" setting, on by default below 50% opacity.
8. Windows Acrylic drag workaround: on window move start, switch to tint only;
   restore Acrylic 150 ms after the move ends.
9. Fonts: system UI font (`-apple-system` / `Segoe UI Variable`, fallback `Segoe UI`).
10. Phase 0 review follow-ups:
    - Avoid double tint on Windows (use a near-transparent Acrylic tint so CSS
      Surface Opacity controls opacity and Light Glass does not clash with a
      hard-coded dark Acrylic tint, or pass the theme tint into `apply_glass`).
    - Round main window `.shell` corners (about 10 px) with `overflow: hidden`.
    - Check `"shadow": true` on Windows 10 for any thin light border; set to
      `false` if it looks wrong.

## Tests

- Vitest: settings defaults, clamping (opacity 0.30-0.98, text 12-24),
  paneRect fraction math.
- cargo test: GlassStrength round trip and Off handling.

## Done when

- [ ] Every setting changes all open windows instantly and survives relaunch.
- [ ] Text stays readable at 30% and 98% on a light and a dark wallpaper, on both OSes.
- [ ] Dragging an Acrylic window on Windows is smooth.
- [ ] All tests and CI pass.
- [ ] `AGENTS.md` phase status updated.
