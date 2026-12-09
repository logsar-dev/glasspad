# SignPath Foundation prep — report

Date: 2026-12-09. Goal: get Glass Notes ready to apply for free Windows code
signing through the SignPath Foundation open-source programme, without turning
signing on yet. The owner chose the MIT licence.

## What changed

| Area | Change |
| --- | --- |
| Licence | `LICENSE` (MIT, copyright 2026 Balogun Al-amin). `"license": "MIT"` in `package.json`, `license = "MIT"` in `src-tauri/Cargo.toml`. "License" section at the end of `README.md`. |
| Policy | `CODE_SIGNING_POLICY.md`, linked from README (Windows download note, Releasing, License). Covers scope, the GitHub-hosted build from tagged commits, roles, manual approval, MFA, privacy, and the attribution line "Free code signing provided by SignPath.io, certificate by SignPath Foundation". |
| Release workflow | `.github/workflows/release-windows.yml`: six new steps, each with `if: vars.SIGNPATH_ENABLED == 'true'`, between "Build" and "Stage … and upload". Also adds `actions: read` to the workflow permissions. |
| SignPath config | `.signpath/artifact-configuration.xml`: a reference artifact configuration (zip artifact → Authenticode-sign `Glass-Notes-*-x64-setup.exe`), to paste into the SignPath project. |
| Docs | README "Releasing → Windows code signing (SignPath Foundation)": how to turn signing on and off. AGENTS.md locked-decision row "Signing" and `docs/phases/windows-pass.md` now say SignPath (owner decision 2026-12-09) instead of Azure Trusted Signing. |

### Release workflow, with the switch on

1. Build NSIS + updater `.sig` (unchanged step).
2. **Verify SignPath configuration**: fails early if `SIGNPATH_API_TOKEN` or any of
   `SIGNPATH_ORGANIZATION_ID`, `SIGNPATH_PROJECT_SLUG`, `SIGNPATH_SIGNING_POLICY_SLUG`
   is missing.
3. **Stage** the unsigned installer as `Glass-Notes-<version>-x64-setup.exe`.
4. **Upload** it with `actions/upload-artifact@v7` (7-day retention).
5. **Submit** with `signpath/github-action-submit-signing-request@v2`, wait for
   completion (timeout 4 h, because every request is approved by hand), and download
   into `signpath/signed`.
6. **Verify** the Authenticode signature (`Get-AuthenticodeSignature` must be `Valid`;
   the signer is logged), then copy the signed installer over the built one.
7. **Regenerate the updater signature**: delete the build-time `.sig` and run
   `pnpm tauri signer sign --app-version <version>` on the signed installer, using the
   existing `TAURI_SIGNING_PRIVATE_KEY` / `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`
   secrets. The job fails if the new `.sig` is empty.
8. Stage, merge `latest.json`, upload (unchanged step). It now picks up the signed
   installer and the new `.sig` from the bundle folder.

With the switch off (the variable is unset or not `true`), steps 2–7 are skipped and
the job runs exactly as before. The existing build and upload steps are
byte-for-byte unchanged.

## Licence check (bundled dependencies)

**Rust:** `cargo tree -e normal --target <t> -f "{p}|{l}"` for
`x86_64-pc-windows-msvc`, `aarch64-apple-darwin` and `x86_64-apple-darwin`. That
gives 329 unique packages, all under OSI-approved licences: MIT, Apache-2.0,
BSD-3-Clause, ISC, Zlib, Unlicense, 0BSD, CC0-1.0/MIT-0 (dual with MIT/Apache),
Unicode-3.0 and MPL-2.0. Notes:

- Two packages had no licence field. One was `glass-notes` itself, now MIT. The
  other was `tauri-nspanel` (git dependency, macOS only); its repository ships
  `LICENSE_MIT` and `LICENSE_APACHE-2.0`.
- MPL-2.0 (`cssparser`, `cssparser-macros`, `selectors`, `dtoa-short`,
  `option-ext`) is open source with file-level copyleft. It is fine in an MIT app as
  long as those crates are used unmodified, which they are.

**JavaScript:** `pnpm licenses list --prod` returns 28 packages (CodeMirror, Lezer,
React, Zustand, `@tauri-apps/*`, …), all MIT or MIT/Apache-2.0. Dev-only tools are
not bundled.

**Not open source:** no crate or npm package. One bundled binary piece needs
attention:

- **Microsoft WebView2 loader.** The `webview2-com-sys` crate (MIT) ships Microsoft's
  prebuilt `WebView2LoaderStatic.lib` from the WebView2 SDK, and it is statically
  linked into `glass-notes.exe`. The crate does not include the licence for that
  binary, and I could not confirm its exact licence offline. It is Microsoft's
  redistributable SDK component that every Tauri and WebView2 app on Windows links;
  the WebView2 Runtime itself is an OS component and is not bundled. Worth
  mentioning in the SignPath application as a platform component.

Related items that are not in the dependency trees:

- The NSIS installer stub and Tauri's NSIS plugins come from the build tooling (NSIS
  is zlib/libpng licensed; `nsis_tauri_utils` is MIT/Apache-2.0).
- With `webviewInstallMode: downloadBootstrapper`, the installer downloads
  Microsoft's WebView2 bootstrapper only when the runtime is missing. It is not
  bundled.

## Verified

- `pnpm lint`, `pnpm test` (53), `cargo fmt --check`, `cargo clippy -- -D warnings`
  and `cargo test` (56) all pass, after rebasing onto the owner's `v1.2.0` release
  commits.
- I ran the re-sign command locally on a dummy installer with a throwaway key
  (deleted afterwards): `pnpm tauri signer sign --app-version 1.2.0 "<path with
  spaces>/Glass Notes_1.2.0_x64-setup.exe"` with an empty password. It writes
  `<installer>.sig` next to the file, with the trusted comment
  `file:Glass Notes_1.2.0_x64-setup.exe version:1.2.0`. That is the same file name
  and version binding that `tauri build` produces.
- I checked the SignPath action inputs (`api-token`, `organization-id`,
  `project-slug`, `signing-policy-slug`, `github-artifact-id`,
  `wait-for-completion`, `wait-for-completion-timeout-in-seconds`,
  `output-artifact-directory`) against its `action.yml` on `main` (latest release
  `v2`). `actions/upload-artifact` is at `v7`; its `artifact-id` output feeds
  `github-artifact-id`.
- CI: see the end of this report.

## Not verified

- **The signing path has never run.** Running it needs a SignPath project and
  token, and I created no SignPath account (as instructed). The first real test is
  the dry run in README step 5.
- There was no YAML parser or `actionlint` on this PC, so I checked the workflow
  by reading it and relied on GitHub accepting the file on push. The release
  workflow only runs on a published release or a manual run, so CI on push does not
  execute it.
- The artifact configuration XML follows SignPath's documented
  `artifact-configuration/v1` format but has not been loaded into SignPath yet.

## Decisions and follow-ups for the owner

1. **Locked decision changed on your instruction.** Windows signing is now SignPath
   Foundation instead of Azure Trusted Signing (AGENTS.md row updated).
2. **Only the installer is signed** (as specified). The app inside it
   (`glass-notes.exe`) and the uninstaller stay unsigned, because SignPath cannot
   sign files inside the compressed NSIS installer. SmartScreen judges the
   downloaded installer, so this solves the "Windows protected your PC" prompt. If
   SignPath or Defender later asks for the inner exe to be signed too, the route is
   Tauri's `bundle.windows.signCommand` calling SignPath during the build. That
   would be a second signing request per release.
3. **Approval timeout is 4 hours.** If a request is not approved in time, the job
   fails before uploading anything. Approve it, then re-run with **Actions →
   Release Windows → Run workflow** and the same tag.
4. **`actions: read` permission** was added for the whole workflow, so SignPath can
   read the run and download the artifact. It has no effect when signing is off.
5. **Roles:** the policy names you as author, reviewer and approver and links your
   GitHub profile `Balogunalamin`. Change the link if you want the `logsar-dev`
   organisation instead.

## To turn signing on

Follow README → Releasing → "Windows code signing (SignPath Foundation)": set up the
SignPath project with manual approval, then add the secret `SIGNPATH_API_TOKEN` and
the variables `SIGNPATH_ORGANIZATION_ID`, `SIGNPATH_PROJECT_SLUG`,
`SIGNPATH_SIGNING_POLICY_SLUG` and `SIGNPATH_ENABLED=true`. Then dry-run on a new
pre-release tag.

## Commits

- `signpath-prep: license Glass Notes under MIT`
- `signpath-prep: add code signing policy, README licence and SignPath release notes`
- `signpath-prep: optional SignPath signing in Windows release, re-sign updater .sig`
- `signpath-prep: use a future tag in the signing dry-run example`
- this report

## CI

Run [48244749328](https://github.com/logsar-dev/glasspad/actions/runs/48244749328) on `8f11733`: **green** on Windows (x64) and macOS (universal). GitHub accepted the edited `release-windows.yml` (workflow state `active`, no invalid-workflow run).
