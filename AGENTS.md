# AGENTS.md — Glass Notes

Instructions for any AI coding agent working in this repository. Read this whole
file before every task. If a task conflicts with this file, stop and ask.

## What we are building

Glass Notes is a frosted-glass notepad for macOS and Windows. Notes float above
other apps as sticky-note windows. One Tauri codebase builds both apps.

The full build plan (decisions, scope, architecture, phases, QA, release) lives in
the "Glass Notes Build Plan (macOS and Windows)" doc. The parts an agent needs are
copied below.

## Current phase

**Windows pass (release 1.2.0, both platforms).** Brief:
`docs/phases/windows-pass.md`. macOS 1.1.0 is released, signed and notarized.
Build Part A and Part B, push, CI green, prepare the rc dry run, write the
report, then stop. The owner tests on Windows 11 and runs the release.

## Mac-first (owner decision, 2026-12-05)

Finish and ship the macOS app first; Windows comes in a later pass.

- Build and test every feature on macOS. Only macOS behaviour must be verified by hand.
- Keep the Windows code compiling and keep CI green on `windows-latest`. Write
  Windows code paths when a phase needs them, but do not block on testing them.
- Windows-only work is collected in `docs/phases/windows-pass.md` (glass check on
  Windows 11, Acrylic drag workaround tuning, Windows code signing, Windows
  installer QA). Add any Windows item you defer to that file.
- Phase 8 ships macOS 1.0 (signed and notarized `.dmg`, updater). Windows 1.0 ships
  after the Windows pass.

Briefs for every phase are in `docs/phases/phase-0.md` to `phase-8.md`. Work only
on the current phase; later briefs are for context. Do not start the next phase
until the owner says so. When a phase is finished, update the status table at the bottom of this file.

## Locked decisions (do not change without the owner's approval)

| Area | Decision |
| --- | --- |
| App name / identifier | Glass Notes / `app.glassnotes.desktop` |
| Platforms | macOS 13+ universal (Apple Silicon + Intel); Windows 10 22H2 and 11, x64 |
| Framework | Tauri 2 |
| Backend | Rust (stable) — owns storage, windows and platform code |
| Interface | React 19 + TypeScript (strict) + Vite |
| Package manager | pnpm |
| Editor | CodeMirror 6, Markdown mode; notes are stored as plain Markdown |
| Interface state | Zustand, one store per window, mirroring the Rust store |
| Source of truth | Rust store; windows send commands and receive change events |
| Database | SQLite via rusqlite (bundled), WAL mode, FTS5 for search |
| Styling | CSS variables in `src/theme/tokens.css` + CSS Modules. No Tailwind, no UI kit |
| Glass | `window-vibrancy`: macOS native glass; Windows Acrylic (Mica optional) |
| Floating windows | macOS `tauri-nspanel` (v2 branch, macOS-only dependency); Windows always-on-top |
| Window frame | No system frame; custom title bar per OS |
| Plugins | global-shortcut, autostart, dialog, fs, single-instance, updater, os |
| Global hotkeys | Ctrl+Option+N / Ctrl+Alt+N new quick note; Ctrl+Option+S / Ctrl+Alt+S show or hide stickies |
| Tests | Vitest (interface), cargo test (Rust), manual checklist per OS |
| CI | GitHub Actions on every push (public repo, free), macos-latest and windows-latest |
| Signing (Phase 8 only) | macOS: Developer ID `al-amin balogun (9W3ZKXXD4J)` + notarization from 1.1.0 (1.0.0 was ad-hoc); Windows: SignPath Foundation free open-source signing (owner decision 2026-12-09, replaces Azure Trusted Signing; off until repo variable `SIGNPATH_ENABLED` is `true`, see `CODE_SIGNING_POLICY.md`) |
| Updates (Phase 8 only) | Tauri updater reading GitHub Releases on `logsar-dev/glasspad` (public) |

Use the latest stable versions at setup time and keep them locked in
`Cargo.lock` and `pnpm-lock.yaml`. Do not upgrade major versions without asking.

## Project layout

```text
src-tauri/src/
  main.rs            app start, plugins, tray
  commands.rs        functions the interface calls
  events.rs          change events sent to every window
  io.rs              import and export
  store/             SQLite, migrations, search, backups
  windows/           main window, float mode, sticky windows
  platform/
    mod.rs           shared interface (the ONLY entry point to OS code)
    macos.rs         panels, native glass
    windows.rs       Acrylic, Mica, top-most
src/
  app/               main window: sidebar, tabs, editor
  sticky/            sticky window
  components/        title bar, glass panel, toasts, settings
  editor/            CodeMirror setup, task checkboxes
  state/             Zustand stores, event listeners
  theme/             tokens.css, tints, dark and light
  backdrops/         Studio, Grid, Minimal assets
tests/               Vitest specs
.github/workflows/   ci.yml (every push), release.yml (Phase 8)
docs/phases/         one brief per phase
```

## Architecture rules

1. **OS-specific code lives only in `src-tauri/src/platform/`.** Everything else
   calls the shared functions in `platform/mod.rs`. Use `#[cfg(target_os = ...)]`
   so each file compiles only on its OS. No `if macOS` checks scattered elsewhere.
2. **Rust is the source of truth.** The interface never writes to disk or holds
   data that is not also in the Rust store. Changes flow: window -> command ->
   store -> event -> every window.
3. **Every window is a thin view.** The main window and each sticky load the same
   React bundle and pick their view from the window label.
4. **Glass strength** is one of `Off | Light | Medium | Heavy`. The UI labels
   `Off` as **Clear** and it is the default, because see-through matters more
   than blur for this app.
   macOS: Light = Popover, Medium = HudWindow, Heavy = UnderWindowBackground.
   Windows: Acrylic with tint alpha rising with strength; Windows 10 falls back to
   plain blur; Off removes the effect. Surface opacity is a separate CSS tint layer.
5. **Never lose user data.** Autosave 300 ms after the last keystroke and on blur,
   close and quit. Deletes are soft (`deleted_at`) with undo. Schema changes go
   through numbered migrations.
6. Keep the window draggable via `data-tauri-drag-region` on the custom title bar.
   Window buttons: left on macOS, right on Windows.

## Code standards

- TypeScript `strict: true`; no `any` without a comment explaining why.
- Rust: `cargo fmt`, `cargo clippy -- -D warnings` must pass. No `unwrap()` in
  app code outside tests; return errors to the interface as readable messages.
- Small, focused modules. Name files after what they do.
- Add or update tests for any logic you write (Vitest or cargo test).
- Comments explain why, not what.

## Workflow

1. Read this file and the current phase brief.
2. Make a short plan before writing code.
3. Commit in small steps with clear messages, e.g. `phase-0: add platform glass layer`.
4. Before saying a task is done, run:
   - `pnpm lint`
   - `pnpm test`
   - `cargo fmt --check` and `cargo clippy -- -D warnings` (in `src-tauri/`)
   - `pnpm tauri build` (or confirm CI is green on both OSes)
5. Report what you did, what you could not verify (for example Windows glass
   without a Windows machine), and any decision you had to make.

## Do not

- Do not change a locked decision; explain the blocker instead.
- Do not add features from a later phase.
- Do not add dependencies beyond the list above without asking.
- Do not commit secrets, certificates, `.env` files or signing keys.
- Do not disable lint rules, tests or CI checks to make them pass.
- Do not delete or rewrite user data formats without a migration.

## Phase status

| Phase | Name | Status |
| --- | --- | --- |
| 0 | Setup and CI | Done — CI green; Windows 11 check moved to windows-pass.md |
| 1 | Store and sync | Done |
| 2 | Core editor | Done (including 2.1 follow-ups) |
| 3 | Glass and settings | Done — reviewed, see docs/reviews/phase-3-review.md |
| 4 | Float on Top | Done — CI green, see docs/reports/phase-4.md |
| 5 | Sticky windows | Done — CI green, see docs/reports/phase-5.md |
| 6 | System features | Done — CI green, see docs/reports/phase-6.md |
| 7 | Backdrops and files | Done — CI green (verified in Phase 8 run 47678674455), see docs/reports/phase-7.md |
| 8 | Hardening and 1.0 release | Done — macOS 1.0.0 and 1.1.0 (signed & notarized) released |
| W | Windows pass (1.2.0) | Part A & B built — CI green (run 48116758854), ready for owner `v1.2.0-rc.1` dry run & Windows 11 QA; see `docs/reports/windows-pass.md` and `docs/reviews/windows-checklist.md`. Windows 11 QA fixes (IPC deadlock, stickies) in `docs/reports/windows-fixes.md`; needs an rc.2 installer check |
