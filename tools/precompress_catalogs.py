"""Precompress large JSON catalogs (>= 1 MB) in assets/html5 into .json.gz sidecars."""
from __future__ import annotations

import argparse
import gzip
from pathlib import Path
import time

ROOT = Path(__file__).resolve().parents[1]
ASSETS_HTML5 = ROOT / "assets" / "html5"


def precompress(min_bytes: int = 1024 * 1024, compresslevel: int = 6, force: bool = False) -> list[dict]:
    if not ASSETS_HTML5.is_dir():
        raise FileNotFoundError(f"Missing directory: {ASSETS_HTML5}")
    results = []
    for json_path in sorted(ASSETS_HTML5.glob("*.json")):
        st = json_path.stat()
        if st.st_size < min_bytes:
            continue
        gz_path = json_path.with_name(json_path.name + ".gz")
        if not force and gz_path.is_file() and gz_path.stat().st_mtime_ns >= st.st_mtime_ns:
            results.append({
                "file": json_path.name,
                "status": "fresh",
                "raw_mb": round(st.st_size / 1048576, 2),
                "gz_mb": round(gz_path.stat().st_size / 1048576, 2),
            })
            continue
        t0 = time.perf_counter()
        raw = json_path.read_bytes()
        gz = gzip.compress(raw, compresslevel=compresslevel)
        gz_path.write_bytes(gz)
        elapsed_ms = round((time.perf_counter() - t0) * 1000, 1)
        results.append({
            "file": json_path.name,
            "status": "compressed",
            "raw_mb": round(len(raw) / 1048576, 2),
            "gz_mb": round(len(gz) / 1048576, 2),
            "ms": elapsed_ms,
        })
    return results


def main() -> int:
    parser = argparse.ArgumentParser(description="Precompress large BangBang JSON catalogs")
    parser.add_argument("--min-kb", type=int, default=1024)
    parser.add_argument("--level", type=int, default=6)
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args()
    items = precompress(min_bytes=args.min_kb * 1024, compresslevel=args.level, force=args.force)
    for item in items:
        print(item)
    print(f"Total large catalogs checked: {len(items)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
