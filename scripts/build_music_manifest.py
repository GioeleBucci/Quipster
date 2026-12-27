#!/usr/bin/env python3
"""Scan music/<phase>/ subfolders and regenerate music/manifest.json."""

from pathlib import Path
from urllib.parse import quote
import json

ROOT = Path(__file__).resolve().parent.parent
MUSIC_DIR = ROOT / "music"
CATEGORIES = ("lobby", "writing", "guessing", "partial", "final")
AUDIO_EXTS = {".mp3", ".ogg", ".wav", ".m4a", ".aac", ".flac", ".webm"}


def build_manifest() -> dict[str, list[str]]:
    manifest: dict[str, list[str]] = {}
    for category in CATEGORIES:
        folder = MUSIC_DIR / category
        folder.mkdir(parents=True, exist_ok=True)
        tracks: list[str] = []
        for entry in sorted(folder.iterdir(), key=lambda p: p.name.lower()):
            if entry.is_file() and entry.suffix.lower() in AUDIO_EXTS:
                encoded_name = quote(entry.name)
                tracks.append(f"music/{category}/{encoded_name}")
        manifest[category] = tracks
    return manifest


def main() -> None:
    manifest = build_manifest()
    out_path = MUSIC_DIR / "manifest.json"
    out_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    total = sum(len(v) for v in manifest.values())
    print(f"Wrote {out_path.relative_to(ROOT)} ({total} track(s) across {len(CATEGORIES)} folders)")


if __name__ == "__main__":
    main()
