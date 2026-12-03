"""M11.5 Phase 1 acceptance gate: semantic asset organization, deduplication, and integrity."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
import re
import sqlite3
import sys

ROOT = Path(__file__).resolve().parents[1]
SERVER_DIR = ROOT / "server"
for _p in (str(ROOT), str(SERVER_DIR)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from bangbang.gameplay.tanks.registry import REGISTRY  # noqa: E402
from bangbang.persistence import roster_policy  # noqa: E402
from tools.tank_sdk.asset_organizer import (  # noqa: E402
    ORGANIZED_INDEX_PATH,
    ORGANIZED_SHARED_DIR,
    ORGANIZED_TANKS_DIR,
    SHARED_MANIFEST_PATH,
    validate_organized_assets,
)

HEX64_RE = re.compile(r"^[a-f0-9]{64}$")


def _load(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def test_index_covers_all_91_legacy_and_preserves_retirement_policy():
    idx = _load(ORGANIZED_INDEX_PATH)
    assert idx["schemaVersion"] == 1
    assert idx["legacyCount"] == 91
    assert idx["activeCount"] == 81
    assert idx["retiredCount"] == 10
    assert idx["customPackageCount"] >= 2

    tanks_by_id = {int(t["tankId"]): t for t in idx["tanks"]}
    legacy_defs = {d.tank_id: d for d in REGISTRY.all_definitions() if d.origin == "legacy"}
    assert set(tanks_by_id) == set(legacy_defs)

    retired_entries = {tid for tid, t in tanks_by_id.items() if t["status"] == "retired"}
    assert retired_entries == set(roster_policy.RETIRED_TANKS)
    for tid in retired_entries:
        assert tanks_by_id[tid]["selectable"] is False
        assert tanks_by_id[tid]["botCompatible"] is False


def test_songoku_pilot_classification_and_no_rework_leakage():
    m = _load(ORGANIZED_TANKS_DIR / "songoku" / "manifest.json")
    assert m["tankId"] == 10000042
    assert m["defaultExternalId"] == 273
    assert m["appearances"]["default"] == 273
    assert set(m["appearances"]["skins"]) >= {274, 275}
    assert m["appearances"]["levelLooks"] == []

    # Default body & cannon strictly separated from skins
    assets = m["assets"]
    assert assets["body.default"]["path"] == "body/default.png"
    assert assets["body.default"]["logical"] == "zh_CN/tank/body/saiya03_body.png"
    assert assets["body.cannon"]["path"] == "body/cannon.png"
    assert assets["body.cannon"]["logical"] == "zh_CN/tank/cannon/saiya03_cannon.png"
    assert assets["portraits.default"]["logical"] == "zh_CN/avatar/saiya03.png"
    assert assets["portraits.minimap"]["logical"] == "zh_CN/avatar/micro/saiya_small.png"

    # Skins live under appearances/skin_<id>/, never misclassified as transforms
    assert assets["appearances.skin_274.body"]["path"] == "appearances/skin_274/body.png"
    assert assets["appearances.skin_275.body"]["path"] == "appearances/skin_275/body.png"
    assert not any(k.startswith("appearances.transform_") for k in assets)

    # Skills follow currently implemented kit (no R, no Kamehameha rename on Space)
    assert "skills.basic_attack.bullet" in assets
    assert "skills.e_instant_transmission.icon" in assets
    assert "skills.space_saiyan_fury.buff_chaojisaiyaren01_316311_fx" in assets
    assert "skills.space_saiyan_fury.buff_chaojisaiyaren04_316314_fx" in assets
    assert "skills.passive_saiyan_rage_passive.buff_fennuzhihun01_316131_fx" in assets
    assert "skills.passive_saiyan_rage_passive.buff_fennuzhihun03_316133_fx" in assets


def test_luffy_pilot_classification_and_skins():
    m = _load(ORGANIZED_TANKS_DIR / "luffy" / "manifest.json")
    assert m["tankId"] == 10000046
    assert m["defaultExternalId"] == 313
    assert m["appearances"]["default"] == 313
    assert set(m["appearances"]["skins"]) >= {314}
    assert m["appearances"]["levelLooks"] == []

    assets = m["assets"]
    assert assets["body.default"]["logical"] == "zh_CN/tank/body/lufei03_body_vn.png"
    assert assets["body.default"]["width"] == 900
    assert assets["body.default"]["height"] == 1200
    assert assets["body.cannon"]["logical"] == "zh_CN/tank/cannon/lufei03_cannon_vn.png"
    assert assets["portraits.default"]["logical"] == "zh_CN/avatar/lufei03_vn.png"
    assert assets["portraits.minimap"]["logical"] == "zh_CN/avatar/micro/lufei_small.png"
    assert assets["appearances.skin_314.body"]["path"] == "appearances/skin_314/body.png"
    assert assets["skills.e_gum_gum_giant_pistol.fire_sfx"]["logical"] == "zh_CN/sound/bullet/jurenzhiqiang.mp3"
    assert "skills.space_gum_gum_gatling.fire_fx" in assets


def test_level_looks_transforms_and_unresolved_explicitness():
    lac = _load(ORGANIZED_TANKS_DIR / "laclongquan" / "manifest.json")
    assert lac["appearances"]["levelLooks"] == [762, 763]
    assert 762 not in lac["appearances"]["skins"] and 763 not in lac["appearances"]["skins"]
    assert "appearances.level_look_762.body" in lac["assets"]
    assert "appearances.level_look_763.body" in lac["assets"]

    sontinh = _load(ORGANIZED_TANKS_DIR / "sontinh" / "manifest.json")
    assert set(sontinh["appearances"]["transforms"]) >= {1245, 1269, 1270}
    assert "appearances.transform_1245.body" in sontinh["assets"]
    assert "appearances.transform_1270.body" in sontinh["assets"]

    for slug in ("magneto", "timegoddess"):
        m = _load(ORGANIZED_TANKS_DIR / slug / "manifest.json")
        unresolved_keys = {u["semanticKey"]: u for u in m["unresolved"]}
        assert "portraits.minimap" in unresolved_keys


def test_full_roster_integrity_shared_dedup_and_immutable_db():
    db_path = ROOT / "data" / "bangbang.sqlite3"
    sha_before = hashlib.sha256(db_path.read_bytes()).hexdigest()

    errors = validate_organized_assets()
    assert errors == [], f"Organized asset validation errors: {errors[:10]}"

    shared = _load(SHARED_MANIFEST_PATH)
    assert len(shared["assets"]) > 0
    for skey, sinfo in shared["assets"].items():
        assert len(sinfo["tankIds"]) > 1 or len(sinfo["logicals"]) > 1
        assert HEX64_RE.fullmatch(sinfo["sha256"])

    idx = _load(ORGANIZED_INDEX_PATH)
    assert idx["sharedSummary"]["duplicateRefsAvoided"] > 100
    assert idx["sharedSummary"]["duplicateBytesSaved"] > 0

    # Verify reference SQLite integrity and zero mutation across validation
    conn = sqlite3.connect(f"file:{db_path.resolve().as_posix()}?mode=ro&immutable=1", uri=True)
    try:
        assert conn.execute("PRAGMA quick_check").fetchone()[0] == "ok"
        assert conn.execute("SELECT COUNT(*) FROM client_TankBaseTemplate_table").fetchone()[0] >= 91
    finally:
        conn.close()
    assert hashlib.sha256(db_path.read_bytes()).hexdigest() == sha_before
