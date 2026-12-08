#!/usr/bin/env python3
"""Merge a platform entry (e.g. windows-x86_64) into Tauri's latest.json.

Preserves all existing platform entries (such as darwin-universal,
darwin-aarch64, darwin-x86_64) and fails loudly if an existing latest.json has
invalid JSON or a mismatched version.
"""

from __future__ import annotations

import argparse
import datetime
import json
import pathlib
import sys
import tempfile
import unittest


def merge_latest_manifest(
    existing: dict | None,
    *,
    version: str,
    platform_key: str,
    url: str,
    signature: str,
    notes: str | None = None,
    pub_date: str | None = None,
) -> dict:
    clean_sig = signature.strip()
    if not clean_sig:
        raise ValueError("Updater signature is empty.")
    clean_url = url.strip()
    if not clean_url.startswith("https://"):
        raise ValueError(f"Updater download URL must start with https:// (got: {clean_url!r})")

    if existing is None:
        manifest: dict = {
            "version": version,
            "notes": notes if notes is not None else f"Glass Notes v{version}",
            "pub_date": pub_date
            if pub_date is not None
            else datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "platforms": {},
        }
    else:
        if not isinstance(existing, dict):
            raise ValueError("Existing latest.json root must be a JSON object.")
        existing_version = existing.get("version")
        if existing_version is not None and str(existing_version) != version:
            raise ValueError(
                f"Version mismatch in existing latest.json: expected {version!r}, found {existing_version!r}"
            )
        manifest = dict(existing)
        manifest["version"] = version
        if "notes" not in manifest:
            manifest["notes"] = notes if notes is not None else f"Glass Notes v{version}"
        if "pub_date" not in manifest:
            manifest["pub_date"] = (
                pub_date
                if pub_date is not None
                else datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            )
        raw_platforms = manifest.get("platforms")
        if raw_platforms is None:
            manifest["platforms"] = {}
        elif isinstance(raw_platforms, dict):
            manifest["platforms"] = dict(raw_platforms)
        else:
            raise ValueError("Existing latest.json 'platforms' must be a JSON object.")

    manifest["platforms"][platform_key] = {
        "signature": clean_sig,
        "url": clean_url,
    }
    return manifest


def run_cli(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="Merge a platform into Tauri latest.json")
    parser.add_argument("--self-test", action="store_true", help="Run built-in unit tests")
    parser.add_argument("--input", type=pathlib.Path, help="Existing latest.json path (optional)")
    parser.add_argument("--output", type=pathlib.Path, help="Output latest.json path")
    parser.add_argument("--version", help="Release version (without leading v)")
    parser.add_argument("--platform", default="windows-x86_64", help="Target platform key")
    parser.add_argument("--url", help="Asset download URL")
    parser.add_argument("--signature-file", type=pathlib.Path, help="Path to .sig file")
    parser.add_argument("--notes", default=None, help="Fallback release notes when creating new manifest")
    parser.add_argument("--pub-date", default=None, help="Fallback ISO-8601 UTC pub_date")
    args = parser.parse_args(argv)

    if args.self_test:
        suite = unittest.defaultTestLoader.loadTestsFromTestCase(MergeLatestJsonTests)
        result = unittest.TextTestRunner(verbosity=2).run(suite)
        return 0 if result.wasSuccessful() else 1

    for req in ("output", "version", "url", "signature_file"):
        if getattr(args, req) is None:
            parser.error(f"--{req.replace('_', '-')} is required")

    if not args.signature_file.is_file():
        raise SystemExit(f"Error: signature file not found: {args.signature_file}")
    signature = args.signature_file.read_text(encoding="utf-8")

    existing = None
    if args.input is not None and args.input.exists():
        existing = json.loads(args.input.read_text(encoding="utf-8"))

    merged = merge_latest_manifest(
        existing,
        version=args.version,
        platform_key=args.platform,
        url=args.url,
        signature=signature,
        notes=args.notes,
        pub_date=args.pub_date,
    )
    args.output.write_text(json.dumps(merged, indent=2) + "\n", encoding="utf-8")
    return 0


class MergeLatestJsonTests(unittest.TestCase):
    def test_preserves_existing_darwin_entries_and_adds_windows(self) -> None:
        mac_entry = {
            "signature": "mac-sig-123",
            "url": "https://github.com/logsar-dev/glasspad/releases/download/v1.2.0/Glass-Notes-1.2.0-universal.app.tar.gz",
        }
        existing = {
            "version": "1.2.0",
            "notes": "Glass Notes v1.2.0",
            "pub_date": "2026-12-08T18:00:00Z",
            "platforms": {
                "darwin-universal": mac_entry,
                "darwin-aarch64": mac_entry,
                "darwin-x86_64": mac_entry,
            },
        }
        merged = merge_latest_manifest(
            existing,
            version="1.2.0",
            platform_key="windows-x86_64",
            url="https://github.com/logsar-dev/glasspad/releases/download/v1.2.0/Glass-Notes-1.2.0-x64-setup.exe",
            signature="win-sig-456\n",
        )
        self.assertEqual(merged["version"], "1.2.0")
        self.assertEqual(merged["pub_date"], "2026-12-08T18:00:00Z")
        self.assertEqual(merged["platforms"]["darwin-universal"], mac_entry)
        self.assertEqual(merged["platforms"]["darwin-aarch64"], mac_entry)
        self.assertEqual(merged["platforms"]["darwin-x86_64"], mac_entry)
        self.assertEqual(
            merged["platforms"]["windows-x86_64"],
            {
                "signature": "win-sig-456",
                "url": "https://github.com/logsar-dev/glasspad/releases/download/v1.2.0/Glass-Notes-1.2.0-x64-setup.exe",
            },
        )

    def test_creates_manifest_when_none_exists_for_windows_only_dry_run(self) -> None:
        merged = merge_latest_manifest(
            None,
            version="1.2.0-rc.1",
            platform_key="windows-x86_64",
            url="https://github.com/logsar-dev/glasspad/releases/download/v1.2.0-rc.1/Glass-Notes-1.2.0-rc.1-x64-setup.exe",
            signature="rc-sig",
            pub_date="2026-12-08T19:00:00Z",
        )
        self.assertEqual(merged["version"], "1.2.0-rc.1")
        self.assertEqual(merged["notes"], "Glass Notes v1.2.0-rc.1")
        self.assertEqual(merged["pub_date"], "2026-12-08T19:00:00Z")
        self.assertEqual(list(merged["platforms"].keys()), ["windows-x86_64"])

    def test_rejects_version_mismatch_and_empty_signature(self) -> None:
        with self.assertRaises(ValueError):
            merge_latest_manifest(
                {"version": "1.1.0", "platforms": {}},
                version="1.2.0",
                platform_key="windows-x86_64",
                url="https://example.com/setup.exe",
                signature="sig",
            )
        with self.assertRaises(ValueError):
            merge_latest_manifest(
                None,
                version="1.2.0",
                platform_key="windows-x86_64",
                url="https://example.com/setup.exe",
                signature="   ",
            )

    def test_cli_round_trip_files(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            inp = root / "latest.in.json"
            out = root / "latest.out.json"
            sig = root / "setup.exe.sig"
            inp.write_text(
                json.dumps(
                    {
                        "version": "1.2.0",
                        "notes": "Notes",
                        "pub_date": "2026-12-08T18:00:00Z",
                        "platforms": {"darwin-universal": {"signature": "m", "url": "https://x/m"}},
                    }
                ),
                encoding="utf-8",
            )
            sig.write_text("win-sig\n", encoding="utf-8")
            rc = run_cli(
                [
                    "--input",
                    str(inp),
                    "--output",
                    str(out),
                    "--version",
                    "1.2.0",
                    "--url",
                    "https://github.com/logsar-dev/glasspad/releases/download/v1.2.0/Glass-Notes-1.2.0-x64-setup.exe",
                    "--signature-file",
                    str(sig),
                ]
            )
            self.assertEqual(rc, 0)
            decoded = json.loads(out.read_text(encoding="utf-8"))
            self.assertIn("darwin-universal", decoded["platforms"])
            self.assertIn("windows-x86_64", decoded["platforms"])


if __name__ == "__main__":
    raise SystemExit(run_cli(sys.argv[1:]))
