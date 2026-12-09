# Developing Glass Notes

How to build, run and test Glass Notes from source. For releasing, see [RELEASING.md](RELEASING.md).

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

## Folder Layout

```text
src-tauri/src/
  main.rs            app start, plugins, tray
  commands.rs        functions the interface calls
  crash_log.rs       panic hook, crash reports, runtime error log
  events.rs          change events sent to every window
  io.rs              import and export
  store/             SQLite, migrations, search, backups
  windows/           main window, float mode, sticky windows, tray panel
  platform/
    mod.rs           shared interface (the only entry point to OS code)
    macos.rs         panels, native glass
    windows.rs       Acrylic, blur fallback, DWM corners, top-most
src/
  app/               main window: sidebar, tabs, editor
  sticky/            sticky window
  menubar/           tray / menu bar notes panel
  components/        title bar, glass panel, toasts, settings
  editor/            CodeMirror setup, task checkboxes
  state/             Zustand stores, event listeners
  theme/             tokens.css, tints, dark and light
  backdrops/         Studio, Grid, Minimal assets
tests/               Vitest specs
scripts/             release-macos.sh, merge-latest-json.py
.github/workflows/   ci.yml (every push/PR), release-windows.yml (releases)
docs/phases/         one brief per phase
```
