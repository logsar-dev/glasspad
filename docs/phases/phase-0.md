# Phase 0 — Setup and CI

Goal: prove the stack, the native glass and the CI builds on macOS and Windows.
Read `AGENTS.md` first; its locked decisions and rules apply here.

Do ONLY this phase. No notes, database schema, editor, stickies, tray or hotkeys.

## Steps

1. Scaffold Tauri 2 + React + TypeScript (Vite) with pnpm in the repository root.
   Set productName "Glass Notes" and identifier `app.glassnotes.desktop`.
2. Create the folder layout from `AGENTS.md`. Empty modules with a one-line
   comment saying what will go there are fine.
3. Platform layer:
   - `platform/mod.rs`: `enum GlassStrength { Off, Light, Medium, Heavy }` and
     `apply_glass(window, strength) -> Result<(), String>`.
   - `macos.rs`: window-vibrancy native glass (Light = Popover,
     Medium = HudWindow, Heavy = UnderWindowBackground); Off clears it.
   - `windows.rs`: Acrylic with a tint whose alpha rises with strength;
     Windows 10 falls back to plain blur; Off clears the effect.
   - Each OS file compiles only on its OS (`#[cfg(target_os = ...)]`).
4. Main window in `tauri.conf.json`: label `main`, transparent, decorations off,
   900x640, minimum 420x320. Enable `macOSPrivateApi` (needed for transparency
   on macOS). Apply `GlassStrength::Medium` at startup.
5. Interface:
   - `src/theme/tokens.css` with surface tint, text and border variables for a
     dark glass theme.
   - A custom title bar with `data-tauri-drag-region` and app-drawn window
     buttons (close and minimise; left on macOS, right on Windows; detect the
     OS with the os plugin).
   - Body text "Glass Notes — Phase 0" on a semi-transparent tint layer.
   - A temporary dropdown that calls a `set_glass_strength` command to change
     glass strength live. Mark it `// TEMP: Phase 0 test control`.
6. Register the plugins: global-shortcut, autostart, dialog, fs,
   single-instance, updater (disabled in config for now), os.
   Add crates: window-vibrancy, rusqlite (feature `bundled`), and tauri-nspanel
   (v2 branch) under `[target.'cfg(target_os = "macos")'.dependencies]`.
7. Tooling: ESLint + Prettier (TypeScript), rustfmt + clippy (Rust).
   Scripts: `pnpm lint`, `pnpm test`, `pnpm tauri dev`, `pnpm tauri build`.
8. Tests: one Vitest test (for example a theme-token helper) and one cargo
   test (for example parsing `GlassStrength` from a string).
9. CI: `.github/workflows/ci.yml` on push and pull request, matrix
   macos-latest and windows-latest:
   install pnpm, Node and Rust (cache both) -> `pnpm lint` -> `pnpm test` ->
   `cargo fmt --check` -> `cargo clippy -- -D warnings` -> unsigned build
   (macOS target `universal-apple-darwin`) -> upload installers as workflow
   artifacts. No signing, no release workflow.
10. `README.md`: prerequisites (Xcode command-line tools, rustup, Node + pnpm;
    on Windows also WebView2 and the Visual Studio C++ Build Tools), how to run,
    how to build, folder layout.
11. `.gitignore` for node_modules, dist and src-tauri/target.

## Done when

- [ ] `pnpm tauri dev` on macOS opens a frameless window with the real desktop
      blurred behind it, and the dropdown changes glass strength live.
- [ ] The window drags by its title bar; its close and minimise buttons work.
- [ ] CI is green on macOS and Windows and produces downloadable installers.
- [ ] The Windows installer opens the same window with Acrylic on Windows 11.
- [ ] `pnpm lint`, `pnpm test`, `cargo fmt --check` and
      `cargo clippy -- -D warnings` all pass.
- [ ] `AGENTS.md` phase status updated to "Done" for Phase 0.

## Report back

List what was built, the exact versions used (Tauri, React, window-vibrancy,
tauri-nspanel commit), anything you could not verify, and any decision you
had to make that this brief did not cover.
