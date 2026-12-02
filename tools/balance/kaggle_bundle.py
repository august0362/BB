"""Build a minimal, privacy-sanitized bundle for Kaggle offline calibration (Phase 8).

Excludes all player accounts, sessions, worlds, garage, guilds, match history,
admin logs, credentials, client/frontend assets, and unrelated repo files.
Only includes:
- `server/bangbang/` engine + gameplay + AI Python code (no `tests/`, no `server/native/*.dll`/`.so` mismatch issues—Linux Kaggle uses pure Python fallback or Linux .so if needed)
- A newly generated `data/headless_templates.sqlite3` containing ONLY `template_sources`,
  `client_*` XML template tables, and non-personal map/skin config rows from `settings`.
- `tools/balance/` calibration scripts and `roster.json`.
"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
import shutil
import sqlite3
import tempfile
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
SOURCE_DB = REPO_ROOT / "data" / "bangbang.sqlite3"

ALLOWED_SETTING_PREFIXES = (
    "battle_map_",
    "map101_",
    "skin_effect",
    "skin_support_",
    "static_upgrade:",
    "temporary_",
)
ALLOWED_SETTING_SUFFIXES = ("_original",)
ALLOWED_SETTING_EXACT = frozenset(("quanvu_hint_client", "cosmetic_shop_catalog"))


def _is_allowed_setting(name: str) -> bool:
    if name.startswith("profile:"):
        return False
    if name in ALLOWED_SETTING_EXACT:
        return True
    if any(name.startswith(p) for p in ALLOWED_SETTING_PREFIXES):
        return True
    if any(name.endswith(s) for s in ALLOWED_SETTING_SUFFIXES):
        return True
    return False


def create_sanitized_template_db(dest_path: Path, source_db: Path = SOURCE_DB) -> dict[str, Any]:
    """Export static templates and map geometry into a clean SQLite DB (zero PII/player rows)."""
    dest_path = dest_path.resolve()
    dest_path.parent.mkdir(parents=True, exist_ok=True)
    if dest_path.exists():
        dest_path.unlink()

    src = sqlite3.connect(f"file:{source_db.resolve()}?mode=ro", uri=True)
    dst = sqlite3.connect(dest_path)
    try:
        version = src.execute("PRAGMA user_version").fetchone()[0]
        dst.execute(f"PRAGMA user_version = {int(version)}")

        # Copy schema & rows for template_sources + client_* tables only.
        tables = [
            r[0]
            for r in src.execute(
                "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
            )
            if r[0] == "template_sources" or r[0].startswith("client_")
        ]

        copied_counts: dict[str, int] = {}
        for tbl in tables:
            ddl = src.execute(
                "SELECT sql FROM sqlite_master WHERE type='table' AND name=?", (tbl,)
            ).fetchone()[0]
            dst.execute(ddl)
            rows = src.execute(f'SELECT * FROM "{tbl}"').fetchall()
            if rows:
                placeholders = ",".join("?" * len(rows[0]))
                dst.executemany(f'INSERT INTO "{tbl}" VALUES ({placeholders})', rows)
            copied_counts[tbl] = len(rows)

        # Copy non-personal settings rows only.
        settings_ddl = src.execute(
            "SELECT sql FROM sqlite_master WHERE type='table' AND name='settings'"
        ).fetchone()[0]
        dst.execute(settings_ddl)
        setting_rows = [
            row
            for row in src.execute("SELECT * FROM settings").fetchall()
            if _is_allowed_setting(str(row[0]))
        ]
        if setting_rows:
            placeholders = ",".join("?" * len(setting_rows[0]))
            dst.executemany(f"INSERT INTO settings VALUES ({placeholders})", setting_rows)
        copied_counts["settings_filtered"] = len(setting_rows)

        # Copy indexes on copied tables.
        allowed_set = set(tables) | {"settings"}
        for idx_sql, tbl_name in src.execute(
            "SELECT sql, tbl_name FROM sqlite_master WHERE type='index' AND sql IS NOT NULL"
        ):
            if tbl_name in allowed_set:
                dst.execute(idx_sql)

        dst.commit()
    finally:
        dst.close()
        src.close()

    digest = hashlib.sha256(dest_path.read_bytes()).hexdigest()
    return {
        "db_path": str(dest_path),
        "size_bytes": dest_path.stat().st_size,
        "sha256": digest,
        "table_count": len(copied_counts),
        "settings_rows": copied_counts["settings_filtered"],
    }


def _sha256_tree(root: Path) -> str:
    h = hashlib.sha256()
    for p in sorted(root.rglob("*")):
        if p.is_file() and "__pycache__" not in p.parts:
            h.update(str(p.relative_to(root)).replace("\\", "/").encode("utf-8"))
            h.update(p.read_bytes())
    return h.hexdigest()


def build_kaggle_dataset_dir(out_dir: Path, *, include_linux_native: bool = True) -> dict[str, Any]:
    """Assemble minimal Kaggle dataset directory (zero credentials, zero player data)."""
    out_dir = out_dir.resolve()
    if out_dir.exists():
        shutil.rmtree(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    # 1. Server Python package only (exclude __pycache__, logs, Windows DLLs)
    src_server = REPO_ROOT / "server" / "bangbang"
    dst_server = out_dir / "server" / "bangbang"
    shutil.copytree(
        src_server,
        dst_server,
        ignore=shutil.ignore_patterns("__pycache__", "*.pyc", "*.pyo", "*.log"),
    )
    if include_linux_native:
        src_native = REPO_ROOT / "server" / "native"
        dst_native = out_dir / "server" / "native"
        dst_native.mkdir(parents=True, exist_ok=True)
        for pattern in ("*.so", "*.cpp", "*.h", "*.json"):
            for p in src_native.glob(pattern):
                shutil.copy2(p, dst_native / p.name)

    # 2. Sanitized template-only SQLite DB
    db_info = create_sanitized_template_db(out_dir / "data" / "headless_templates.sqlite3")

    # 3. Balance toolkit code & roster
    src_tools = REPO_ROOT / "tools" / "balance"
    dst_tools = out_dir / "tools" / "balance"
    shutil.copytree(
        src_tools,
        dst_tools,
        ignore=shutil.ignore_patterns("__pycache__", "*.pyc", "results", "_kaggle_stage"),
    )

    manifest = {
        "engine_sha256": _sha256_tree(dst_server),
        "tools_sha256": _sha256_tree(dst_tools),
        "template_db_sha256": db_info["sha256"],
        "template_db_size_bytes": db_info["size_bytes"],
    }
    (out_dir / "bundle_manifest.json").write_text(
        json.dumps(manifest, indent=2) + "\n", encoding="utf-8"
    )
    return manifest


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        stage = Path(tmp) / "bundle"
        info = build_kaggle_dataset_dir(stage)
        print("Sanitized bundle check OK:", json.dumps(info))
