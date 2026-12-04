# Phase 0 review

Reviewer: Claude. Scope: every source, config and CI file in the repo was read.
Nothing was compiled or run during the review (no Windows machine, no CI runs exist).

**Verdict: not done yet.** The code is well structured, but three issues must be
fixed and CI must run green before Phase 0 can be marked Done. Set the Phase 0
status in `AGENTS.md` to "In review" until then.

## Must fix before Phase 1

### 1. CI has never run, and Windows is untested
The repository has no git remote, so nothing was pushed and `ci.yml` never ran.
The "CI green on macOS and Windows" and "Windows installer opens with Acrylic"
checks in the brief are unverified.

- Create a private GitHub repository, add it as `origin`, push `main`.
- Get both CI jobs green. Fix whatever fails; do not weaken checks.
- Download the Windows installer artifact and run it on Windows 11 (VM is fine).

### 2. macOS glass turns grey when the window loses focus
`platform/macos.rs` calls `apply_vibrancy(window, material, None, None)`. With
no state, the blur follows the window's active state and goes flat grey when
another app is focused. A floating notepad is unfocused most of the time.

Fix in `apply_material`:

```rust
use window_vibrancy::NSVisualEffectState;
apply_vibrancy(window, material, Some(NSVisualEffectState::Active), None)
```

Check: open the app, click another app, the blur must stay.

### 3. The app quits if glass cannot be applied
`main.rs` setup uses `platform::apply_glass(...)?`. Any glass error (older
Windows build, driver issue) stops the app from opening. Glass is cosmetic;
notes must still open.

Fix: log the error with `eprintln!` and continue; the CSS tint layer still
shows. Keep returning the error from `set_glass_strength` so the UI can show it.

## Fix in Phase 3 (add to that phase's work)

4. **Double tint on Windows.** Acrylic tint alpha (70/130/195) stacks on the CSS
   `--surface-tint` (0.56), so Heavy is close to opaque, and the hard-coded dark
   Acrylic tint will clash with the Light Glass theme. Use a near-transparent
   Acrylic tint and let the CSS tint control Surface Opacity, or pass the theme
   colour into `apply_glass`.
5. **Corners.** The main window has square corners and a 1 px CSS border. Add a
   radius (about 10 px) to `.shell` with `overflow: hidden` so it reads as a
   glass panel.
6. **Windows shadow.** `"shadow": true` on a transparent, frameless window can
   draw a thin light border on Windows 10. Check it during the Windows test; set
   it to false if it looks wrong.

## What is good

- Clean OS split: all native code is in `platform/`, `#[cfg]` used correctly.
- Glass strength mapping matches the plan on both systems, including the
  Windows 10 blur fallback.
- Useful Rust tests (parsing, Windows 11 detection, tint ordering) and a Vitest test.
- Versions locked: Tauri 2.13.0, window-vibrancy 0.8.1, rusqlite 0.43.0,
  tauri-nspanel 2.0.1 (v2 branch, commit 18ffb9a).
- CI covers lint, tests, fmt, clippy with `-D warnings`, universal macOS and
  Windows builds, and installer uploads.
- TEMP markers on the test control; small, clear commits; README complete.

## Done when

- [ ] Issues 1-3 fixed and committed.
- [ ] CI green on both jobs (link the run in the commit message or report).
- [ ] Windows installer tested on Windows 11.
- [ ] Phase 0 status set back to "Done" in `AGENTS.md`.

## Re-review (fixes)

- Issue 2: verified. `apply_material` now passes `Some(NSVisualEffectState::Active)`.
  Owner still to confirm by eye: run the app, click another app, blur stays.
- Issue 3: verified. Startup logs the glass error and continues.
- Phase 3 items 4-6: recorded in `phase-3.md`. Good.
- Issue 1: repo pushed to `01logstar/glass-notes`, but every Actions run ends in
  `startup_failure` with no jobs, on this and another private repo of the same
  account. This is an account billing/Actions block, not the workflow. Owner action.

Decision: Phase 1 may start (it is platform-neutral Rust and SQLite). CI must be
green, and the Windows installer tested, before Phase 3 starts.

## CI result

- Repo moved to `logsar-dev/glasspad`. Run 47355655188 passed on both jobs:
  macOS universal (16m41s) and Windows x64 (25m43s), installers uploaded.
- Windows lint failed first on CRLF line endings; fixed with `.gitattributes`
  (`* text=auto eol=lf`).
- Follow-up (any phase): GitHub warns that actions/checkout@v4,
  actions/setup-node@v4, actions/upload-artifact@v4 and pnpm/action-setup@v4 run
  on deprecated Node.js 20. Bump them to their current major versions.

Still open, owner checks by eye (required before Phase 3, not before Phase 1):
- [x] macOS: blur stays when another app is focused (owner confirmed).
- Owner finding: native blur plus the 0.56 tint is too opaque; with glass Off the
  background is readable. Phase 3 makes Clear (Off) the default at 30% tint.
- [ ] Windows 11: installer from the run's artifacts opens with Acrylic glass.
