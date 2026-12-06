# Glass Notes

Glass Notes is a frosted-glass notepad for macOS and Windows. Notes float above other apps as sticky-note windows, built from a single Tauri 2 + React + TypeScript codebase.

## Prerequisites

### Common (macOS and Windows)

- **Rust** via [rustup](https://rustup.rs/) (stable toolchain with `rustfmt` and `clippy`)
- **Node.js** 22+ and **pnpm** (`corepack enable` or `npm install -g pnpm`)

### macOS

- **Xcode Command Line Tools**: `xcode-select --install`
- For universal builds (`universal-apple-darwin`), install both Rust targets:
  ```bash
  rustup target add aarch64-apple-darwin x86_64-apple-darwin
  ```

### Windows

- **Microsoft Edge WebView2 Runtime** (pre-installed on Windows 11 and modern Windows 10)
- **Visual Studio C++ Build Tools** (Desktop development with C++ workload, including MSVC and Windows SDK)

## Getting Started

Install frontend dependencies:

```bash
pnpm install
```

Run the desktop app in development mode:

```bash
pnpm tauri dev
```

## Checks and Tests

```bash
pnpm lint                                    # TypeScript check, ESLint, and Prettier
pnpm test                                    # Vitest unit tests
(cd src-tauri && cargo fmt --check)          # Rust formatting check
(cd src-tauri && cargo clippy -- -D warnings) # Rust lints
(cd src-tauri && cargo test)                 # Rust unit tests
```

## Building

Build an unsigned desktop bundle for the current platform:

```bash
pnpm tauri build
```

Build a universal binary on macOS (Apple Silicon + Intel):

```bash
pnpm tauri build --target universal-apple-darwin
```

Installers are emitted under `src-tauri/target/release/bundle/` (or `src-tauri/target/universal-apple-darwin/release/bundle/` for macOS universal builds).

## First launch (macOS)

Until Developer ID signing and notarization are enabled, macOS releases are built with ad-hoc signing (universal Apple Silicon + Intel). On first launch:

1. Open the downloaded `.dmg` and drag **Glass Notes** to **Applications**.
2. Open **Glass Notes**. If macOS says the app cannot be opened because it is from an unidentified developer, click **Done** (or **Cancel**).
3. Open **System Settings → Privacy & Security**, scroll to the **Security** section, and click **Open Anyway** next to Glass Notes.

Built-in updates still verify signatures using Glass Notes' own updater signing key.

## Releasing (macOS)

Releases are built locally on macOS and published to GitHub Releases on `logsar-dev/glasspad`:

```bash
./scripts/release-macos.sh 1.0.0
```

Prerequisites on the release Mac:

- Both Apple Rust targets installed (`rustup target add aarch64-apple-darwin x86_64-apple-darwin`)
- Updater private key at `~/.tauri/glasspad.key` (password prompted interactively, never stored)
- Authenticated GitHub CLI (`gh auth status`)
- Optional for signed & notarized mode: a **Developer ID Application** certificate in the login keychain and an `xcrun notarytool` keychain profile named `glasspad-notary`. If no Developer ID certificate is present, the script automatically builds in ad-hoc mode and skips notarization.

## Folder Layout

```text
src-tauri/src/
  main.rs            app start, plugins, tray
  commands.rs        functions the interface calls
  events.rs          change events sent to every window
  io.rs              import and export
  store/             SQLite, migrations, search, backups
  windows/           main window, float mode, sticky windows
  platform/
    mod.rs           shared interface (the only entry point to OS code)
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
.github/workflows/   ci.yml (every push and pull request)
docs/phases/         one brief per phase
```
