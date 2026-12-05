# Phase 8 — Hardening and macOS 1.0 release

Mac-first: this phase ships macOS only. Windows signing, installer QA and the
Windows release move to `windows-pass.md`; keep the Windows CI build green.

Goal: signed installers that update themselves. Read `AGENTS.md` first. Phase 7 must be done.

Prerequisites (owner): Apple Developer Program membership; Azure Trusted Signing
account with identity validated; GitHub secrets added (see step 3).

## Steps

1. Polish: app icon set for both OSes, About window (version, links),
   first-run welcome note reviewed, all `TEMP` code removed.
2. Updater: generate the Tauri updater key pair; public key in config, private
   key only in GitHub secrets. Check on launch and every 6 hours; prompt before
   installing.
3. `.github/workflows/release.yml` on tags `v*`:
   - macOS: universal build, sign with Developer ID, notarize, staple, `.dmg`.
     Secrets: APPLE_CERTIFICATE, APPLE_CERTIFICATE_PASSWORD, APPLE_ID,
     APPLE_PASSWORD (app-specific), APPLE_TEAM_ID.
   - Windows: NSIS `.exe` per-user installer, signed with Azure Trusted Signing.
     Secrets: AZURE_TENANT_ID, AZURE_CLIENT_ID, AZURE_CLIENT_SECRET, signing
     account and certificate profile names.
   - Publish a GitHub Release with installers and the updater `latest.json`.
4. Run the full manual QA checklist from the build plan on the owner's Mac and a
   real Windows PC.
5. Tag `v1.0.0`, then ship `v1.0.1` to prove auto-update.

## Done when

- [ ] Fresh installs open with no security warnings on macOS and Windows.
- [ ] v1.0.0 updates itself to v1.0.1 on both OSes.
- [ ] Existing data survives the update.
- [ ] `AGENTS.md` phase status updated.
