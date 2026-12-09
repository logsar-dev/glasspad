# Releasing Glass Notes

macOS and Windows ship together from one GitHub Release. Owner-only steps; see [DEVELOPMENT.md](DEVELOPMENT.md) for building from source.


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

2. Publishing the GitHub Release automatically triggers [`.github/workflows/release-windows.yml`](../.github/workflows/release-windows.yml) on `windows-latest`, which:
   - Checks out the release tag and verifies `src-tauri/tauri.conf.json` matches the tag version,
   - Builds the signed updater NSIS installer (`Glass-Notes-<version>-x64-setup.exe` + `.sig`),
   - Downloads the release's `latest.json`, merges `"windows-x86_64"` while preserving all `darwin-*` entries, and uploads the Windows assets and merged `latest.json` back to the release.
   - To re-run or dry-run Windows packaging against an existing tag (for example a pre-release `v1.2.0-rc.1`), trigger **Actions → Release Windows → Run workflow** with that tag.

### Release prerequisites

- **Release Mac:** Both Apple Rust targets (`rustup target add aarch64-apple-darwin x86_64-apple-darwin`), updater private key at `~/.tauri/glasspad.key` (password prompted interactively, never stored), authenticated `gh auth status`, Developer ID Application certificate in the login keychain, and `xcrun notarytool` keychain profile `glasspad-notary`.
- **GitHub Actions secrets (`logsar-dev/glasspad`):** `TAURI_SIGNING_PRIVATE_KEY` (contents of `~/.tauri/glasspad.key`) and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` (the key password, or empty if none).

### Windows code signing (SignPath Foundation)

Glass Notes applied for free open-source code signing from SignPath Foundation, but the application was not approved (December 2026), so Windows releases stay unsigned for now. The integration below is kept, switched off, in case of a later reapplication; see [CODE_SIGNING_POLICY.md](../CODE_SIGNING_POLICY.md). Signing is built into [`.github/workflows/release-windows.yml`](../.github/workflows/release-windows.yml) but stays **off** until the repository variable `SIGNPATH_ENABLED` is `true`. While it is off, the Windows release flow is exactly the unsigned flow described above.

With signing on, the workflow builds the NSIS installer, uploads it as a GitHub Actions artifact, submits it to SignPath with `signpath/github-action-submit-signing-request`, waits (up to 4 hours) for the owner to approve the request in SignPath, downloads the signed installer, checks its Authenticode signature, and then regenerates the updater `.sig` from the signed file with `pnpm tauri signer sign` before merging `latest.json` and uploading. (Authenticode signing changes the installer's bytes, so the `.sig` made at build time would no longer verify.)

To turn signing on once SignPath approves the project:

1. In SignPath, create (or open) the project for `logsar-dev/glasspad`. Link it to this GitHub repository as a trusted build system, and use [`.signpath/artifact-configuration.xml`](../.signpath/artifact-configuration.xml) as its artifact configuration. Create a signing policy that requires **manual approval** by the owner.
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
