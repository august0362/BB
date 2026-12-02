"""Install only the reviewed Songoku additions into the local organized assets."""
from __future__ import annotations

import argparse
import hashlib
from pathlib import Path
import sys
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "server"))

from bangbang.gameplay.tanks.songoku_visuals import PACKAGE_MANIFEST, verified_manifest

ARCHIVE_SHA256 = "de2b8d128173e40bdb5ec9ffb1d1c95f3fb0e70a8738309c64ab0128fb100c2c"
TANKS = ROOT / "assets" / "tanks"


def install(archive: Path, destination: Path) -> int:
    if not (destination / "manifest.json").is_file():
        raise ValueError("Organize the legacy Songoku assets before installing V2")
    if hashlib.sha256(archive.read_bytes()).hexdigest() != ARCHIVE_SHA256:
        raise ValueError("Songoku V2 archive SHA-256 mismatch")
    with ZipFile(archive) as package:
        raw_manifest = package.read(f"songoku/{PACKAGE_MANIFEST}")
        manifest = verified_manifest(raw_manifest)
        contents = {}
        for entry in manifest["newFiles"]:
            path = entry["path"]
            data = package.read(f"songoku/{path}")
            target = (destination / path).resolve()
            if not target.is_relative_to(destination.resolve()):
                raise ValueError(f"Invalid Songoku V2 path: {path}")
            if len(data) != entry["bytes"] or hashlib.sha256(data).hexdigest() != entry["sha256"]:
                raise ValueError(f"Songoku V2 asset SHA-256 mismatch: {path}")
            if target.exists() and target.read_bytes() != data:
                raise ValueError(f"Songoku V2 import would overwrite a different file: {target}")
            contents[target] = data
    for target, data in contents.items():
        target.parent.mkdir(parents=True, exist_ok=True)
        if not target.exists():
            target.write_bytes(data)
    (destination / PACKAGE_MANIFEST).write_bytes(raw_manifest)
    return len(contents)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", nargs="?", type=Path, default=TANKS / "New version" / "songoku_v2.zip")
    args = parser.parse_args()
    count = install(args.archive, TANKS / "songoku")
    print(f"Validated and installed {count} Songoku V2 files")
