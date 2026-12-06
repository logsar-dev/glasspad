# Phase 8 — Hardening and macOS 1.0 release (local release, no paid CI)

Goal: a signed, notarized macOS app that updates itself. Read `AGENTS.md` first.
Phases 4-7 must be done.

Owner decision (2026-12-06): no card on GitHub, and the code repo
`logsar-dev/glasspad` is now **public**, so GitHub Actions CI is free again and
stays on for every push. Releases are built, signed and notarized **on the
owner's Mac** (signing secrets never go to GitHub) and published as GitHub
Releases on `logsar-dev/glasspad` itself, where the updater can download them.
Windows release work stays in `windows-pass.md`.

## Signing mode (owner decision, 2026-12-06)

The owner's Apple account cannot create a Developer ID certificate yet (Xcode
reports "Account Holder only" on an individual plan; owner to contact Apple Developer Support).
So the release script supports two modes and picks one automatically:

- **Signed mode** — a "Developer ID Application" identity exists in the keychain:
  sign, notarize, staple, verify (steps below).
- **Ad-hoc mode** — no Developer ID identity: build with ad-hoc signing
  (`signingIdentity: "-"`), skip notarization, print a clear warning. The app
  runs on Apple Silicon and Intel; first launch needs
  System Settings -> Privacy & Security -> Open Anyway. The Tauri updater still
  works (it uses its own key). README gets a short "First launch" section with
  those steps.

Ship 1.0.0 in ad-hoc mode now. When Developer ID works, ship the next version in
signed mode with no other changes.

## Owner prerequisites (owner does these; agents never see the secrets)

Items 1 and 2 are only needed for signed mode.

1. Developer ID Application certificate in the login keychain
   (Xcode -> Settings -> Accounts -> Manage Certificates -> + -> Developer ID Application).
2. Notarization credentials stored in the keychain under the profile name
   `glasspad-notary` with `xcrun notarytool store-credentials`.
3. Updater key pair generated with `pnpm tauri signer generate -w ~/.tauri/glasspad.key`;
   the owner keeps the private key and its password; the public key goes in config.

## Steps

0. Phases 4-7 review follow-ups (`docs/reviews/phases-4-7-review.md`):
   broadcast note changes after import so open stickies refresh; keep only the
   newest 3 pre-import backups.
1. CI: keep `ci.yml` on push and pull_request; re-run CI on `main` so Phase 7
   is verified green. Bump actions/checkout, actions/setup-node,
   actions/upload-artifact and pnpm/action-setup to their current major versions
   (Node 20 deprecation warning).
2. Polish: app icon set, About window (version, link to the releases page),
   first-run welcome note reviewed, all `TEMP` code removed.
3. Updater: public key in `tauri.conf.json`; endpoint
   `https://github.com/logsar-dev/glasspad/releases/latest/download/latest.json`;
   `createUpdaterArtifacts: true`; check on launch and every 6 hours; ask before
   installing.
4. `scripts/release-macos.sh <version>` that the **owner** runs on the Mac:
   - checks the working tree is clean and all local checks pass;
   - sets the version in `package.json`, `Cargo.toml`, `tauri.conf.json`;
   - builds `--target universal-apple-darwin` with
     `APPLE_SIGNING_IDENTITY` read from `security find-identity -v -p codesigning`
     (the "Developer ID Application" line) and `TAURI_SIGNING_PRIVATE_KEY`
     read from `~/.tauri/glasspad.key` (password prompted, never stored);
   - notarizes the `.dmg` with
     `xcrun notarytool submit <dmg> --keychain-profile glasspad-notary --wait`,
     then `xcrun stapler staple <dmg>`;
   - verifies with `spctl -a -vvv -t install <dmg>` and
     `codesign --verify --deep --strict` on the `.app`;
   - writes `latest.json` (version, notes, pub_date, darwin-universal url and
     signature of the `.app.tar.gz`);
   - creates a GitHub Release `v<version>` on `logsar-dev/glasspad`
     with `gh release create`, uploading the `.dmg`, `.app.tar.gz`, its `.sig`
     and `latest.json`; tags the code repo with the same version.
   The script must never print secrets and must stop on the first error.
5. Run `docs/reviews/mac-checklist.md` items for this phase; append release
   checks to it.
6. Owner runs `scripts/release-macos.sh 1.0.0`, then `1.0.1` to prove the update.

## Done when

- [ ] Ad-hoc mode: a fresh download opens after one "Open Anyway"; signed mode:
      opens with no Gatekeeper warning.
- [ ] 1.0.0 updates itself to 1.0.1 and keeps all notes, stickies and settings.
- [ ] No secret, key or password is in the repo, the script output or the logs.
- [ ] `AGENTS.md` phase status updated; `docs/reports/phase-8.md` written.
