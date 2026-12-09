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

## Downloading & First Launch

Download installers from [GitHub Releases](https://github.com/logsar-dev/glasspad/releases/latest):

### macOS (universal: Apple Silicon & Intel)

1. Download `Glass-Notes-<version>-universal.dmg`, open it, and drag **Glass Notes** to **Applications**.
2. Releases from `1.1.0` onward are Developer ID signed and notarized, so Gatekeeper opens them directly. (If you ever install an ad-hoc build, open **System Settings → Privacy & Security** and click **Open Anyway** once.)

### Windows (Windows 11 & Windows 10 22H2, x64)

1. Download `Glass-Notes-<version>-x64-setup.exe` and run it. It installs per-user (no administrator prompt required) and automatically downloads the WebView2 runtime if it is missing.
2. Because the Windows installer is not yet Authenticode-signed, Windows SmartScreen will show **"Windows protected your PC"** on first run. Click **More info** and then **Run anyway**. Signing through SignPath Foundation is prepared; see the [code signing policy](CODE_SIGNING_POLICY.md).

Built-in updates on both macOS and Windows verify signatures using Glass Notes' own Tauri updater signing key.

## Releasing

Releases ship macOS and Windows together from the same GitHub Release on `logsar-dev/glasspad`, with a single merged `latest.json` covering both `darwin-*` and `windows-x86_64`.

1. Run the macOS release script on the release Mac:

   ```bash
   ./scripts/release-macos.sh 1.2.0
   ```

   This runs local checks, bumps versions, builds the universal macOS `.dmg` and updater archive, signs and notarizes with automatic wait retries, pushes the tag, and publishes the GitHub Release with the macOS assets and initial `latest.json`.
   - If Apple notarization waiting is interrupted, resume without rebuilding using the printed submission ID:
     ```bash
     ./scripts/release-macos.sh 1.2.0 --resume <submission-id>
     ```
   - Pre-release tags (such as `1.2.0-rc.1`) are automatically marked as pre-releases on GitHub.

2. Publishing the GitHub Release automatically triggers [`.github/workflows/release-windows.yml`](.github/workflows/release-windows.yml) on `windows-latest`, which:
   - Checks out the release tag and verifies `src-tauri/tauri.conf.json` matches the tag version,
   - Builds the signed updater NSIS installer (`Glass-Notes-<version>-x64-setup.exe` + `.sig`),
   - Downloads the release's `latest.json`, merges `"windows-x86_64"` while preserving all `darwin-*` entries, and uploads the Windows assets and merged `latest.json` back to the release.
   - To re-run or dry-run Windows packaging against an existing tag (for example a pre-release `v1.2.0-rc.1`), trigger **Actions → Release Windows → Run workflow** with that tag.

### Release prerequisites

- **Release Mac:** Both Apple Rust targets (`rustup target add aarch64-apple-darwin x86_64-apple-darwin`), updater private key at `~/.tauri/glasspad.key` (password prompted interactively, never stored), authenticated `gh auth status`, Developer ID Application certificate in the login keychain, and `xcrun notarytool` keychain profile `glasspad-notary`.
- **GitHub Actions secrets (`logsar-dev/glasspad`):** `TAURI_SIGNING_PRIVATE_KEY` (contents of `~/.tauri/glasspad.key`) and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (the key password, or empty if none).

### Windows code signing (SignPath Foundation)

Glass Notes has applied for free open-source code signing from SignPath Foundation; see [CODE_SIGNING_POLICY.md](CODE_SIGNING_POLICY.md). Signing is built into [`.github/workflows/release-windows.yml`](.github/workflows/release-windows.yml) but stays **off** until the repository variable `SIGNPATH_ENABLED` is `true`. While it is off, the Windows release flow is exactly the unsigned flow described above.

With signing on, the workflow builds the NSIS installer, uploads it as a GitHub Actions artifact, submits it to SignPath with `signpath/github-action-submit-signing-request`, waits (up to 4 hours) for the owner to approve the request in SignPath, downloads the signed installer, checks its Authenticode signature, and then regenerates the updater `.sig` from the signed file with `pnpm tauri signer sign` before merging `latest.json` and uploading. (Authenticode signing changes the installer's bytes, so the `.sig` made at build time would no longer verify.)

To turn signing on once SignPath approves the project:

1. In SignPath, create (or open) the project for `logsar-dev/glasspad`. Link it to this GitHub repository as a trusted build system, and use [`.signpath/artifact-configuration.xml`](.signpath/artifact-configuration.xml) as its artifact configuration. Create a signing policy that requires **manual approval** by the owner.
2. In SignPath, create an API token for a CI user that may submit signing requests for that project.
3. In GitHub (**Settings → Secrets and variables → Actions**) on `logsar-dev/glasspad`, add:
   - Secret `SIGNPATH_API_TOKEN`: the SignPath API token.
   - Variable `SIGNPATH_ORGANIZATION_ID`: the SignPath organization ID.
   - Variable `SIGNPATH_PROJECT_SLUG`: the SignPath project slug.
   - Variable `SIGNPATH_SIGNING_POLICY_SLUG`: the signing policy slug (for example `release-signing`).
   - Variable `SIGNPATH_ENABLED`: `true`.
4. Make sure multi-factor authentication is on for both the GitHub and SignPath accounts.
5. Dry-run on a pre-release tag: **Actions → Release Windows → Run workflow** with a new pre-release tag (for example `v1.2.1-rc.1`). Approve the signing request in SignPath, then confirm the release's `Glass-Notes-<version>-x64-setup.exe` shows a valid digital signature (**Properties → Digital Signatures**) and that the in-app updater installs it.

To turn signing off again, set `SIGNPATH_ENABLED` to `false` (or delete it).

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

## License

Glass Notes is released under the [MIT License](LICENSE). Copyright (c) 2026 Balogun Al-amin.

Windows release signing follows the [code signing policy](CODE_SIGNING_POLICY.md). Free code signing provided by SignPath.io, certificate by SignPath Foundation.
