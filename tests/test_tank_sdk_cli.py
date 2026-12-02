"""Unit tests for tools.tank_sdk CLI (M11 Phase 4)."""
from __future__ import annotations

import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
for _p in (str(ROOT), str(ROOT / "server")):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from bangbang.gameplay.tanks.custom_assets import validate_asset_manifest
from bangbang.gameplay.tanks.registry import validate_custom_manifest
from tools.tank_sdk.cli import (
    allocate_ids,
    build_asset_manifest,
    main as cli_main,
    register_package,
    remove_package,
    scaffold_tank,
    set_disabled,
)


def test_cli_allocate_scaffold_register_validate_disable_remove(tmp_path: Path, capsys) -> None:
    ids = allocate_ids(custom_root=tmp_path)
    assert ids["tankId"] >= 10000991
    assert len(set(ids["skillIds"].values())) == 5

    out = scaffold_tank(
        "temp_proto",
        name="Temp Proto",
        role="fighter",
        school="energy",
        dev_only=True,
        custom_root=tmp_path,
    )
    pkg = Path(out["packageDir"])
    assert (pkg / "tank_manifest.json").is_file()
    assert (pkg / "actions.py").is_file()
    assert (pkg / "asset_manifest.json").is_file()
    assert (pkg / "assets" / "body.png").is_file()
    assert (pkg / "test_temp_proto.py").is_file()

    # Validate manifest + assets without importing tmp_path as bangbang package.
    tm = json.loads((pkg / "tank_manifest.json").read_text(encoding="utf-8"))
    am = json.loads((pkg / "asset_manifest.json").read_text(encoding="utf-8"))
    assert validate_custom_manifest(tm, package_dir=pkg, verify_action_import=False) == []
    assert validate_asset_manifest(pkg, tm, am) == []

    # Second allocate-ids avoids collisions with first scaffolded package.
    ids2 = allocate_ids(custom_root=tmp_path)
    assert ids2["tankId"] == ids["tankId"] + 1
    assert ids2["externalId"] != ids["externalId"]

    # Build assets + register + disable + remove via CLI/API
    am2 = build_asset_manifest(pkg, tm)
    assert am2["assets"]["body"]["sha256"] == am["assets"]["body"]["sha256"]

    entry = register_package("temp_proto", enable=True, dev_only=True, custom_root=tmp_path, verify_action_import=False)
    assert entry["devOnly"] is True and entry["enabledByDefault"] is False
    reg = json.loads((tmp_path / "registry.json").read_text(encoding="utf-8"))
    assert len(reg["tanks"]) == 1

    assert set_disabled("temp_proto", custom_root=tmp_path) is True
    rem = remove_package("temp_proto", delete_files=True, custom_root=tmp_path)
    assert rem["removedRegistryEntry"] is True and rem["deletedFiles"] is True
    assert not pkg.exists()

    rc = cli_main(["allocate-ids", "--json", "--custom-root", str(tmp_path)])
    assert rc == 0
    captured = json.loads(capsys.readouterr().out)
    assert captured["tankId"] == ids["tankId"]
