"""Extract the authoritative tank roster and verified combat attributes (Phase 7.1).

Reads SQLite XML template tables (`TankBaseTemplate_table.xml`,
`TankUpTemplate_table.xml`, `SkillTemplate_table.xml`, `BulletExhibit_table.xml`)
and inspects each tank's Python implementation in `server/bangbang/gameplay/tanks/`
to determine actual basic-attack damage school, delivery geometry, resource
mechanics, and overridden passive hooks.

Usage:
    python tools/balance/extract_roster.py
"""
from __future__ import annotations

import ast
from collections import Counter
from dataclasses import dataclass
import hashlib
import inspect
import json
from pathlib import Path
import re
import sys
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
SERVER_DIR = REPO_ROOT / "server"
if str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))

from bangbang.engine.battle_runtime import SUPPORTED_TANKS, TankActions, tank_action_classes
from bangbang.engine.collision import TANK_CONTACT_RADIUS, TANK_MOVE_HALF
from bangbang.persistence import storage

DEFAULT_OUTPUT = Path(__file__).resolve().parent / "data" / "roster.json"
ROLE_INVENTORY_MD = REPO_ROOT / "docs" / "TANK_ROLE_INVENTORY.md"


def _load_inventory_roles() -> dict[int, tuple[str, list[str]]]:
    """Load revalidated Phase 9 primary & secondary roles from docs/TANK_ROLE_INVENTORY.md if present."""
    if not ROLE_INVENTORY_MD.exists():
        return {}
    roles: dict[int, tuple[str, list[str]]] = {}
    pat = re.compile(
        r"^\|\s*`(1000\d{4})`[^|]*\|\s*\*\*(Defender|Fighter|Assassin|Marksman|Mage|Support)\*\*\s*\|\s*([^|]+)\|"
    )
    for line in ROLE_INVENTORY_MD.read_text(encoding="utf-8").splitlines():
        m = pat.match(line)
        if m:
            tid = int(m.group(1))
            primary = m.group(2).strip()
            secondary = [x.strip() for x in m.group(3).split(",") if x.strip() and x.strip() != "—"]
            roles[tid] = (primary, secondary)
    return roles

PASSIVE_HOOKS = (
    "on_damage",
    "on_basic_damage",
    "on_skill_damage",
    "on_bullet_hit",
    "on_target_death",
    "on_spawn",
    "on_death",
    "on_combat",
    "on_shield_break",
    "prevent_lethal_hit",
    "block_hit",
    "limit_hit",
    "damage_bonus",
    "damage_immune",
    "projectile_blocked",
    "cleanse",
    "_speed",
    "fire_interval",
    "update",
)


def _infer_role_from_metadata(row: dict[str, str], tank_id: int) -> tuple[str, list[str]]:
    """Infer primary role (matching loadouts.py convention) and secondary tags."""
    kind = int(row.get("nClassification") or 1)
    desc = row.get("szDescription", "") or ""
    if kind == 2:
        primary = "Defender"
    elif kind == 3:
        primary = "Support"
    elif "射手" in desc or "Xạ thủ" in desc or tank_id == 10000101:
        primary = "Marksman"
    elif "刺客" in desc or "Sát thủ" in desc:
        primary = "Assassin"
    elif "法师" in desc or "Pháp sư" in desc:
        primary = "Mage"
    else:
        primary = "Fighter"

    secondary: list[str] = []
    tag_map = (
        ("坦克", "Tank"),
        ("Đỡ đòn", "Tank"),
        ("战士", "Fighter"),
        ("Chiến sĩ", "Fighter"),
        ("刺客", "Assassin"),
        ("Sát thủ", "Assassin"),
        ("射手", "Marksman"),
        ("Xạ thủ", "Marksman"),
        ("法师", "Mage"),
        ("Pháp sư", "Mage"),
        ("辅助", "Support"),
        ("Hỗ trợ", "Support"),
        ("控制", "Control"),
        ("Khống chế", "Control"),
        ("突进", "Mobility"),
        ("Cơ động", "Mobility"),
        ("爆发", "Burst"),
        ("Bùng nổ", "Burst"),
        ("回复", "Sustain"),
        ("Hồi phục", "Sustain"),
        ("护盾", "Shield"),
        ("Khiên", "Shield"),
    )
    for kw, label in tag_map:
        if kw in desc and label != primary and label not in secondary:
            secondary.append(label)
    return primary, secondary


def _inspect_tank_code(cls: type[TankActions]) -> dict[str, Any]:
    """Inspect AST and overridden TankActions methods for a tank subclass."""
    src_file = Path(inspect.getsourcefile(cls))
    src_text = src_file.read_text(encoding="utf-8")
    tree = ast.parse(src_text)

    schools: set[str] = set()
    used_stats: set[str] = set()
    uses_mp = False
    has_charges = False
    melee_flags: set[str] = set()

    for node in ast.walk(tree):
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute):
            attr = node.func.attr
            if attr in ("shoot", "damage", "_deal"):
                kw = {k.arg: k.value for k in node.keywords if k.arg}
                is_basic = False
                if "basic" in kw:
                    v = kw["basic"]
                    if isinstance(v, ast.Constant) and v.value is True:
                        is_basic = True
                    elif isinstance(v, ast.Compare):
                        is_basic = True
                if is_basic:
                    if "school" in kw:
                        sv = kw["school"]
                        if isinstance(sv, ast.Constant) and isinstance(sv.value, str):
                            schools.add(sv.value)
                        else:
                            expr = ast.unparse(sv)
                            if "physical" in expr and "energy" in expr:
                                schools.add("dual_physical_energy")
                            else:
                                schools.add(expr)
                    elif attr == "damage":
                        schools.add("physical")
            elif attr == "combat_stat" and node.args:
                arg0 = node.args[0]
                if isinstance(arg0, ast.Constant) and isinstance(arg0.value, str):
                    used_stats.add(arg0.value)
            elif attr == "_resource":
                uses_mp = True
            elif attr in ("in_cone", "circle_contact", "actor_contact", "prepare_displacement"):
                melee_flags.add(attr)
        elif isinstance(node, ast.Attribute):
            if node.attr == "mp":
                uses_mp = True
            elif node.attr in ("e_next_charge", "space_next_charge", "r_next_charge"):
                has_charges = True

    if not schools:
        if "iEgAtk" in used_stats and "iAttack" not in used_stats:
            schools.add("energy")
        elif "iAttack" in used_stats and "iEgAtk" not in used_stats:
            schools.add("physical")

    if "dual_physical_energy" in schools:
        primary_school = "dual_physical_energy"
    elif schools == {"physical", "true"}:
        primary_school = "physical"
    elif schools == {"energy", "true"}:
        primary_school = "energy"
    elif len(schools) == 1:
        primary_school = next(iter(schools))
    else:
        primary_school = "+".join(sorted(schools)) if schools else "unknown"

    overridden_hooks = [
        hook
        for hook in PASSIVE_HOOKS
        if getattr(cls, hook, None) is not getattr(TankActions, hook, None)
    ]

    unique_basic_tags: list[str] = []
    for tag, flag in (
        ("cone_cleave", "in_cone" in melee_flags),
        ("pierce_or_aoe", "pierce" in src_text or "actor_contact" in melee_flags),
        ("bounce", "bounce" in src_text or "visited" in src_text),
        ("multi_shot_or_pellet", "shared_hits" in src_text or "pellets" in src_text),
        ("true_damage_proc", "true" in schools),
        ("resource_gated_basic", "self.mp<" in src_text.replace(" ", "") or "_resource(" in src_text),
        ("charge_system", has_charges),
        ("stance_or_form_swap", "form" in src_text or "fallen" in src_text),
    ):
        if flag:
            unique_basic_tags.append(tag)

    return {
        "module": str(src_file.relative_to(REPO_ROOT)).replace("\\", "/"),
        "class_name": cls.__name__,
        "basic_schools_detected": sorted(schools),
        "actual_basic_school": primary_school,
        "combat_stats_queried": sorted(used_stats),
        "uses_mp": uses_mp,
        "has_charges": has_charges,
        "overridden_hooks": overridden_hooks,
        "mechanic_tags": unique_basic_tags,
    }


def _level_record(row: dict[str, str]) -> dict[str, Any]:
    fire_interval_ms = int(row.get("iFireInterv") or 0)
    return {
        "hp": int(row.get("iHp") or 0),
        "mp": int(row.get("iMp") or 0),
        "physical_attack": int(row.get("iAttack") or 0),
        "energy_attack": int(row.get("iEgAtk") or 0),
        "physical_armor": int(row.get("iArmor") or 0),
        "energy_armor": int(row.get("iEgArmor") or 0),
        "physical_pen": int(row.get("iCentesis") or 0),
        "energy_pen": int(row.get("iEgCtsis") or 0),
        "fire_interval_ms": fire_interval_ms,
        "attacks_per_sec": round(1000.0 / fire_interval_ms, 4) if fire_interval_ms > 0 else 0.0,
        "move_speed": int(row.get("iSpeed") or 0),
        "fire_range": int(row.get("nFireRange") or 0),
    }


def build_roster() -> dict[str, Any]:
    from bangbang.persistence import template_repo
    base_rows = template_repo.table_rows_merged("TankBaseTemplate_table.xml")
    up_rows = template_repo.table_rows_merged("TankUpTemplate_table.xml")
    skill_rows = {int(r["nId"]): r for r in template_repo.table_rows_merged("SkillTemplate_table.xml")}
    exhibit_rows = {int(r["nBulletId"]): r for r in template_repo.table_rows_merged("BulletExhibit_table.xml")}

    up_by_tank: dict[int, dict[int, dict[str, str]]] = {}
    for row in up_rows:
        up_by_tank.setdefault(int(row["nTankId"]), {})[int(row["nLevel"])] = row

    base_by_tank = {int(r["nTankId"]): r for r in base_rows}
    classes = tank_action_classes()

    excluded_ids = sorted(set(up_by_tank) - set(base_by_tank))
    excluded: list[dict[str, Any]] = [
        {
            "tank_id": tid,
            "levels_present": sorted(up_by_tank[tid].keys()),
            "reason": "Present in TankUpTemplate_table.xml but missing from TankBaseTemplate_table.xml and SUPPORTED_TANKS",
        }
        for tid in excluded_ids
    ]

    tanks: list[dict[str, Any]] = []
    role_counts: Counter[str] = Counter()
    school_counts: Counter[str] = Counter()
    inventory_roles = _load_inventory_roles()

    for tid in sorted(base_by_tank):
        brow = base_by_tank[tid]
        levels = up_by_tank.get(tid, {})
        cls = classes.get(tid)
        supported = tid in SUPPORTED_TANKS and cls is not None and 1 in levels and 6 in levels
        if not supported:
            excluded.append({
                "tank_id": tid,
                "name": brow.get("szName", ""),
                "reason": "Missing class implementation or Lv1/Lv6 stats",
            })
            continue

        code_info = _inspect_tank_code(cls)
        if tid in inventory_roles:
            primary_role, secondary_roles = inventory_roles[tid]
        else:
            primary_role, secondary_roles = _infer_role_from_metadata(brow, tid)
        role_counts[primary_role] += 1
        school_counts[code_info["actual_basic_school"]] += 1

        bullet_id = int(brow.get("nBullet") or 0)
        bskill = skill_rows.get(bullet_id, {})
        bexhibit = exhibit_rows.get(bullet_id, {})
        fly_range = int(bskill.get("iFlyRange") or 0)
        life_ms = int(bskill.get("iLifeTime") or 0)
        proj_speed = round(fly_range * 1000.0 / life_ms, 2) if fly_range > 0 and life_ms > 0 else None

        lv1 = _level_record(levels[1])
        lv6 = _level_record(levels[6])

        tanks.append({
            "tank_id": tid,
            "name": brow.get("szName", ""),
            "primary_role": primary_role,
            "secondary_roles": secondary_roles,
            "module": code_info["module"],
            "class_name": code_info["class_name"],
            "skills": {
                "bullet": bullet_id,
                "e": int(brow.get("nSkill1") or 0),
                "space": int(brow.get("nSkill2") or 0),
                "passive": int(brow.get("nSkill3") or 0),
                "r": int(brow.get("nSkill4") or 0),
            },
            "basic_attack": {
                "actual_school": code_info["actual_basic_school"],
                "detected_schools": code_info["basic_schools_detected"],
                "fly_range": fly_range,
                "skill_range": int(bskill.get("iRange") or 0),
                "life_ms": life_ms,
                "projectile_speed_ups": proj_speed,
                "is_melee_range": lv6["fire_range"] <= 340,
                "exhibit_image": bexhibit.get("szBulletImage", ""),
                "explode_center": [
                    int(bexhibit.get("iExplodeCenterX") or 0),
                    int(bexhibit.get("iExplodeCenterY") or 0),
                ],
            },
            "hitbox": {
                "contact_radius": TANK_CONTACT_RADIUS,
                "move_half_extent": TANK_MOVE_HALF,
            },
            "resource": {
                "lv1_mp": lv1["mp"],
                "lv6_mp": lv6["mp"],
                "uses_mp": code_info["uses_mp"],
                "has_charges": code_info["has_charges"],
            },
            "mechanics": {
                "overridden_hooks": code_info["overridden_hooks"],
                "tags": code_info["mechanic_tags"],
            },
            "levels": {
                "1": lv1,
                "6": lv6,
            },
        })

    payload: dict[str, Any] = {
        "schema_version": 1,
        "summary": {
            "tank_base_count": len(base_rows),
            "tank_up_row_count": len(up_rows),
            "tank_up_unique_ids": len(up_by_tank),
            "supported_calibrated_tanks": len(tanks),
            "excluded_tanks": len(excluded),
            "role_counts": dict(sorted(role_counts.items())),
            "basic_school_counts": dict(sorted(school_counts.items())),
        },
        "excluded": excluded,
        "tanks": tanks,
    }
    raw_bytes = json.dumps(payload, ensure_ascii=False, sort_keys=True).encode("utf-8")
    payload["summary"]["roster_sha256"] = hashlib.sha256(raw_bytes).hexdigest()
    return payload


def export_roster(output_path: Path = DEFAULT_OUTPUT) -> Path:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    payload = build_roster()
    output_path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return output_path


if __name__ == "__main__":
    out = export_roster()
    data = json.loads(out.read_text(encoding="utf-8"))
    print("Exported:", out)
    print("Summary:", json.dumps(data["summary"], ensure_ascii=False))
