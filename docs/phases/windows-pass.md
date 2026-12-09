# Windows pass — ship Glass Notes for Windows (release 1.2.0, both platforms)

Goal: the Windows app matches macOS 1.1.0 and ships from the same GitHub
Release, with auto-update. Read `AGENTS.md` first.

## Owner decisions (2026-12-08)

- **Version:** Windows ships as **1.2.0**, released together with macOS 1.2.0
  (same code; macOS gets any shared fixes).
- **No paid code signing yet** (no card). The Windows installer is unsigned:
  SmartScreen shows "Windows protected your PC" once; users click
  **More info -> Run anyway**. README documents this. Free signing through SignPath
  Foundation is prepared behind the `SIGNPATH_ENABLED` switch (owner decision
  2026-12-09; see `CODE_SIGNING_POLICY.md` and `docs/reports/signpath-prep.md`).
- **Built by GitHub Actions** (the owner has no Windows build machine; the repo
  is public, so Windows runners are free). The owner tests on Windows 11
  (a PC or a VM such as UTM / Parallels) using CI artifacts.
- **Installer:** NSIS `.exe`, per-user install (no admin), WebView2 installed by
  the installer's bootstrapper when missing. x64 only (ARM64 later).
- **Updates:** same Tauri updater key as macOS; one `latest.json` per release
  holding both `darwin-*` and `windows-x86_64` entries.

## Owner prerequisites

1. GitHub Actions secrets on `logsar-dev/glasspad` (owner runs these; values never
   appear in chat, logs or the repo):
   `TAURI_SIGNING_PRIVATE_KEY` (contents of `~/.tauri/glasspad.key`) and
   `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.
2. A Windows 11 machine or VM to test on.

## Part A — Windows quality (code)

Review and fix the Windows code paths for everything macOS has. Use CI to
compile; write unit tests where logic is involved; list anything that needs a
person's eyes in `docs/reviews/windows-checklist.md` (new, like
`mac-checklist.md`).

1. Glass: Acrylic on Windows 11, blur fallback on Windows 10, "Clear" (off) is
   see-through; Acrylic tint near-transparent so CSS Surface Opacity drives the
   look; theme switch works; drag workaround (plain tint while moving).
2. Window frame: buttons on the right (min / max / close), double-click title
   maximises, rounded corners on Windows 11 (`DwmSetWindowAttribute`
   corner preference if needed), check `"shadow"` on Windows 10.
3. Float on Top and stickies: `set_always_on_top`; stickies Always on top,
   roll-up, tint, opacity, click-through (`set_ignore_cursor_events`) and the
   Ctrl+Alt+S unlock; restore across monitors with mixed DPI scaling.
4. Tray and menu bar panel: left-click opens the notes panel **above** a bottom
   taskbar (or beside a side/top taskbar), clamped to the work area;
   right-click shows the native menu; blur / Esc / second click closes.
5. System: global hotkeys Ctrl+Alt+N / Ctrl+Alt+S, hide from screen sharing
   (`WDA_EXCLUDEFROMCAPTURE`, Windows 10 2004+), launch at login (autostart
   registry entry), single instance, crash logs in `%APPDATA%\app.glassnotes.desktop\logs`,
   "Open logs folder" opens Explorer.
6. Files: drag-and-drop import, import/export dialogs, `.md`/`.txt`/`.json`.
7. Text: Segoe UI Variable (Windows 11) / Segoe UI (Windows 10); Ctrl
   shortcuts shown as "Ctrl" in tooltips, menus and the welcome note.
8. Close (x) on the first click for main window, stickies and the panel.

## Part B — Windows release pipeline

1. `src-tauri/tauri.conf.json`: `bundle.windows.nsis.installMode: "currentUser"`,
   WebView2 `downloadBootstrapper`, Windows icon set present.
2. `.github/workflows/release-windows.yml`, triggered on `release: published`
   (and `workflow_dispatch` with a tag input for re-runs):
   - checkout the release tag; build `pnpm tauri build --bundles nsis` with
     `TAURI_SIGNING_PRIVATE_KEY` / `_PASSWORD` from secrets;
   - rename to `Glass-Notes-<version>-x64-setup.exe` (+ `.sig`);
   - download the release's `latest.json`, add
     `"windows-x86_64": { "signature": <sig>, "url": <release asset url> }`
     keeping all existing `darwin-*` entries, re-upload with
     `gh release upload --clobber`; upload the `.exe` and `.sig`;
   - fail loudly if the version in `tauri.conf.json` differs from the tag.
   Never echo secrets; no `set -x`.
3. `scripts/release-macos.sh` stays the entry point for a release: the owner runs
   it on the Mac, it publishes the GitHub Release, and the workflow above then
   adds Windows automatically. Document the flow in README ("Releasing").
4. Also do the backlog item from `AGENTS.md`: notarization wait retries and a
   `--resume <submission-id>` mode in `release-macos.sh`.
5. README: Windows download + "More info -> Run anyway" first-run note.

## Done when

- [ ] All local checks pass; CI green on both jobs.
- [ ] A `workflow_dispatch` dry run against a test tag (e.g. `v1.2.0-rc.1`,
      marked pre-release) attaches a Windows installer and a merged
      `latest.json`; the owner deletes that pre-release afterwards.
- [ ] `docs/reviews/windows-checklist.md` written; owner has run it on
      Windows 11 with the rc build; fixes made for anything that failed.
- [ ] `docs/reports/windows-pass.md` written. Stop; the owner releases 1.2.0.
