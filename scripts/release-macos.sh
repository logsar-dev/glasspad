#!/usr/bin/env bash
set -euo pipefail
set +x

REPO_SLUG="logsar-dev/glasspad"
UPDATER_KEY_PATH="${HOME}/.tauri/glasspad.key"
NOTARY_PROFILE="glasspad-notary"

if [[ $# -ne 1 ]]; then
  echo "Usage: $0 <version>  (example: $0 1.0.0)" >&2
  exit 1
fi

VERSION="$1"
if [[ ! "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+([.-][0-9A-Za-z.]+)?$ ]]; then
  echo "Error: invalid version '$VERSION' (expected semantic version such as 1.0.0)" >&2
  exit 1
fi

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "Error: scripts/release-macos.sh must be run on macOS." >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "$REPO_ROOT"

# Always scrub sensitive env vars and temporary staging dir on exit.
STAGE_DIR=""
cleanup() {
  unset TAURI_SIGNING_PRIVATE_KEY TAURI_SIGNING_PRIVATE_KEY_PASSWORD APPLE_SIGNING_IDENTITY
  if [[ -n "$STAGE_DIR" && -d "$STAGE_DIR" ]]; then
    rm -rf "$STAGE_DIR"
  fi
}
trap cleanup EXIT

for cmd in git pnpm cargo rustup gh python3 codesign security xcrun spctl; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "Error: required command '$cmd' is not installed." >&2
    exit 1
  fi
done

if [[ -n "$(git status --porcelain)" ]]; then
  echo "Error: working tree is not clean. Commit or stash changes before releasing." >&2
  exit 1
fi

if git rev-parse -q --verify "refs/tags/v${VERSION}" >/dev/null; then
  echo "Error: git tag 'v${VERSION}' already exists." >&2
  exit 1
fi

if ! gh auth status >/dev/null 2>&1; then
  echo "Error: GitHub CLI (gh) is not authenticated. Run 'gh auth login' first." >&2
  exit 1
fi

if gh release view "v${VERSION}" --repo "$REPO_SLUG" >/dev/null 2>&1; then
  echo "Error: GitHub Release 'v${VERSION}' already exists on ${REPO_SLUG}." >&2
  exit 1
fi

if [[ ! -f "$UPDATER_KEY_PATH" ]]; then
  echo "Error: updater private key not found at ${UPDATER_KEY_PATH}." >&2
  echo "Generate one with: pnpm tauri signer generate -w ~/.tauri/glasspad.key" >&2
  exit 1
fi

INSTALLED_TARGETS="$(rustup target list --installed)"
for target in aarch64-apple-darwin x86_64-apple-darwin; do
  if ! grep -qx "$target" <<<"$INSTALLED_TARGETS"; then
    echo "Error: Rust target '$target' is not installed." >&2
    echo "Install with: rustup target add aarch64-apple-darwin x86_64-apple-darwin" >&2
    exit 1
  fi
done

echo "==> Running local checks..."
pnpm lint
pnpm test
(
  cd src-tauri
  cargo fmt --check
  rustfmt --check src/platform/windows.rs
  cargo clippy --all-targets -- -D warnings
  cargo test
  cargo test --release lists_and_searches_one_thousand_notes_under_50ms
)

# Detect Developer ID Application signing identity in the login keychain.
DEV_ID_LINE="$(security find-identity -v -p codesigning 2>/dev/null | grep "Developer ID Application:" | head -n 1 || true)"
SIGNING_MODE="adhoc"
DEV_ID_IDENTITY=""
if [[ -n "$DEV_ID_LINE" ]]; then
  DEV_ID_IDENTITY="$(sed -E 's/.*"([^"]+)".*/\1/' <<<"$DEV_ID_LINE")"
  if [[ -n "$DEV_ID_IDENTITY" ]]; then
    SIGNING_MODE="signed"
  fi
fi

if [[ "$SIGNING_MODE" == "signed" ]]; then
  echo "==> Signing mode: SIGNED (${DEV_ID_IDENTITY})"
  export APPLE_SIGNING_IDENTITY="$DEV_ID_IDENTITY"
else
  echo ""
  echo "WARNING: No 'Developer ID Application' certificate found in the keychain."
  echo "         Proceeding in AD-HOC signing mode (notarization will be skipped)."
  echo "         First launch on macOS will require:"
  echo "         System Settings -> Privacy & Security -> Open Anyway."
  echo ""
  export APPLE_SIGNING_IDENTITY="-"
fi

# Prompt silently for the Tauri updater signing key password (never printed or stored).
KEY_PASSWORD=""
read -r -s -p "Password for ${UPDATER_KEY_PATH} (press Enter if none): " KEY_PASSWORD
echo ""
export TAURI_SIGNING_PRIVATE_KEY
TAURI_SIGNING_PRIVATE_KEY="$(cat "$UPDATER_KEY_PATH")"
export TAURI_SIGNING_PRIVATE_KEY_PASSWORD="$KEY_PASSWORD"
unset KEY_PASSWORD

echo "==> Setting version to ${VERSION}..."
python3 - "$VERSION" <<'PY'
import json
import pathlib
import re
import sys

version = sys.argv[1]

pkg_path = pathlib.Path("package.json")
pkg = json.loads(pkg_path.read_text(encoding="utf-8"))
pkg["version"] = version
pkg_path.write_text(json.dumps(pkg, indent=2) + "\n", encoding="utf-8")

conf_path = pathlib.Path("src-tauri/tauri.conf.json")
conf = json.loads(conf_path.read_text(encoding="utf-8"))
conf["version"] = version
conf_path.write_text(json.dumps(conf, indent=2) + "\n", encoding="utf-8")

cargo_path = pathlib.Path("src-tauri/Cargo.toml")
cargo_text = cargo_path.read_text(encoding="utf-8")
updated_cargo, count = re.subn(
    r'(?m)^version\s*=\s*"[^"]+"',
    f'version = "{version}"',
    cargo_text,
    count=1,
)
if count != 1:
    raise SystemExit("Failed to update version in src-tauri/Cargo.toml")
cargo_path.write_text(updated_cargo, encoding="utf-8")
PY

# Keep Cargo.lock in sync with the bumped workspace package version.
(cd src-tauri && cargo check --offline >/dev/null 2>&1 || cargo check >/dev/null)

echo "==> Building universal macOS bundle (${VERSION})..."
if [[ "$SIGNING_MODE" == "adhoc" ]]; then
  CI=true pnpm tauri build --target universal-apple-darwin --config '{"bundle":{"macOS":{"signingIdentity":"-"}}}'
else
  CI=true pnpm tauri build --target universal-apple-darwin
fi

BUNDLE_DIR="${REPO_ROOT}/src-tauri/target/universal-apple-darwin/release/bundle"
APP_PATH="$(find "${BUNDLE_DIR}/macos" -maxdepth 1 -name '*.app' -print -quit)"
DMG_PATH="$(find "${BUNDLE_DIR}/dmg" -maxdepth 1 -name '*.dmg' -print -quit)"
TARBALL_PATH="$(find "${BUNDLE_DIR}/macos" -maxdepth 1 -name '*.app.tar.gz' -print -quit)"
SIG_PATH="$(find "${BUNDLE_DIR}/macos" -maxdepth 1 -name '*.app.tar.gz.sig' -print -quit)"

for artifact in "$APP_PATH" "$DMG_PATH" "$TARBALL_PATH" "$SIG_PATH"; do
  if [[ -z "$artifact" || ! -e "$artifact" ]]; then
    echo "Error: expected build artifact missing in ${BUNDLE_DIR}." >&2
    exit 1
  fi
done

echo "==> Verifying .app code signature..."
codesign --verify --deep --strict "$APP_PATH"

if [[ "$SIGNING_MODE" == "signed" ]]; then
  echo "==> Submitting .dmg for Apple notarization (profile: ${NOTARY_PROFILE})..."
  xcrun notarytool submit "$DMG_PATH" --keychain-profile "$NOTARY_PROFILE" --wait
  echo "==> Stapling notarization ticket..."
  xcrun stapler staple "$DMG_PATH"
  echo "==> Verifying Gatekeeper assessment..."
  spctl -a -vvv -t install "$DMG_PATH"
else
  echo "==> Skipping notarization and spctl check (ad-hoc mode)."
fi

# Stage space-free release artifact filenames so GitHub Releases download URLs
# match latest.json byte-for-byte.
STAGE_DIR="$(mktemp -d)"
RELEASE_DMG_NAME="Glass-Notes-${VERSION}-universal.dmg"
RELEASE_TARBALL_NAME="Glass-Notes-${VERSION}-universal.app.tar.gz"
RELEASE_SIG_NAME="${RELEASE_TARBALL_NAME}.sig"

cp "$DMG_PATH" "${STAGE_DIR}/${RELEASE_DMG_NAME}"
cp "$TARBALL_PATH" "${STAGE_DIR}/${RELEASE_TARBALL_NAME}"
cp "$SIG_PATH" "${STAGE_DIR}/${RELEASE_SIG_NAME}"

TARBALL_URL="https://github.com/${REPO_SLUG}/releases/download/v${VERSION}/${RELEASE_TARBALL_NAME}"
PUB_DATE="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"
RELEASE_NOTES_TEXT="${RELEASE_NOTES:-Glass Notes v${VERSION}}"

python3 - "$VERSION" "$RELEASE_NOTES_TEXT" "$PUB_DATE" "$TARBALL_URL" "${STAGE_DIR}/${RELEASE_SIG_NAME}" "${STAGE_DIR}/latest.json" <<'PY'
import json
import pathlib
import sys

version, notes, pub_date, url, sig_path, out_path = sys.argv[1:7]
signature = pathlib.Path(sig_path).read_text(encoding="utf-8").strip()

entry = {
    "signature": signature,
    "url": url,
}

# Include darwin-universal alongside darwin-aarch64 and darwin-x86_64 so Tauri's
# updater resolves the universal package on both Apple Silicon and Intel Macs.
manifest = {
    "version": version,
    "notes": notes,
    "pub_date": pub_date,
    "platforms": {
        "darwin-universal": entry,
        "darwin-aarch64": entry,
        "darwin-x86_64": entry,
    },
}

pathlib.Path(out_path).write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
PY

echo "==> Committing version bump and tagging v${VERSION}..."
git add package.json src-tauri/Cargo.toml src-tauri/Cargo.lock src-tauri/tauri.conf.json
git commit -m "release: v${VERSION}"
git tag -a "v${VERSION}" -m "Glass Notes v${VERSION}"
git push origin HEAD
git push origin "v${VERSION}"

RELEASE_BODY="Glass Notes v${VERSION} for macOS (universal: Apple Silicon & Intel)."
if [[ "$SIGNING_MODE" == "adhoc" ]]; then
  RELEASE_BODY="${RELEASE_BODY}

**First launch (ad-hoc signed build):** If macOS blocks opening the app on first launch, open **System Settings → Privacy & Security**, scroll down, and click **Open Anyway**."
fi

echo "==> Publishing GitHub Release v${VERSION} on ${REPO_SLUG}..."
gh release create "v${VERSION}" \
  --repo "$REPO_SLUG" \
  --title "Glass Notes v${VERSION}" \
  --notes "$RELEASE_BODY" \
  "${STAGE_DIR}/${RELEASE_DMG_NAME}" \
  "${STAGE_DIR}/${RELEASE_TARBALL_NAME}" \
  "${STAGE_DIR}/${RELEASE_SIG_NAME}" \
  "${STAGE_DIR}/latest.json"

echo ""
echo "==> Released Glass Notes v${VERSION} (${SIGNING_MODE} mode)."
echo "    https://github.com/${REPO_SLUG}/releases/tag/v${VERSION}"
