"""Tank Development CLI for BangBang original/custom tank packages (M11)."""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
from typing import Any, Mapping, Sequence

ROOT = Path(__file__).resolve().parents[2]
SERVER_DIR = ROOT / "server"
for _p in (str(ROOT), str(SERVER_DIR)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from bangbang.gameplay.tanks.custom_assets import (  # noqa: E402
    build_asset_manifest,
    build_custom_catalogs,
    validate_asset_manifest,
)
from bangbang.gameplay.tanks.registry import (  # noqa: E402
    CUSTOM_TANKS_DIR,
    TankRegistry,
    _db_existing_ids,
    _default_db_path,
    validate_custom_manifest,
)
from tools.tank_sdk.asset_pipeline import generate_placeholder_assets  # noqa: E402

ROLE_CLASSIFICATION = {
    "artillery": 1,
    "marksman": 1,
    "fighter": 2,
    "frontline": 3,
    "defender": 3,
    "skirmisher": 4,
    "assassin": 4,
    "support": 5,
    "mage": 1,
}


def _pascal_case(slug: str) -> str:
    return "".join(part.capitalize() for part in slug.split("_") if part)


def _scan_existing_ids(db_path: Path, custom_root: Path) -> dict[str, set[int]]:
    ids = _db_existing_ids(db_path) if db_path.is_file() else {
        k: set() for k in ("tanks", "externals", "skills", "buffs", "effects", "bullets", "items")
    }
    if custom_root.is_dir():
        for mf in custom_root.glob("*/tank_manifest.json"):
            data = json.loads(mf.read_text(encoding="utf-8"))
            if data.get("tankId") is not None:
                ids["tanks"].add(int(data["tankId"]))
            if data.get("defaultExternalId") is not None:
                ids["externals"].add(int(data["defaultExternalId"]))
            tpl = data.get("templates") or {}
            for r in tpl.get("TankExternalTemplate_table.xml") or ():
                if "nId" in r:
                    ids["externals"].add(int(r["nId"]))
            for r in tpl.get("SkillTemplate_table.xml") or ():
                if "nId" in r:
                    ids["skills"].add(int(r["nId"]))
            for r in tpl.get("BuffTemplate_table.xml") or ():
                if "nBuffId" in r:
                    ids["buffs"].add(int(r["nBuffId"]))
            for r in tpl.get("EffectTemplate_table.xml") or ():
                if "nId" in r:
                    ids["effects"].add(int(r["nId"]))
            for r in tpl.get("BulletExhibit_table.xml") or ():
                if "nBulletId" in r:
                    ids["bullets"].add(int(r["nBulletId"]))
            for r in tpl.get("ItemTemplate_table.xml") or ():
                if "nItemId" in r:
                    ids["items"].add(int(r["nItemId"]))
    return ids


def allocate_ids(
    *,
    db_path: Path | None = None,
    custom_root: Path | None = None,
) -> dict[str, Any]:
    """Allocate a guaranteed collision-free ID block across DB & custom packages."""
    db_file = db_path or _default_db_path()
    c_root = custom_root or CUSTOM_TANKS_DIR
    existing = _scan_existing_ids(db_file, c_root)

    tank_id = 10000991
    while tank_id in existing["tanks"]:
        tank_id += 1

    block = 951000
    while True:
        ext_id = block
        body_id = block + 1
        cannon_id = block + 2
        skills = [block + 10 + i for i in range(5)]
        buffs = [block + 20 + i for i in range(3)]
        effects = [block + 30 + i for i in range(2)]
        bullets = [block + 35 + i for i in range(2)]
        item_id = block + 40
        collision = (
            ext_id in existing["externals"]
            or any(s in existing["skills"] for s in skills)
            or any(b in existing["buffs"] for b in buffs)
            or any(e in existing["effects"] for e in effects)
            or any(bul in existing["bullets"] for bul in bullets)
            or item_id in existing["items"]
        )
        if not collision:
            return {
                "tankId": tank_id,
                "externalId": ext_id,
                "bodyId": body_id,
                "cannonId": cannon_id,
                "skillIds": {
                    "basic": skills[0],
                    "e": skills[1],
                    "r": skills[2],
                    "space": skills[3],
                    "passive": skills[4],
                },
                "buffIds": buffs,
                "effectIds": effects,
                "bulletIds": bullets,
                "itemId": item_id,
            }
        block += 50


def _build_default_templates(
    slug: str,
    name: str,
    role: str,
    school: str,
    ids: Mapping[str, Any],
) -> dict[str, list[dict[str, Any]]]:
    tid = int(ids["tankId"])
    ext_id = int(ids["externalId"])
    body_id = int(ids["bodyId"])
    cannon_id = int(ids["cannonId"])
    sk = ids["skillIds"]
    buffs = ids["buffIds"]
    bullets = ids["bulletIds"]
    item_id = int(ids["itemId"])
    cls_code = ROLE_CLASSIFICATION.get(role.lower(), 2)
    is_energy = school == "energy"
    crystal_rmd = "5610105|5610205|5610309" if is_energy else "5610101|5610201|5610301"

    base_row = {
        "nTankId": str(tid),
        "szName": name,
        "szMicroHead": f"{slug}_micro.png",
        "nClassification": str(cls_code),
        "nType": "2" if cls_code in (1, 5) else "1",
        "nPosition": str(cls_code),
        "nBullet": str(sk["basic"]),
        "nBulletFlag": "296",
        "nSkill1": str(sk["e"]),
        "nSkill2": str(sk["r"]),
        "nSkill3": str(sk["space"]),
        "nSkill4": str(sk["passive"]),
        "nSkill5": "",
        "nLvLimit": "6",
        "nTankMinLv": "1",
        "szDescription": f"{role} ({school})",
        "szDesc": f"Original M11 custom tank package: {name}",
        "szTips": "Uses ComposableTankActions primitives with custom Python passives.",
    }

    up_rows: list[dict[str, Any]] = []
    for lv in range(1, 7):
        up_rows.append(
            {
                "nTankId": str(tid),
                "nLevel": str(lv),
                "iHp": str(2600 + lv * 180),
                "iAttack": str((140 if is_energy else 220) + lv * 16),
                "iEgAtk": str((260 if is_energy else 120) + lv * 18),
                "iArmor": str(115 + lv * 9),
                "iEgArmor": str(115 + lv * 9),
                "iCentesis": str(12 + lv * 2),
                "iEgCtsis": str(12 + lv * 2),
                "iSpeed": "172",
                "iFireInterv": "500",
                "nFireRange": "560",
                "nExternal": str(ext_id),
                "iMp": "100",
                "iMpRecInterv": "1000",
                "iMpRecover": "8",
                "nEnterSkill": "150",
            }
        )

    skill_rows = [
        {
            "nId": str(sk["basic"]),
            "szName": f"{name} Shot",
            "nType": "1",
            "nProperty": "1",
            "iSType": "1",
            "iRange": "580",
            "iFlyRange": "580",
            "iLifeTime": "520",
            "iWidth": "44",
            "iBulletEffectId": str(bullets[0]),
            "szDesc": "Basic projectile attack.",
        },
        {
            "nId": str(sk["e"]),
            "szName": f"{name} E",
            "nType": "2",
            "nProperty": "2",
            "iSType": "1",
            "iRange": "640",
            "iFlyRange": "640",
            "iLifeTime": "560",
            "iWidth": "52",
            "iCoolTime": "6000",
            "iMpCost": "15",
            "iBulletEffectId": str(bullets[1]),
            "szDesc": "Reusable projectile burst.",
        },
        {
            "nId": str(sk["r"]),
            "szName": f"{name} R",
            "nType": "2",
            "nProperty": "2",
            "iSType": "1",
            "iRange": "240",
            "iCoolTime": "8000",
            "iMpCost": "20",
            "szDesc": "Tactical mobility ability.",
        },
        {
            "nId": str(sk["space"]),
            "szName": f"{name} Ultimate",
            "nType": "3",
            "nProperty": "2",
            "iSType": "1",
            "iRange": "420",
            "iCoolTime": "16000",
            "iMpCost": "30",
            "szDesc": "High-impact signature ultimate.",
        },
        {
            "nId": str(sk["passive"]),
            "szName": f"{name} Passive",
            "nType": "4",
            "nProperty": "3",
            "iSType": "0",
            "szDesc": "Custom combat passive hook.",
        },
    ]

    buff_rows = [
        {
            "nBuffId": str(buffs[0]),
            "szBuffName": f"{name} Mark",
            "nEffectType": "201",
            "nTypeParam": "11",
            "fEffectValA": "-0.20",
            "iPersistTime": "2500",
            "iStackCount": "1",
            "iAspect": "-1",
            "isShow": "1",
            "szBuffDesc": "Slows target movement speed by 20%.",
        },
        {
            "nBuffId": str(buffs[1]),
            "szBuffName": f"{name} Ward",
            "nEffectType": "0",
            "iPersistTime": "3000",
            "iStackCount": "1",
            "iAspect": "1",
            "isShow": "1",
            "szBuffDesc": "Protective energy barrier.",
        },
    ]

    exhibit_rows = [
        {
            "nBulletId": str(bullets[0]),
            "nBulletImageFrame": "1",
            "nBulletRefreshFrame": "1",
            "nExplodeTotalFrame": "2",
            "nExplodeRefreshFrame": "2",
            "iExplodeCenterX": "32",
            "iExplodeCenterY": "32",
            "nEffectLayer": "2",
        },
        {
            "nBulletId": str(bullets[1]),
            "nBulletImageFrame": "1",
            "nBulletRefreshFrame": "1",
            "nExplodeTotalFrame": "2",
            "nExplodeRefreshFrame": "2",
            "iExplodeCenterX": "32",
            "iExplodeCenterY": "32",
            "nEffectLayer": "2",
            "iIsNeedDirection": "1",
            "iIsSkill": "1",
        },
    ]

    ext_rows = [
        {
            "nId": str(ext_id),
            "nBodyId": str(body_id),
            "nCrenelId": str(cannon_id),
            "deadFlyRange": "48",
            "nSortWeight": "3",
            "iReuseA": str(bullets[0]),
        }
    ]

    return {
        "TankBaseTemplate_table.xml": [base_row],
        "TankUpTemplate_table.xml": up_rows,
        "SkillTemplate_table.xml": skill_rows,
        "BuffTemplate_table.xml": buff_rows,
        "BulletExhibit_table.xml": exhibit_rows,
        "TankExternalTemplate_table.xml": ext_rows,
        "CrystalTankRmdTemplate_table.xml": [
            {"nTankId": str(tid), "nCrystalLevel": "1", "szRmdCrystal": crystal_rmd}
        ],
        "ItemTemplate_table.xml": [
            {
                "nItemId": str(item_id),
                "szItemName": f"{name} Emblem",
                "nContType": "3",
                "nAutoUse": "0",
            }
        ],
    }


def _render_actions_py(slug: str, cls_name: str, school: str, ids: Mapping[str, Any]) -> str:
    sk = ids["skillIds"]
    buffs = ids["buffIds"]
    stat_key = "iEgAtk" if school == "energy" else "iAttack"
    return f'''"""Action implementation for custom tank {slug} (M11)."""
from __future__ import annotations

from bangbang.gameplay.tanks.abilities import (
    AreaTargetAbility,
    ComposableTankActions,
    DashBlinkAbility,
    ProjectileAttackAbility,
    ResourcePool,
)


class {cls_name}(ComposableTankActions):
    """Scaffolded ComposableTankActions tank package."""

    RESOURCE_POOL = ResourcePool(maximum=100, initial=100, regen_per_sec=8.0)

    ABILITIES = {{
        0: ProjectileAttackAbility(
            skill_id={sk["basic"]},
            slot=0,
            school="{school}",
            stat_key="{stat_key}",
            damage_ratio="1.0",
        ),
        1: ProjectileAttackAbility(
            skill_id={sk["e"]},
            slot=1,
            cooldown_ms=6000,
            cost=15,
            school="{school}",
            stat_key="{stat_key}",
            damage_ratio="1.15",
            max_charges=2,
            recharge_ms=6000,
            use_gap_ms=400,
            on_hit_buff_id={buffs[0]},
            on_hit_buff_duration_ms=2500,
        ),
        2: DashBlinkAbility(
            skill_id={sk["r"]},
            slot=2,
            cooldown_ms=8000,
            cost=20,
            mode="dash",
            distance=240,
            speed=920,
            school="{school}",
            stat_key="{stat_key}",
            damage_ratio="0.75",
            shield_buff_id={buffs[1]},
            shield_hp_ratio="0.12",
            shield_duration_ms=3000,
        ),
        10: AreaTargetAbility(
            skill_id={sk["space"]},
            slot=10,
            cooldown_ms=16000,
            cost=30,
            shape="circle",
            radius=210,
            range_px=420,
            windup_ms=300,
            break_cd_ms=2500,
            school="{school}",
            stat_key="{stat_key}",
            damage_ratio="1.65",
        ),
    }}
'''


def _render_test_py(slug: str, name: str, tid: int) -> str:
    return f'''"""Verification tests for custom tank package {slug}."""
from __future__ import annotations

import json
import os
from pathlib import Path
import sys

PKG_DIR = Path(__file__).resolve().parent
SERVER_DIR = PKG_DIR.parents[4]
if SERVER_DIR.name == "server" and str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))

from bangbang.engine.headless import HeadlessMatchConfig, SimulationWorld
from bangbang.gameplay.tanks.custom_assets import build_custom_catalogs, validate_asset_manifest
from bangbang.gameplay.tanks.registry import REGISTRY
from bangbang.persistence import battle_persistence


def test_{slug}_manifest_and_assets(monkeypatch) -> None:
    monkeypatch.setenv("BB_ENABLE_CUSTOM_TANKS", "{slug}")
    monkeypatch.setenv("BB_ENABLE_DEV_FIXTURES", "1")
    REGISTRY.reload_custom_tanks()
    try:
        defn = REGISTRY.get({tid})
        assert defn is not None and defn.name == "{name}"
        tm = json.loads((PKG_DIR / "tank_manifest.json").read_text(encoding="utf-8"))
        am = json.loads((PKG_DIR / "asset_manifest.json").read_text(encoding="utf-8"))
        assert validate_asset_manifest(PKG_DIR, tm, am) == []
        battle_cat, ui_cat = build_custom_catalogs([PKG_DIR])
        assert "{tid}" in battle_cat["tanks"] and "{tid}" in ui_cat["tanks"]
    finally:
        monkeypatch.delenv("BB_ENABLE_CUSTOM_TANKS", raising=False)
        monkeypatch.delenv("BB_ENABLE_DEV_FIXTURES", raising=False)
        REGISTRY.reload_custom_tanks()


def test_{slug}_combat_and_checkpoint(monkeypatch) -> None:
    monkeypatch.setenv("BB_ENABLE_CUSTOM_TANKS", "{slug}")
    monkeypatch.setenv("BB_ENABLE_DEV_FIXTURES", "1")
    REGISTRY.reload_custom_tanks()
    try:
        world = SimulationWorld()
        world.reset(
            HeadlessMatchConfig(
                map_id=14,
                team_size=1,
                rl_actors_camp1=1,
                rl_actors_camp2=1,
                camp1_tanks=({tid},),
                camp2_tanks=(10000019,),
                ruleset="pvp_competitive",
            ),
            seed=42,
        )
        arena = world.arena
        player = arena.actors[1]
        bot = arena.actors[2]
        assert player.info["tank_id"] == {tid}
        pkts = player.cast(1, player.position, bot.position, bot.id, arena.clock())
        assert pkts
        for _ in range(10):
            world.step(None)
        saved = battle_persistence.dump_arena(arena)
        restored = battle_persistence.restore_arena(arena.state, saved, arena.clock)
        assert restored.actors[1].info["tank_id"] == {tid}
        assert battle_persistence.resume_packets(restored)
    finally:
        monkeypatch.delenv("BB_ENABLE_CUSTOM_TANKS", raising=False)
        monkeypatch.delenv("BB_ENABLE_DEV_FIXTURES", raising=False)
        REGISTRY.reload_custom_tanks()
'''


def _parse_rgb(raw: str) -> tuple[int, int, int]:
    parts = [int(x.strip()) for x in raw.split(",")]
    if len(parts) != 3 or any(p < 0 or p > 255 for p in parts):
        raise ValueError(f"Expected R,G,B integers 0..255, got {raw!r}")
    return (parts[0], parts[1], parts[2])


def scaffold_tank(
    slug: str,
    *,
    name: str,
    role: str = "fighter",
    school: str = "physical",
    dev_only: bool = False,
    primary: tuple[int, int, int] = (52, 148, 230),
    accent: tuple[int, int, int] = (245, 185, 66),
    custom_root: Path | None = None,
    db_path: Path | None = None,
) -> dict[str, Any]:
    """Create a complete custom tank package folder with IDs, code, assets, and tests."""
    slug = slug.strip()
    if not slug or not all(ch.isalnum() or ch == "_" for ch in slug):
        raise ValueError(f"Invalid tank slug {slug!r}")
    c_root = custom_root or CUSTOM_TANKS_DIR
    pkg_dir = c_root / slug
    if pkg_dir.exists():
        raise FileExistsError(f"Tank package already exists: {pkg_dir}")

    ids = allocate_ids(db_path=db_path, custom_root=c_root)
    cls_name = f"{_pascal_case(slug)}Actions"
    module_path = f"bangbang.gameplay.tanks.custom.{slug}.actions"
    pkg_dir.mkdir(parents=True, exist_ok=True)
    (pkg_dir / "__init__.py").write_text(f'"""Custom tank package {slug}."""\n', encoding="utf-8")

    asset_map = generate_placeholder_assets(pkg_dir / "assets", primary=primary, accent=accent)
    templates = _build_default_templates(slug, name, role, school, ids)
    sk = ids["skillIds"]
    manifest = {
        "schemaVersion": 1,
        "slug": slug,
        "tankId": ids["tankId"],
        "name": name,
        "origin": "original",
        "modulePath": module_path,
        "className": cls_name,
        "role": role,
        "loadoutRole": role,
        "school": school,
        "defaultExternalId": ids["externalId"],
        "cosmeticExternals": [ids["externalId"]],
        "selectable": True,
        "botCompatible": True,
        "acquirable": not dev_only,
        "devOnly": dev_only,
        "borrowableE": True,
        "basicSkillId": sk["basic"],
        "skillSelectionTypes": {str(sid): 1 for sid in sk.values()},
        "stunSkillIds": [],
        "assets": asset_map,
        "templates": templates,
    }
    (pkg_dir / "tank_manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    (pkg_dir / "actions.py").write_text(_render_actions_py(slug, cls_name, school, ids), encoding="utf-8")
    (pkg_dir / f"test_{slug}.py").write_text(_render_test_py(slug, name, int(ids["tankId"])), encoding="utf-8")
    build_asset_manifest(pkg_dir, manifest)
    return {"slug": slug, "tankId": ids["tankId"], "packageDir": str(pkg_dir), "ids": ids}


def _load_registry_doc(reg_path: Path) -> dict[str, Any]:
    if reg_path.is_file():
        return json.loads(reg_path.read_text(encoding="utf-8"))
    return {"schemaVersion": 1, "tanks": []}


def _write_registry_doc(reg_path: Path, doc: Mapping[str, Any]) -> None:
    reg_path.parent.mkdir(parents=True, exist_ok=True)
    reg_path.write_text(json.dumps(doc, indent=2) + "\n", encoding="utf-8")


def validate_package(
    pkg_dir: Path,
    *,
    db_path: Path | None = None,
    verify_action_import: bool = True,
) -> list[str]:
    """Validate manifest, ID uniqueness, action class contract, and compiled asset catalog."""
    errors: list[str] = []
    tm_path = pkg_dir / "tank_manifest.json"
    am_path = pkg_dir / "asset_manifest.json"
    if not tm_path.is_file():
        return [f"Missing tank_manifest.json in {pkg_dir}"]
    tm = json.loads(tm_path.read_text(encoding="utf-8"))
    errors.extend(
        validate_custom_manifest(
            tm,
            package_dir=pkg_dir,
            db_path=db_path,
            verify_action_import=verify_action_import,
        )
    )
    if not am_path.is_file():
        errors.append(f"Missing asset_manifest.json in {pkg_dir}")
    else:
        am = json.loads(am_path.read_text(encoding="utf-8"))
        errors.extend(validate_asset_manifest(pkg_dir, tm, am))
    if not errors:
        try:
            build_custom_catalogs([pkg_dir])
        except Exception as exc:
            errors.append(f"Catalog build error: {exc}")
    return errors


def register_package(
    slug: str,
    *,
    enable: bool = False,
    dev_only: bool | None = None,
    custom_root: Path | None = None,
    db_path: Path | None = None,
    verify_action_import: bool = True,
) -> dict[str, Any]:
    c_root = custom_root or CUSTOM_TANKS_DIR
    pkg_dir = c_root / slug
    errs = validate_package(pkg_dir, db_path=db_path, verify_action_import=verify_action_import)
    if errs:
        raise ValueError(f"Validation failed for {slug}: {errs}")
    tm = json.loads((pkg_dir / "tank_manifest.json").read_text(encoding="utf-8"))
    is_dev = bool(tm.get("devOnly", False)) if dev_only is None else bool(dev_only)
    reg_path = c_root / "registry.json"
    doc = _load_registry_doc(reg_path)
    tanks = [entry for entry in doc.get("tanks", []) if entry.get("slug") != slug]
    entry = {
        "slug": slug,
        "tankId": int(tm["tankId"]),
        "manifest": f"{slug}/tank_manifest.json",
        "devOnly": is_dev,
        "enabledByDefault": bool(enable and not is_dev),
    }
    tanks.append(entry)
    doc["tanks"] = sorted(tanks, key=lambda x: int(x.get("tankId", 0)))
    _write_registry_doc(reg_path, doc)
    return entry


def set_disabled(slug: str, *, custom_root: Path | None = None) -> bool:
    c_root = custom_root or CUSTOM_TANKS_DIR
    reg_path = c_root / "registry.json"
    doc = _load_registry_doc(reg_path)
    changed = False
    for entry in doc.get("tanks", []):
        if entry.get("slug") == slug:
            entry["enabledByDefault"] = False
            changed = True
    if changed:
        _write_registry_doc(reg_path, doc)
    return changed


def remove_package(slug: str, *, delete_files: bool = False, custom_root: Path | None = None) -> dict[str, Any]:
    c_root = (custom_root or CUSTOM_TANKS_DIR).resolve()
    reg_path = c_root / "registry.json"
    doc = _load_registry_doc(reg_path)
    before = len(doc.get("tanks", []))
    doc["tanks"] = [e for e in doc.get("tanks", []) if e.get("slug") != slug]
    removed_entry = len(doc["tanks"]) < before
    if removed_entry:
        _write_registry_doc(reg_path, doc)
    deleted_dir = False
    if delete_files:
        pkg_dir = (c_root / slug).resolve()
        if pkg_dir.parent == c_root and pkg_dir.is_dir():
            shutil.rmtree(pkg_dir)
            deleted_dir = True
    return {"slug": slug, "removedRegistryEntry": removed_entry, "deletedFiles": deleted_dir}


def _target_dirs(slug: str | None, custom_root: Path) -> list[Path]:
    if slug:
        return [custom_root / slug]
    return sorted([p.parent for p in custom_root.glob("*/tank_manifest.json")])


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="tank-sdk", description="BangBang M11 Tank Development CLI")
    sub = parser.add_subparsers(dest="command", required=True)

    p_alloc = sub.add_parser("allocate-ids", help="Allocate collision-free custom tank/skill/buff/asset IDs")
    p_alloc.add_argument("--json", action="store_true")
    p_alloc.add_argument("--custom-root", type=Path, default=CUSTOM_TANKS_DIR)

    p_scaf = sub.add_parser("scaffold", help="Create a new custom tank package scaffold")
    p_scaf.add_argument("slug")
    p_scaf.add_argument("--name", required=True)
    p_scaf.add_argument("--role", default="fighter", choices=tuple(ROLE_CLASSIFICATION.keys()))
    p_scaf.add_argument("--school", default="physical", choices=("physical", "energy"))
    p_scaf.add_argument("--dev-only", action="store_true")
    p_scaf.add_argument("--primary", default="52,148,230")
    p_scaf.add_argument("--accent", default="245,185,66")
    p_scaf.add_argument("--custom-root", type=Path, default=CUSTOM_TANKS_DIR)

    p_reg = sub.add_parser("register", help="Validate and register a custom tank package in registry.json")
    p_reg.add_argument("slug")
    p_reg.add_argument("--enable", action="store_true")
    p_reg.add_argument("--dev-only", action="store_true", default=None)
    p_reg.add_argument("--custom-root", type=Path, default=CUSTOM_TANKS_DIR)

    p_val = sub.add_parser("validate", help="Validate custom tank manifest, IDs, class contract, and assets")
    p_val.add_argument("slug", nargs="?")
    p_val.add_argument("--all", action="store_true")
    p_val.add_argument("--custom-root", type=Path, default=CUSTOM_TANKS_DIR)

    p_bld = sub.add_parser("build-assets", help="Rebuild asset_manifest.json SHA-256 digests and verify catalogs")
    p_bld.add_argument("slug", nargs="?")
    p_bld.add_argument("--all", action="store_true")
    p_bld.add_argument("--custom-root", type=Path, default=CUSTOM_TANKS_DIR)

    p_tst = sub.add_parser("test", help="Run pytest suites for custom tank package(s)")
    p_tst.add_argument("slug", nargs="?")
    p_tst.add_argument("--all", action="store_true")
    p_tst.add_argument("--custom-root", type=Path, default=CUSTOM_TANKS_DIR)

    p_dis = sub.add_parser("disable", help="Disable a custom tank in registry.json without removing files")
    p_dis.add_argument("slug")
    p_dis.add_argument("--custom-root", type=Path, default=CUSTOM_TANKS_DIR)

    p_rem = sub.add_parser("remove", help="Remove a custom tank from registry.json and optionally delete files")
    p_rem.add_argument("slug")
    p_rem.add_argument("--delete-files", action="store_true")
    p_rem.add_argument("--custom-root", type=Path, default=CUSTOM_TANKS_DIR)

    p_org = sub.add_parser("organize-assets", help="Organize legacy assets into assets/tanks/ and assets/shared/")
    p_org.add_argument("--tanks", help="Comma-separated tank slugs (e.g. songoku,luffy)")
    p_org.add_argument("--all", action="store_true")
    p_org.add_argument("--clean", action="store_true")

    p_vorg = sub.add_parser("validate-organized", help="Validate organized assets under assets/tanks/ and assets/shared/")
    p_vorg.add_argument("--tanks", help="Comma-separated tank slugs")
    p_vorg.add_argument("--all", action="store_true")

    p_cs = sub.add_parser("contact-sheet", help="Generate a PNG contact sheet for an organized tank")
    p_cs.add_argument("slug")
    p_cs.add_argument("--out", type=Path, required=True)
    p_cs.add_argument("--max-tiles", type=int, default=48)

    p_upd = sub.add_parser("update-organized-hashes", help="Recompute organized asset hashes after replacing artwork")
    p_upd.add_argument("slug")
    p_upd.add_argument("--semantic-key")
    p_upd.add_argument("--enable-override", action="store_true")

    p_rev = sub.add_parser("revert-organized", help="Restore original legacy bytes and disable organized override")
    p_rev.add_argument("slug")
    p_rev.add_argument("--semantic-key")

    args = parser.parse_args(argv)
    if args.command == "allocate-ids":
        out = allocate_ids(custom_root=args.custom_root)
        print(json.dumps(out, indent=2))
        return 0
    if args.command == "scaffold":
        out = scaffold_tank(
            args.slug,
            name=args.name,
            role=args.role,
            school=args.school,
            dev_only=args.dev_only,
            primary=_parse_rgb(args.primary),
            accent=_parse_rgb(args.accent),
            custom_root=args.custom_root,
        )
        print(json.dumps(out, indent=2))
        return 0
    if args.command == "register":
        entry = register_package(
            args.slug,
            enable=args.enable,
            dev_only=args.dev_only,
            custom_root=args.custom_root,
        )
        print(json.dumps(entry, indent=2))
        return 0
    if args.command == "validate":
        dirs = _target_dirs(None if args.all else args.slug, args.custom_root)
        if not dirs:
            print("No custom tank packages found to validate.")
            return 0
        failed = False
        for d in dirs:
            errs = validate_package(d)
            if errs:
                failed = True
                print(json.dumps({"package": d.name, "ok": False, "errors": errs}, indent=2))
            else:
                print(json.dumps({"package": d.name, "ok": True}, indent=2))
        return 1 if failed else 0
    if args.command == "build-assets":
        dirs = _target_dirs(None if args.all else args.slug, args.custom_root)
        if not dirs:
            print("No custom tank packages found.")
            return 0
        for d in dirs:
            tm = json.loads((d / "tank_manifest.json").read_text(encoding="utf-8"))
            am = build_asset_manifest(d, tm)
            errs = validate_asset_manifest(d, tm, am)
            if errs:
                print(json.dumps({"package": d.name, "ok": False, "errors": errs}, indent=2))
                return 1
            print(json.dumps({"package": d.name, "ok": True, "assets": len(am["assets"])}, indent=2))
        return 0
    if args.command == "test":
        dirs = _target_dirs(None if args.all else args.slug, args.custom_root)
        test_files = [str(tf) for d in dirs for tf in sorted(d.glob("test_*.py"))]
        if not test_files:
            print("No custom tank tests found.")
            return 0
        env = dict(os.environ)
        env["PYTHONPATH"] = str(SERVER_DIR) + (os.pathsep + env["PYTHONPATH"] if env.get("PYTHONPATH") else "")
        env["BB_ENABLE_CUSTOM_TANKS"] = ",".join(d.name for d in dirs)
        env["BB_ENABLE_DEV_FIXTURES"] = "1"
        proc = subprocess.run([sys.executable, "-m", "pytest", *test_files, "-p", "no:cacheprovider", "-q"], env=env)
        return int(proc.returncode)
    if args.command == "disable":
        ok = set_disabled(args.slug, custom_root=args.custom_root)
        print(json.dumps({"slug": args.slug, "disabled": ok}))
        return 0
    if args.command == "remove":
        res = remove_package(args.slug, delete_files=args.delete_files, custom_root=args.custom_root)
        print(json.dumps(res, indent=2))
        return 0
    if args.command == "organize-assets":
        from tools.tank_sdk.asset_organizer import organize_assets

        slugs = [s.strip() for s in args.tanks.split(",") if s.strip()] if args.tanks else None
        if not args.all and not slugs:
            print("Specify --tanks <slug,...> or --all", file=sys.stderr)
            return 2
        summary = organize_assets(tank_slugs=None if args.all else slugs, clean=args.clean)
        print(
            json.dumps(
                {k: v for k, v in summary.items() if k != "tanks"} | {"tanksCount": len(summary["tanks"])},
                ensure_ascii=False,
                indent=2,
            )
        )
        return 0
    if args.command == "validate-organized":
        from tools.tank_sdk.asset_organizer import validate_organized_assets

        slugs = [s.strip() for s in args.tanks.split(",") if s.strip()] if args.tanks else None
        errs = validate_organized_assets(tank_slugs=None if (args.all or not slugs) else slugs)
        print(json.dumps({"ok": not errs, "errorCount": len(errs), "errors": errs[:50]}, ensure_ascii=False, indent=2))
        return 1 if errs else 0
    if args.command == "contact-sheet":
        from tools.tank_sdk.asset_organizer import generate_contact_sheet

        out = generate_contact_sheet(args.slug, args.out, max_tiles=args.max_tiles)
        print(json.dumps({"slug": args.slug, "contactSheet": str(out)}))
        return 0
    if args.command == "update-organized-hashes":
        from tools.tank_sdk.asset_organizer import update_organized_hashes

        res = update_organized_hashes(
            args.slug,
            semantic_key=args.semantic_key,
            enable_override=args.enable_override,
        )
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return 0
    if args.command == "revert-organized":
        from tools.tank_sdk.asset_organizer import revert_organized_asset

        res = revert_organized_asset(args.slug, semantic_key=args.semantic_key)
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return 0
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
