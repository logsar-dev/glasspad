<p align="center">
  <img src="docs/images/banner.svg" alt="Glass Notes — a frosted-glass notepad that floats above your work" width="100%">
</p>

<p align="center">
  <a href="https://github.com/logsar-dev/glasspad/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/logsar-dev/glasspad?label=release"></a>
  <a href="https://github.com/logsar-dev/glasspad/releases"><img alt="Downloads" src="https://img.shields.io/github/downloads/logsar-dev/glasspad/total"></a>
  <img alt="Platforms" src="https://img.shields.io/badge/platforms-macOS%20%7C%20Windows-blue">
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/github/license/logsar-dev/glasspad"></a>
  <a href="https://github.com/logsar-dev/glasspad/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/logsar-dev/glasspad/actions/workflows/ci.yml/badge.svg"></a>
</p>

**Glass Notes** is a lightweight notepad for macOS and Windows with a see-through, frosted-glass look. Pop any note out as a floating sticky, keep it above the app you're working in, and pick notes straight from the menu bar or system tray. Everything is stored as plain Markdown on your own computer — no account, no cloud, no tracking.

## Download

| Platform                              | Download                                                                                                                         | Notes                                                                                                                                              |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| **macOS** 13+ (Apple Silicon & Intel) | [**Download for Mac (.dmg)**](https://github.com/logsar-dev/glasspad/releases/latest/download/Glass-Notes-macOS.dmg)             | Signed and notarized by Apple. Open the `.dmg` and drag Glass Notes to Applications.                                                               |
| **Windows** 10 22H2 / 11 (x64)        | [**Download for Windows (.exe)**](https://github.com/logsar-dev/glasspad/releases/latest/download/Glass-Notes-Windows-setup.exe) | Installs for your user, no admin needed. Not yet code-signed: if SmartScreen says _"Windows protected your PC"_, click **More info → Run anyway**. |

All versions and release notes: [GitHub Releases](https://github.com/logsar-dev/glasspad/releases). The app updates itself when a new version is out.

## Screenshots

<p align="center">
  <img src="docs/images/main-window.png" alt="Main window with the notes sidebar, tabs and Markdown editor" width="720">
</p>
<p align="center">
  <img src="docs/images/stickies.png" alt="Tinted sticky notes floating over other apps" width="354">
  <img src="docs/images/sticky-options.png" alt="Sticky note menu with tint, opacity, always-on-top, click-through and roll-up" width="210">
</p>

## Features

- **Frosted glass you can see through** — Clear, Light, Medium and Heavy glass, dark and light themes, adjustable opacity and text size.
- **Float on Top** — shrink the main window into a compact panel that stays above other apps, even over full-screen apps on macOS.
- **Sticky notes** — pop any note out as its own window with five tints, its own opacity, roll-up to a slim title bar, always-on-top and click-through. _Stickies Only_ hides the main window.
- **Menu bar / tray panel** — one click on the icon shows your pinned and recent notes with search; pick one and it opens as a sticky.
- **Markdown editor** — headings, lists, code and clickable `- [ ]` checkboxes; tabs, pinning, search across all notes, and a Tasks filter.
- **Never lose a word** — autosave as you type, a save on quit, daily backups, and undo for deleted notes.
- **Built for focus** — global shortcuts, hide from screen sharing, launch at login, and reference backdrops (grid, studio scenes or your own image) to write over.
- **Your files, your data** — import and export `.md`, `.txt` and full `.json` backups; drag and drop files onto the window.

### Keyboard shortcuts

| Action                   | macOS | Windows      |
| ------------------------ | ----- | ------------ |
| New note                 | ⌘N    | Ctrl+N       |
| Quick note from anywhere | ⌃⌥N   | Ctrl+Alt+N   |
| Show / hide all stickies | ⌃⌥S   | Ctrl+Alt+S   |
| Float on Top             | ⌘⇧F   | Ctrl+Shift+F |
| Pop out as sticky        | ⌘⇧S   | Ctrl+Shift+S |
| Search                   | ⌘F    | Ctrl+F       |
| Settings                 | ⌘,    | Ctrl+,       |

## Privacy

Glass Notes has no accounts, analytics or telemetry. Notes, settings and backups stay in the app's data folder on your computer. The only network request is the update check against this repository's GitHub Releases.

## Built with

[Tauri 2](https://tauri.app) and Rust · React 19 and TypeScript · CodeMirror 6 · SQLite with full-text search · native macOS glass and Windows Acrylic.

The project was planned, built and reviewed phase by phase with AI coding agents; the briefs, reports and reviews are kept in [`docs/`](docs/README.md).

## Contributing and building from source

Bug reports and ideas are welcome in [Issues](https://github.com/logsar-dev/glasspad/issues). To build and run it yourself, see [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md). Release steps are in [docs/RELEASING.md](docs/RELEASING.md).

## License and signing

Glass Notes is released under the [MIT License](LICENSE). Copyright (c) 2026 Balogun Al-amin.

macOS releases are signed with an Apple Developer ID and notarized. Windows releases are not code-signed yet; see the [code signing policy](CODE_SIGNING_POLICY.md) for how Windows builds are produced.
