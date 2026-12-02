"""Validate and explicitly activate the local Luffy V3 additions."""
from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path
import sys
from tempfile import NamedTemporaryFile
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "server"))

from bangbang.gameplay.tanks.luffy_visuals import (
    PACKAGE_MANIFEST, compile_luffy_visuals, package_path, verified_manifest,
)

ARCHIVE_SHA256 = "5a31ea08cb4cc74b9870fda749853636f718e1833101e11ae9e090ad4164261c"
TANKS = ROOT / "assets" / "tanks"


def write_atomic(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=path.parent, delete=False) as output:
        output.write(data)
        temporary = Path(output.name)
    try:
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


def install(archive: Path, destination: Path) -> int:
    destination = destination.resolve()
    if hashlib.sha256(archive.read_bytes()).hexdigest() != ARCHIVE_SHA256:
        raise ValueError("Luffy V3 archive SHA-256 mismatch")
    with ZipFile(archive) as package:
        def read(path):
            return package.read("luffy/" + package_path(path))

        raw_manifest = read(PACKAGE_MANIFEST)
        review = verified_manifest(raw_manifest)
        legacy = (destination / "manifest.json").read_bytes()
        if read("manifest.json") != legacy:
            raise ValueError("Luffy's organized legacy manifest differs from the V3 reference")
        compile_luffy_visuals(review, json.loads(legacy), read)
        files = {}
        for entry in review["newAssets"]:
            for key in ("path", "metaPath"):
                path = package_path(entry[key])
                files[path] = read(path)
        files[PACKAGE_MANIFEST] = raw_manifest

    for path, data in files.items():
        target = (destination / path).resolve()
        if not target.is_relative_to(destination) or (target.exists() and target.read_bytes() != data):
            raise ValueError(f"Luffy V3 import would overwrite a different file: {path}")
    for path, data in files.items():
        target = destination / path
        if not target.exists():
            write_atomic(target, data)
    return len(review["newAssets"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path, nargs="?")
    args = parser.parse_args()
    archive = args.archive
    if archive is None:
        directory = TANKS / "New version"
        archive = directory / "luffy_rework_v3.zip"
        if not archive.is_file():
            archive = directory / "luffy_v2.zip"  # Verified V3 contents under the supplied local name.
    print(f"Validated and activated {install(archive, TANKS / 'luffy')} Luffy V3 assets")
