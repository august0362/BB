"""Deterministic semantic asset organizer, deduplicator, and validator (M11.5).

Organizes legacy 91-tank assets into readable, character-specific directories
under ``assets/tanks/<slug>/`` and deduplicated ``assets/shared/`` while keeping
``data/bangbang.sqlite3``, ``assets/rez/``, ``assets/html5/`` baseline catalogs,
and combat gameplay 100% untouched.

Offline tooling only — never imported by production ``server/`` or ``client/``.
"""
from __future__ import annotations

from collections import defaultdict
import copy
import hashlib
import json
from pathlib import Path
import re
import shutil
import sqlite3
import struct
import unicodedata
from typing import Any, Iterable, Mapping

from bangbang.application.paths import ASSETS_DIR, DATA_DIR, GAMEPLAY_DATA_DIR, HTML5_ASSETS_DIR, REZ_DIR
from bangbang.gameplay.tanks.custom_assets import read_png_dimensions, sha256_file
from bangbang.gameplay.tanks.registry import CUSTOM_TANKS_DIR, REGISTRY, TankDefinition

ORGANIZED_TANKS_DIR = ASSETS_DIR / "tanks"
ORGANIZED_SHARED_DIR = ASSETS_DIR / "shared"
ORGANIZED_INDEX_PATH = ORGANIZED_TANKS_DIR / "index.json"
ORGANIZED_OVERRIDES_PATH = ORGANIZED_TANKS_DIR / "overrides.json"
SHARED_MANIFEST_PATH = ORGANIZED_SHARED_DIR / "manifest.json"
SHOP_CATALOG_PATH = GAMEPLAY_DATA_DIR / "normal_shop_catalog.json"

MEDIA_EXTS = frozenset({".png", ".jpg", ".jpeg", ".webp", ".gif", ".mp3", ".wav", ".ogg"})
IMAGE_EXTS = frozenset({".png", ".jpg", ".jpeg", ".webp", ".gif"})
AUDIO_EXTS = frozenset({".mp3", ".wav", ".ogg"})
SNAKE_CASE_RE = re.compile(r"^[a-z0-9][a-z0-9_]*$")
MD5_LIKE_RE = re.compile(r"^[0-9a-f]{24,}$", re.IGNORECASE)

# Human-readable English/ASCII slug overrides for known pilot & Chinese effect names
# when no ASCII logical filename already gives a clear name.
SEMANTIC_NAME_OVERRIDES: dict[str, str] = {
    "316100": "kamehameha_shot",
    "316101": "saiyan_rage_passive",
    "316201": "instant_transmission",
    "316301": "saiyan_fury",
    "320100": "pirate_cannon",
    "320101": "rubber_body_passive",
    "320201": "gum_gum_gatling",
    "320301": "gum_gum_giant_pistol",
}


def slugify_snake(text: str | None, fallback: str = "asset") -> str:
    if not text:
        return fallback
    norm = unicodedata.normalize("NFKD", str(text))
    ascii_str = norm.encode("ascii", "ignore").decode("ascii").lower()
    # Strip extension if passed accidentally
    ascii_str = re.sub(r"\.[a-z0-9]{2,5}$", "", ascii_str)
    ascii_str = re.sub(r"[^a-z0-9]+", "_", ascii_str).strip("_")
    ascii_str = re.sub(r"_+", "_", ascii_str)
    if not ascii_str or MD5_LIKE_RE.fullmatch(ascii_str):
        return fallback
    return ascii_str


def _load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def _hydrate_catalog(cat: Mapping[str, Any]) -> dict[str, Any]:
    """Hydrate assetRef / derivedRef / framesRef inside a single catalog namespace."""
    data = copy.deepcopy(dict(cat))
    sources = data.get("assets") or {}
    derived = data.get("derivedAssets") or {}
    seen: set[int] = set()

    def walk(value: Any) -> Any:
        if isinstance(value, dict):
            vid = id(value)
            if vid in seen:
                return value
            if "assetRef" in value and value["assetRef"] in sources:
                return walk(copy.deepcopy(sources[value["assetRef"]]))
            seen.add(vid)
            if "derivedRef" in value and "derived" not in value and value["derivedRef"] in derived:
                value["derived"] = copy.deepcopy(derived[value["derivedRef"]])
            if "framesRef" in value and "frames" not in value and value["framesRef"] in derived:
                value["frames"] = copy.deepcopy(derived[value["framesRef"]].get("frames"))
            for key, child in list(value.items()):
                if key in ("derived", "derivedAssets", "frames", "serialization"):
                    continue
                if isinstance(child, (dict, list)):
                    value[key] = walk(child)
        elif isinstance(value, list):
            for idx, child in enumerate(value):
                if isinstance(child, (dict, list)):
                    value[idx] = walk(child)
        return value

    return walk(data)


def url_to_disk(url: str | None) -> Path | None:
    if not url or not isinstance(url, str):
        return None
    clean = url.split("?", 1)[0].split("#", 1)[0]
    if clean.startswith("/rez/"):
        return (REZ_DIR / clean[len("/rez/") :]).resolve()
    if clean.startswith("/html5/"):
        return (HTML5_ASSETS_DIR / clean[len("/html5/") :]).resolve()
    return None


def canonical_url(url: str | None) -> str:
    if not url or not isinstance(url, str):
        return ""
    return url.split("?", 1)[0].split("#", 1)[0]


def image_dimensions(path: Path) -> tuple[int, int] | None:
    ext = path.suffix.lower()
    if ext == ".png":
        try:
            return read_png_dimensions(path)
        except Exception:
            pass
    try:
        from PIL import Image

        with Image.open(path) as im:
            return int(im.width), int(im.height)
    except Exception:
        return None


def _is_media_url(url: str | None) -> bool:
    if not url or not isinstance(url, str):
        return False
    clean = canonical_url(url).lower()
    return any(clean.endswith(ext) for ext in MEDIA_EXTS)


class AuthoritativeAssetCorpus:
    """Loads SQLite templates + hydrated HTML5 battle/UI catalogs in exact client order."""

    def __init__(self) -> None:
        self.sqlite = self._load_sqlite()
        self.battle, self.ui, self.shop = self._load_catalogs()

    def _load_sqlite(self) -> dict[str, dict[str, dict[str, Any]]]:
        db_path = DATA_DIR / "bangbang.sqlite3"
        conn = sqlite3.connect(f"file:{db_path.resolve().as_posix()}?mode=ro&immutable=1", uri=True)
        conn.row_factory = sqlite3.Row
        try:
            def _by_key(table: str, key: str) -> dict[str, dict[str, Any]]:
                out: dict[str, dict[str, Any]] = {}
                for r in conn.execute(f'SELECT * FROM "{table}"'):
                    d = dict(r)
                    kv = d.get(key)
                    if kv is not None:
                        out[str(kv)] = d
                return out

            ups_by_tank: dict[str, list[dict[str, Any]]] = defaultdict(list)
            for r in conn.execute('SELECT * FROM "client_TankUpTemplate_table"'):
                d = dict(r)
                ups_by_tank[str(d.get("nTankId"))].append(d)
            for lst in ups_by_tank.values():
                lst.sort(key=lambda row: int(row.get("nLevel") or 0))

            return {
                "tank_base": _by_key("client_TankBaseTemplate_table", "nTankId"),
                "tank_up": dict(ups_by_tank),
                "tank_external": _by_key("client_TankExternalTemplate_table", "nId"),
                "component": _by_key("client_TankComponentExhibit_table", "nTemplateId"),
                "skill": _by_key("client_SkillTemplate_table", "nId"),
                "buff": _by_key("client_BuffTemplate_table", "nBuffId"),
                "effect": _by_key("client_EffectTemplate_table", "nId"),
                "bullet": _by_key("client_BulletExhibit_table", "nBulletId"),
                "skin_attr": _by_key("client_TankSkinAttrTemplate_table", "nId"),
            }
        finally:
            conn.close()

    def _load_catalogs(self) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any]]:
        m6 = _hydrate_catalog(_load_json(HTML5_ASSETS_DIR / "m6_asset_catalog.json"))
        pve = _hydrate_catalog(_load_json(HTML5_ASSETS_DIR / "m81314_assets_catalog.json"))
        m19 = _hydrate_catalog(_load_json(HTML5_ASSETS_DIR / "m81319_tanks_catalog.json"))
        lac = _hydrate_catalog(_load_json(HTML5_ASSETS_DIR / "m81333_lac_skin_catalog.json"))
        s34 = _hydrate_catalog(_load_json(HTML5_ASSETS_DIR / "m81334_skins_catalog.json"))
        s35 = _hydrate_catalog(_load_json(HTML5_ASSETS_DIR / "m81335_skins_catalog.json"))
        tfx = _hydrate_catalog(_load_json(HTML5_ASSETS_DIR / "m81336_timegoddess_fx_catalog.json"))
        mfx = _hydrate_catalog(_load_json(HTML5_ASSETS_DIR / "m81336_magneto_fx_catalog.json"))
        lvl = _hydrate_catalog(_load_json(HTML5_ASSETS_DIR / "m81338_level_looks_catalog.json"))
        s33 = _load_json(HTML5_ASSETS_DIR / "m81333_skins_catalog.json")

        # Build unified battle dict mirroring battle_catalog_loader.js merge order
        battle: dict[str, Any] = {
            "assets": dict(m6.get("assets") or {}),
            "tanks": dict(m6.get("tanks") or {}),
            "appearances": dict(m6.get("appearances") or {}),
            "skills": dict(m6.get("skills") or {}),
            "buffs": dict(m6.get("buffs") or {}),
            "exhibits": dict(m6.get("exhibits") or {}),
            "sceneItems": dict(m6.get("sceneItems") or {}),
            "aiNPCs": dict(m6.get("aiNPCs") or {}),
            "aiArms": dict(m6.get("aiArms") or {}),
            "dependencyManifests": {
                "tanks": copy.deepcopy((m6.get("dependencyManifests") or {}).get("tanks") or {}),
                "runtime": copy.deepcopy((m6.get("dependencyManifests") or {}).get("runtime") or {}),
            },
        }
        # Merge pve companion / m81314 assets into battle
        battle["assets"].update(pve.get("assets") or {})
        for table in ("skills", "buffs", "exhibits", "sceneItems", "aiNPCs", "aiArms", "appearances"):
            battle[table].update(pve.get(table) or {})
            battle[table].update((pve.get("bindings") or {}).get(table) or {})

        # Merge m81319 (tanks 10000094, 10000097, 10000113)
        battle["assets"].update(m19.get("assets") or {})
        battle["tanks"].update(m19.get("tanks") or {})
        battle["dependencyManifests"]["tanks"].update((m19.get("dependencyManifests") or {}).get("tanks") or {})
        for table in ("skills", "buffs", "exhibits", "sceneItems", "aiNPCs", "aiArms", "appearances"):
            battle[table].update((m19.get("bindings") or {}).get(table) or {})

        # Merge m81333_lac_skin
        battle["assets"].update(lac.get("assets") or {})
        for table in ("skills", "buffs", "exhibits", "sceneItems", "appearances"):
            battle[table].update((lac.get("bindings") or {}).get(table) or {})
        lac_tid = str(lac.get("tankId") or "")
        lac_ext = str(lac.get("externalId") or "")
        if lac_tid in battle["dependencyManifests"]["tanks"] and lac.get("dependency"):
            battle["dependencyManifests"]["tanks"][lac_tid].setdefault("skins", {})[lac_ext] = copy.deepcopy(lac["dependency"])

        # Merge m81334_skins & m81335_skins
        for pack in (s34, s35):
            battle["assets"].update(pack.get("assets") or {})
            for table in ("skills", "buffs", "exhibits", "sceneItems", "aiNPCs", "aiArms", "appearances"):
                battle[table].update((pack.get("bindings") or {}).get(table) or {})
            for tgt in pack.get("targets") or ():
                if not isinstance(tgt, dict):
                    continue
                tid_s = str(tgt.get("tankId") or "")
                ext_s = str(tgt.get("externalId") or "")
                dep_entry = tgt.get("dependency")
                if tid_s and ext_s and dep_entry:
                    battle["dependencyManifests"]["tanks"].setdefault(tid_s, {}).setdefault("skins", {})[ext_s] = copy.deepcopy(dep_entry)
                if tid_s in battle["tanks"] and ext_s.isdigit():
                    skins_list = battle["tanks"][tid_s].setdefault("supportedSkinIds", [])
                    if int(ext_s) not in skins_list:
                        skins_list.append(int(ext_s))

        # Apply m81336 FX patches (TimeGoddess & Magneto)
        for fx_cat in (tfx, mfx):
            battle["assets"].update(fx_cat.get("assets") or {})
            changes = fx_cat.get("changes") or {}
            if isinstance(changes, Mapping):
                for table in ("exhibits", "buffs", "sceneItems", "skills"):
                    for rid, row in (changes.get(table) or {}).items():
                        battle[table][str(rid)] = copy.deepcopy(row)

        # Merge m81338_level_looks
        battle["assets"].update(lvl.get("assets") or {})
        battle["appearances"].update(lvl.get("appearances") or {})
        for tgt in lvl.get("targets") or ():
            if not isinstance(tgt, dict):
                continue
            tid_s = str(tgt.get("tankId") or "")
            ext_s = str(tgt.get("externalId") or "")
            if tid_s and ext_s and tgt.get("dependency"):
                battle["dependencyManifests"]["tanks"].setdefault(tid_s, {}).setdefault("levelLooks", {})[ext_s] = copy.deepcopy(tgt["dependency"])

        # Build unified UI dict
        m7 = _load_json(HTML5_ASSETS_DIR / "m7_robo_ui_catalog.json")
        m3 = _load_json(HTML5_ASSETS_DIR / "m3_asset_catalog.json")
        m8_garage = _load_json(HTML5_ASSETS_DIR / "m8_garage_catalog.json")
        m81 = _load_json(HTML5_ASSETS_DIR / "m81_panel_catalog.json")
        m82 = _load_json(HTML5_ASSETS_DIR / "m82_animation_catalog.json")
        m83 = _load_json(HTML5_ASSETS_DIR / "m83_presentation_catalog.json")
        pve_pres = _load_json(HTML5_ASSETS_DIR / "m81314_presentation_catalog.json")
        i28 = _load_json(HTML5_ASSETS_DIR / "m81328_icons_catalog.json")

        ui_portraits = dict(m7.get("portraits") or {})
        ui_skills = dict(m7.get("skills") or {})
        ui_sel_heads = {}
        ui_sel_heads.update(m82.get("selectionHeads") or {})
        ui_sel_heads.update(m81.get("selectionHeads") or {})
        ui_resources: dict[str, Any] = {}
        for d in (m7.get("assets"), pve.get("assets"), m19.get("assets"), i28.get("assets"), lac.get("assets"), s34.get("assets"), s35.get("assets")):
            if isinstance(d, Mapping):
                ui_resources.update(d)

        # Hydrate m81314 presentation skill icons
        for k, row in (pve_pres.get("skills") or {}).items():
            sid = str(k).split(":", 1)[0]
            icon_lg = row.get("icon") if isinstance(row, dict) else None
            if icon_lg and icon_lg in ui_resources:
                ui_skills[sid] = copy.deepcopy(ui_resources[icon_lg])
        # Merge skillIcons and portraits from sidecar packs
        for pack in (m19, lac, s34, s35):
            p_ui = pack.get("ui") or {}
            if "portrait" in p_ui and isinstance(p_ui["portrait"], dict):
                ext_k = str(p_ui["portrait"].get("externalId") or pack.get("externalId") or "")
                if ext_k:
                    ui_portraits[ext_k] = copy.deepcopy(p_ui["portrait"])
            for ek, pv in (p_ui.get("portraits") or {}).items():
                ui_portraits[str(ek)] = copy.deepcopy(pv)
            for ek, shv in (p_ui.get("selectionHeads") or {}).items():
                ui_sel_heads[str(ek)] = copy.deepcopy(shv)
            for sk, sv in (p_ui.get("skillIcons") or {}).items():
                sid = str(sk).split(":", 1)[0]
                if isinstance(sv, dict):
                    ui_skills[sid] = copy.deepcopy(sv)
            for sk, sv in (p_ui.get("extraSkillIcons") or {}).items():
                sid = str(sk).split(":", 1)[0]
                if isinstance(sv, dict):
                    ui_skills[sid] = copy.deepcopy(sv)
        for ext_k, pv in (lvl.get("portraits") or {}).items():
            ui_portraits[str(ext_k)] = copy.deepcopy(pv)
        for sk, sv in (i28.get("skills") or {}).items():
            if isinstance(sv, dict):
                ui_skills[str(sk).split(":", 1)[0]] = copy.deepcopy(sv)
        for sk, sv in (i28.get("hudSkills") or {}).items():
            if isinstance(sv, dict):
                ui_skills[str(sk).split(":", 1)[0]] = copy.deepcopy(sv)
        for s_item in s33.get("requiredBattleAssets", {}).items() if isinstance(s33.get("requiredBattleAssets"), Mapping) else ():
            pass
        for key, asset_val in (s33.get("requiredMenuAssets") or {}).items():
            ui_resources[key] = asset_val

        # Garage skin mapping per tankId
        skins_by_tank: dict[str, set[int]] = defaultdict(set)
        for row in m8_garage.get("skins") or ():
            if isinstance(row, Mapping) and row.get("tankId") is not None and row.get("externalId") is not None:
                skins_by_tank[str(row["tankId"])].add(int(row["externalId"]))
        for pack in (s34, s35):
            for tgt in pack.get("targets") or ():
                if isinstance(tgt, Mapping) and tgt.get("tankId") and tgt.get("externalId"):
                    skins_by_tank[str(tgt["tankId"])].add(int(tgt["externalId"]))
        if lac.get("tankId") and lac.get("externalId"):
            skins_by_tank[str(lac["tankId"])].add(int(lac["externalId"]))

        shop = _load_json(SHOP_CATALOG_PATH) if SHOP_CATALOG_PATH.is_file() else {"offers": []}
        shop_tank_icons: dict[str, dict[str, Any]] = {}
        for offer in shop.get("offers") or ():
            if isinstance(offer, Mapping) and offer.get("grantKind") == "tank" and offer.get("itemId") is not None:
                shop_tank_icons[str(offer["itemId"])] = copy.deepcopy(offer["icon"])

        ui = {
            "portraits": ui_portraits,
            "m83_portraits": m83.get("portraits") or {},
            "selectionHeads": ui_sel_heads,
            "skills": ui_skills,
            "m3_tanks": m3.get("tanks") or {},
            "garage_tanks": m8_garage.get("tanks") or {},
            "skins_by_tank": {k: sorted(v) for k, v in skins_by_tank.items()},
            "shop_tank_icons": shop_tank_icons,
            "resources": ui_resources,
        }
        return battle, ui, shop


def _extract_descriptor_files(obj: Any, assets_map: Mapping[str, Any]) -> tuple[list[dict[str, Any]], dict[str, Any] | None]:
    """Extract ordered physical media files and metadata from a catalog resource/part object."""
    if not isinstance(obj, Mapping):
        return [], None
    rec = dict(obj)
    # Resolve inner source / asset / derived
    src = rec.get("source") if isinstance(rec.get("source"), Mapping) else rec
    if isinstance(src, Mapping) and "assetRef" in src and src["assetRef"] in assets_map:
        src = dict(assets_map[src["assetRef"]])
    derived = rec.get("derived")
    files: list[dict[str, Any]] = []
    seen_urls: set[str] = set()

    def _add_file(cand: Mapping[str, Any], role: str, index: int | None = None) -> None:
        if not isinstance(cand, Mapping):
            return
        if "assetRef" in cand and cand["assetRef"] in assets_map:
            cand = assets_map[cand["assetRef"]]
        u = canonical_url(cand.get("url"))
        if not _is_media_url(u):
            return
        p = url_to_disk(u)
        if p is None or not p.is_file():
            return
        if u in seen_urls:
            return
        seen_urls.add(u)
        files.append(
            {
                "role": role,
                "index": index,
                "url": u,
                "diskPath": p,
                "logical": cand.get("logical") or rec.get("logical") or src.get("logical") or "",
                "sha256": cand.get("sha256") or sha256_file(p),
                "bytes": cand.get("bytes") or p.stat().st_size,
                "width": cand.get("width"),
                "height": cand.get("height"),
            }
        )

    # 1. Direct PNG sheet / image / audio (skip .swf when derived atlas exists, unless standalone)
    if _is_media_url(src.get("url")):
        _add_file(src, "primary")
    if isinstance(rec.get("asset"), Mapping) and _is_media_url(rec["asset"].get("url")):
        _add_file(rec["asset"], "asset")

    # 2. Derived / animation multi-page or multi-layer raster files
    for anim_container in (derived, rec.get("animation"), src.get("derived") if isinstance(src, Mapping) else None):
        if not isinstance(anim_container, Mapping):
            continue
        if isinstance(anim_container.get("asset"), Mapping):
            _add_file(anim_container["asset"], "atlas")
        for idx, page in enumerate(anim_container.get("pages") or ()):
            _add_file(page, "page", idx)
        for idx, asset in enumerate(anim_container.get("assets") or ()):
            _add_file(asset, "atlas_asset", idx)
        for lidx, layer in enumerate(anim_container.get("layers") or ()):
            if isinstance(layer, Mapping):
                if isinstance(layer.get("asset"), Mapping):
                    _add_file(layer["asset"], f"layer_{lidx}")
                for aidx, la in enumerate(layer.get("assets") or ()):
                    _add_file(la, f"layer_{lidx}_asset", aidx)

    if isinstance(rec.get("stillUrl"), str) and _is_media_url(rec["stillUrl"]):
        _add_file({"url": rec["stillUrl"], "sha256": rec.get("stillSha256"), "logical": rec.get("logical")}, "still")

    meta_fields = {}
    for k in (
        "componentId",
        "externalId",
        "format",
        "grid",
        "offsetX",
        "offsetY",
        "width",
        "height",
        "renderWidth",
        "renderHeight",
        "renderOffset",
        "scale",
        "rosterOffset",
        "bitmapOffset",
        "bitmapSmoothing",
        "defaultSize",
        "directionLayout",
        "animation",
        "derived",
        "frames",
        "frameCount",
        "frameRate",
        "raw",
        "sourceFormat",
        "sourceStage",
    ):
        if k in rec and rec[k] is not None:
            meta_fields[k] = copy.deepcopy(rec[k])
    if isinstance(src, Mapping) and src.get("logical"):
        meta_fields.setdefault("sourceLogical", src.get("logical"))

    return files, (meta_fields if meta_fields else None)


class _AssetPlanItem:
    """One logical/semantic item collected for a tank before global dedup & writing."""

    def __init__(
        self,
        *,
        tank_id: int,
        tank_slug: str,
        semantic_key: str,
        rel_dir: str,
        base_name: str,
        category: str,
        logical: str,
        runtime_target: str,
        files: list[dict[str, Any]],
        meta: dict[str, Any] | None = None,
        shared_name_hint: str | None = None,
        unresolved_reason: str | None = None,
    ) -> None:
        self.tank_id = tank_id
        self.tank_slug = tank_slug
        self.semantic_key = semantic_key
        self.rel_dir = rel_dir
        self.base_name = base_name
        self.category = category
        self.logical = logical
        self.runtime_target = runtime_target
        self.files = files
        self.meta = meta
        self.shared_name_hint = shared_name_hint or base_name
        self.unresolved_reason = unresolved_reason


def _classify_skill_slots(
    tank_id: int,
    base_row: Mapping[str, Any],
    battle_tank: Mapping[str, Any],
    skills_table: Mapping[str, Any],
    sqlite_skills: Mapping[str, Any],
) -> dict[int, tuple[str, str]]:
    """Map skillId -> (slot_code, folder_name) strictly from implemented TankBase & SkillTemplate."""
    out: dict[int, tuple[str, str]] = {}

    def _skill_name_slug(sid: int, slot: str) -> str:
        if str(sid) in SEMANTIC_NAME_OVERRIDES:
            return SEMANTIC_NAME_OVERRIDES[str(sid)]
        srow = skills_table.get(str(sid)) or sqlite_skills.get(str(sid)) or {}
        icon = str(srow.get("szIconPath1") or srow.get("logical") or "")
        stem = Path(icon).stem if icon and "offline_empty" not in icon else ""
        if stem and not MD5_LIKE_RE.fullmatch(stem):
            return slugify_snake(stem, f"skill_{sid}")
        sname = srow.get("szName") or srow.get("name") or ""
        return slugify_snake(sname, f"skill_{sid}")

    bullet_id = int(base_row.get("nBullet") or 0)
    if bullet_id:
        out[bullet_id] = ("basic", "basic_attack")

    s1 = int(base_row.get("nSkill1") or 0)
    s2 = int(base_row.get("nSkill2") or 0)
    s3 = int(base_row.get("nSkill3") or 0)
    s4 = int(base_row.get("nSkill4") or 0)
    s5 = int(base_row.get("nSkill5") or 0)

    def _is_passive(sid: int) -> bool:
        srow = sqlite_skills.get(str(sid)) or skills_table.get(str(sid)) or {}
        return str(srow.get("nTrigger") or "0") == "3" or str(srow.get("nType") or "0") == "4"

    # Match actual slot conventions:
    # 3-skill kits omit nSkill4 -> nSkill1=E, nSkill2=Space, nSkill3=Passive (when passive flag/trigger matches)
    # 4-skill kits have nSkill4 -> nSkill1=E, nSkill2=R, nSkill3=Space, nSkill4=Passive
    if s4:
        slot_pairs = [(s1, "e"), (s2, "r"), (s3, "space"), (s4, "passive")]
    else:
        if s3 and _is_passive(s3):
            slot_pairs = [(s1, "e"), (s2, "space"), (s3, "passive")]
        elif s3:
            # Verify via runtime tank action code if s3 isn't trigger=3
            slot_pairs = [(s1, "e"), (s2, "space"), (s3, "passive")]
        else:
            slot_pairs = [(s1, "e"), (s2, "space")]
    if s5:
        slot_pairs.append((s5, "extra_5"))

    for sid, slot_code in slot_pairs:
        if sid and sid not in out:
            nm = _skill_name_slug(sid, slot_code)
            if not nm.startswith(slot_code + "_") and nm != slot_code:
                folder = f"{slot_code}_{nm}"
            else:
                folder = nm
            out[sid] = (slot_code, folder)

    for sid in battle_tank.get("skillIds") or ():
        sid_i = int(sid)
        if sid_i not in out:
            nm = _skill_name_slug(sid_i, "extra")
            out[sid_i] = ("extra", f"extra_{sid_i}_{nm}" if str(sid_i) not in nm else nm)

    return out


def _trace_skill_buffs(
    skill_id: int,
    slot_code: str,
    corpus: AuthoritativeAssetCorpus,
    tank_buff_ids: set[int],
) -> set[int]:
    """Trace EffectTemplate -> BuffTemplate links strictly from authoritative SQLite tables."""
    found: set[int] = set()
    srow = corpus.sqlite["skill"].get(str(skill_id)) or corpus.battle["skills"].get(str(skill_id)) or {}
    q_eff: list[int] = []
    for k in ("fEffect", "iSkillEffectId", "iSkillEffectId2", "iBulletEffectId", "iChargeEffectId"):
        val = str(srow.get(k) or "").strip()
        for tok in re.split(r"[|,$;]+", val):
            if tok.strip().isdigit() and int(tok.strip()) > 0:
                q_eff.append(int(tok.strip()))
    seen_eff: set[int] = set()
    while q_eff:
        eid = q_eff.pop()
        if eid in seen_eff:
            continue
        seen_eff.add(eid)
        erow = corpus.sqlite["effect"].get(str(eid))
        if not erow:
            continue
        # nNextId can chain effects; nPassiveIdA / fEffectVal can reference buffs
        if str(erow.get("nNextId") or "").isdigit() and int(erow["nNextId"]) > 0:
            q_eff.append(int(erow["nNextId"]))
        for fld in ("fEffectVal", "nPassiveIdA"):
            raw = str(erow.get(fld) or "").strip()
            for tok in re.split(r"[|,$;]+", raw):
                if tok.strip().isdigit():
                    bid = int(tok.strip())
                    if bid in tank_buff_ids:
                        found.add(bid)
    # Only apply ID prefix attribution for non-basic slots (basic *100 collides with passive *101..*133)
    sid_prefix = str(skill_id)[:4]
    if slot_code != "basic" and len(sid_prefix) >= 4:
        for bid in tank_buff_ids:
            if str(bid).startswith(sid_prefix):
                found.add(bid)
    return found


def _collect_tank_plan(defn: TankDefinition, corpus: AuthoritativeAssetCorpus) -> list[_AssetPlanItem]:
    tid = defn.tank_id
    tid_s = str(tid)
    slug = defn.slug
    battle_tank = corpus.battle["tanks"].get(tid_s) or {}
    dep = corpus.battle["dependencyManifests"]["tanks"].get(tid_s) or {}
    base_row = corpus.sqlite["tank_base"].get(tid_s) or battle_tank.get("base") or {}
    assets_map = corpus.battle["assets"]

    items: list[_AssetPlanItem] = []

    base_ext_map = dep.get("baseByExternal") or {}
    default_ext_id = int((battle_tank.get("baseExternalByLevel") or {}).get("1") or 0)
    if not default_ext_id and base_ext_map:
        default_ext_id = int(next(iter(base_ext_map)))
    default_ext_s = str(default_ext_id)

    level_look_ids = {str(x) for x in (dep.get("levelLooks") or {}).keys()}
    skin_ext_ids = ({str(x) for x in (corpus.ui["skins_by_tank"].get(tid_s) or ())} | {str(x) for x in (dep.get("skins") or {}).keys()}) - level_look_ids

    # Collect combat transform externals strictly from type-55 buffs owned by this tank
    all_typed_buffs: set[int] = set()
    all_typed_skills: set[int] = set(int(x) for x in (battle_tank.get("skillIds") or ()))
    all_typed_npcs: set[int] = set()
    all_typed_scenes: set[int] = set()
    for bucket in ("baseByExternal", "skins", "levelLooks"):
        for info in (dep.get(bucket) or {}).values():
            tids_m = info.get("typedIds") or {}
            all_typed_buffs.update(int(x) for x in (tids_m.get("buff") or ()))
            all_typed_skills.update(int(x) for x in (tids_m.get("skill") or ()))
            all_typed_npcs.update(int(x) for x in (tids_m.get("npc") or ()))
            all_typed_scenes.update(int(x) for x in (tids_m.get("scene") or ()))

    transform_ext_ids: set[str] = set()
    for bid in all_typed_buffs:
        sql_b = corpus.sqlite["buff"].get(str(bid)) or {}
        cat_b = corpus.battle["buffs"].get(str(bid)) or {}
        brow = {**sql_b, **{k: v for k, v in cat_b.items() if v is not None}}
        if str(brow.get("nEffectType") or "") == "55":
            try:
                val_a = int(float(brow.get("fEffectValA")))
                if val_a > 0 and str(val_a) != default_ext_s and str(val_a) not in skin_ext_ids and str(val_a) not in level_look_ids:
                    transform_ext_ids.add(str(val_a))
            except (TypeError, ValueError):
                pass

    # --- 1. Appearances: Default, Skins, Level Looks, Combat Transforms ---
    all_app_exts: list[tuple[str, str]] = []
    if default_ext_s and default_ext_s != "0":
        all_app_exts.append((default_ext_s, "default"))
    for ext_s in sorted(base_ext_map.keys(), key=lambda s: int(s)):
        if ext_s != default_ext_s:
            all_app_exts.append((ext_s, "transform"))
    for ext_s in sorted(transform_ext_ids, key=lambda s: int(s)):
        if ext_s in corpus.battle["appearances"] and not any(e == ext_s for e, _ in all_app_exts):
            all_app_exts.append((ext_s, "transform"))
    for ext_s in sorted(skin_ext_ids, key=lambda s: int(s)):
        if not any(e == ext_s for e, _ in all_app_exts):
            all_app_exts.append((ext_s, "skin"))
    for ext_s in sorted(level_look_ids, key=lambda s: int(s)):
        if not any(e == ext_s for e, _ in all_app_exts):
            all_app_exts.append((ext_s, "level_look"))

    for ext_s, app_kind in all_app_exts:
        app = corpus.battle["appearances"].get(ext_s)
        if not isinstance(app, Mapping):
            continue
        is_default = app_kind == "default"
        sub_prefix = "" if is_default else (f"skin_{ext_s}_" if app_kind == "skin" else f"level_look_{ext_s}_" if app_kind == "level_look" else f"transform_{ext_s}_")
        app_dir = "body" if is_default else f"appearances/{app_kind}_{ext_s}"

        for part_key in ("body", "cannon"):
            part = app.get(part_key)
            if not isinstance(part, Mapping):
                continue
            files, meta = _extract_descriptor_files(part, assets_map)
            bname = ("default" if part_key == "body" else "cannon") if is_default else part_key
            src_lg = str((part.get("source") or {}).get("logical") or meta.get("sourceLogical") if meta else "") or f"appearance:{ext_s}:{part_key}"
            items.append(
                _AssetPlanItem(
                    tank_id=tid,
                    tank_slug=slug,
                    semantic_key=f"{app_dir.replace('/', '.')}.{bname}",
                    rel_dir=app_dir,
                    base_name=bname,
                    category="appearance_" + app_kind,
                    logical=src_lg,
                    runtime_target=f"appearance:{ext_s}:{part_key}",
                    files=files,
                    meta=meta,
                    shared_name_hint=f"appearance_{slugify_snake(Path(src_lg).stem, f'{ext_s}_{part_key}')}",
                    unresolved_reason=None if files else "missing_or_unconverted_part_asset",
                )
            )

        for extra_fld, role_slug, cat in (
            ("szAppearMovie", "appear_fx", "effects"),
            ("szDeadMp3", "death", "audio"),
            ("szHitMp3", "hit", "audio"),
        ):
            res = app.get(extra_fld)
            if not isinstance(res, Mapping):
                continue
            files, meta = _extract_descriptor_files(res, assets_map)
            lg = str(res.get("logical") or (res.get("assetRef") if isinstance(res, Mapping) else "") or f"appearance:{ext_s}:{extra_fld}")
            target_dir = ("body" if extra_fld == "szAppearMovie" else "audio") if is_default else app_dir
            bname = role_slug if is_default else f"{role_slug}"
            if files or res.get("url"):
                items.append(
                    _AssetPlanItem(
                        tank_id=tid,
                        tank_slug=slug,
                        semantic_key=f"{'body' if is_default else app_dir.replace('/', '.')}.{role_slug}",
                        rel_dir=target_dir,
                        base_name=bname,
                        category=cat,
                        logical=lg,
                        runtime_target=f"appearance:{ext_s}:{extra_fld}",
                        files=files,
                        meta=meta,
                        shared_name_hint=slugify_snake(Path(lg).stem, role_slug),
                        unresolved_reason=None if files else "unconverted_swf_or_missing",
                    )
                )

        # Skin / level look UI portrait & selectionHead
        if not is_default:
            for ui_map, bname, rt_kind, cat in (
                (corpus.ui["portraits"], "portrait", "ui_portrait", "portraits"),
                (corpus.ui["selectionHeads"], "selection_head", "ui_selection_head", "portraits"),
            ):
                ui_rec = ui_map.get(ext_s)
                if isinstance(ui_rec, Mapping):
                    files, meta = _extract_descriptor_files(ui_rec, corpus.ui["resources"])
                    lg = str(ui_rec.get("logical") or (ui_rec.get("source") or {}).get("logical") or f"{rt_kind}:{ext_s}")
                    items.append(
                        _AssetPlanItem(
                            tank_id=tid,
                            tank_slug=slug,
                            semantic_key=f"{app_dir.replace('/', '.')}.{bname}",
                            rel_dir=app_dir,
                            base_name=bname,
                            category=cat,
                            logical=lg,
                            runtime_target=f"{rt_kind}:{ext_s}",
                            files=files,
                            meta=meta,
                            shared_name_hint=slugify_snake(Path(lg).stem, f"{ext_s}_{bname}"),
                            unresolved_reason=None if files else "missing_ui_media",
                        )
                    )

    # --- 2. Default Portraits & Shop / Minimap Icons ---
    if default_ext_s and default_ext_s != "0":
        p_rec = corpus.ui["portraits"].get(default_ext_s)
        if isinstance(p_rec, Mapping):
            files, meta = _extract_descriptor_files(p_rec, corpus.ui["resources"])
            lg = str(p_rec.get("logical") or (p_rec.get("source") or {}).get("logical") or f"portrait:{default_ext_s}")
            items.append(
                _AssetPlanItem(
                    tank_id=tid,
                    tank_slug=slug,
                    semantic_key="portraits.default",
                    rel_dir="portraits",
                    base_name="default",
                    category="portraits",
                    logical=lg,
                    runtime_target=f"ui_portrait:{default_ext_s}",
                    files=files,
                    meta=meta,
                    shared_name_hint=slugify_snake(Path(lg).stem, f"{slug}_portrait"),
                    unresolved_reason=None if files else "missing_portrait",
                )
            )
        sh_rec = corpus.ui["selectionHeads"].get(default_ext_s)
        if isinstance(sh_rec, Mapping):
            files, meta = _extract_descriptor_files(sh_rec, corpus.ui["resources"])
            lg = str(sh_rec.get("logical") or (sh_rec.get("source") or {}).get("logical") or f"selectionHead:{default_ext_s}")
            items.append(
                _AssetPlanItem(
                    tank_id=tid,
                    tank_slug=slug,
                    semantic_key="portraits.selection_head",
                    rel_dir="portraits",
                    base_name="selection_head",
                    category="portraits",
                    logical=lg,
                    runtime_target=f"ui_selection_head:{default_ext_s}",
                    files=files,
                    meta=meta,
                    shared_name_hint=slugify_snake(Path(lg).stem, f"{slug}_selection_head"),
                    unresolved_reason=None if files else "missing_selection_head",
                )
            )
    # Minimap micro icon
    m3_tank = corpus.ui["m3_tanks"].get(tid_s) or {}
    micro_rec = m3_tank.get("icon") or battle_tank.get("hudIcon")
    if isinstance(micro_rec, Mapping):
        files, meta = _extract_descriptor_files(micro_rec, assets_map)
        lg = str(micro_rec.get("logicalPath") or micro_rec.get("logical") or m3_tank.get("iconLogicalPath") or f"micro:{tid_s}")
        items.append(
            _AssetPlanItem(
                tank_id=tid,
                tank_slug=slug,
                semantic_key="portraits.minimap",
                rel_dir="portraits",
                base_name="minimap",
                category="portraits",
                logical=lg,
                runtime_target=f"minimap_icon:{tid_s}",
                files=files,
                meta=meta,
                shared_name_hint=slugify_snake(Path(lg).stem, f"{slug}_minimap"),
                unresolved_reason=None if files else (m3_tank.get("iconMissingReason") or "missing_minimap_icon"),
            )
        )
    elif m3_tank.get("iconLogicalPath") or m3_tank.get("iconMissingReason"):
        lg = str(m3_tank.get("iconLogicalPath") or f"micro:{tid_s}")
        items.append(
            _AssetPlanItem(
                tank_id=tid,
                tank_slug=slug,
                semantic_key="portraits.minimap",
                rel_dir="portraits",
                base_name="minimap",
                category="portraits",
                logical=lg,
                runtime_target=f"minimap_icon:{tid_s}",
                files=[],
                meta=None,
                unresolved_reason=str(m3_tank.get("iconMissingReason") or "source_missing"),
            )
        )
    # Shop portrait (if sold in normal_shop_catalog.json)
    shop_icon = corpus.ui["shop_tank_icons"].get(tid_s)
    if isinstance(shop_icon, Mapping):
        files, meta = _extract_descriptor_files(shop_icon, {})
        items.append(
            _AssetPlanItem(
                tank_id=tid,
                tank_slug=slug,
                semantic_key="portraits.shop",
                rel_dir="portraits",
                base_name="shop",
                category="portraits",
                logical=f"shop/tank/{tid_s}",
                runtime_target=f"shop_icon:{tid_s}",
                files=files,
                meta=meta,
                shared_name_hint=f"{slug}_shop",
                unresolved_reason=None if files else "missing_shop_icon",
            )
        )

    # --- 3. Skills -> Exhibits + Traced Skill Buffs ---
    slot_map = _classify_skill_slots(tid, base_row, battle_tank, corpus.battle["skills"], corpus.sqlite["skill"])
    # Include all typed skills if skin added alternates
    for sid_extra in sorted(all_typed_skills):
        if sid_extra not in slot_map:
            slot_map[sid_extra] = ("variant", f"variant_{sid_extra}")

    buff_owners: dict[int, list[str]] = defaultdict(list)
    skill_buffs_map: dict[int, set[int]] = {}
    for sid, (slot_code, folder) in sorted(slot_map.items()):
        bset = _trace_skill_buffs(sid, slot_code, corpus, all_typed_buffs)
        skill_buffs_map[sid] = bset
        for bid in bset:
            buff_owners[bid].append(folder)

    for sid, (slot_code, folder) in sorted(slot_map.items()):
        sk_dir = f"skills/{folder}"
        # Skill icon
        sk_ui = corpus.ui["skills"].get(str(sid)) or corpus.battle["skills"].get(str(sid)) or {}
        if isinstance(sk_ui, Mapping):
            files, meta = _extract_descriptor_files(sk_ui, {**assets_map, **corpus.ui["resources"]})
            lg = str(sk_ui.get("logical") or (sk_ui.get("asset") or {}).get("logical") or "")
            if files or lg:
                items.append(
                    _AssetPlanItem(
                        tank_id=tid,
                        tank_slug=slug,
                        semantic_key=f"skills.{folder}.icon",
                        rel_dir=sk_dir,
                        base_name="icon",
                        category="icons",
                        logical=lg or f"skill:{sid}:icon",
                        runtime_target=f"skill_icon:{sid}",
                        files=files,
                        meta=meta,
                        shared_name_hint=slugify_snake(Path(lg).stem if lg else "", f"skill_{sid}_icon"),
                        unresolved_reason=None if files else "missing_skill_icon",
                    )
                )

        sk_row = corpus.battle["skills"].get(str(sid)) or {}
        # Skill direct sound / ready / skill effects (szSound, iReadyEffect, iSkillEffectId)
        if isinstance(sk_row.get("resources"), Mapping):
            for rk, rval in sk_row["resources"].items():
                if not isinstance(rval, Mapping):
                    continue
                files, meta = _extract_descriptor_files(rval, assets_map)
                lg = str(rval.get("logical") or f"skill:{sid}:{rk}")
                bname = slugify_snake(rk, f"skill_{sid}")
                items.append(
                    _AssetPlanItem(
                        tank_id=tid,
                        tank_slug=slug,
                        semantic_key=f"skills.{folder}.{bname}",
                        rel_dir=sk_dir,
                        base_name=bname,
                        category="audio" if rk.lower().endswith(("mp3", "sound")) else "effects",
                        logical=lg,
                        runtime_target=f"skill:{sid}:{rk}",
                        files=files,
                        meta=meta,
                        shared_name_hint=slugify_snake(Path(lg).stem, bname),
                        unresolved_reason=None if files else "missing_skill_resource",
                    )
                )

        # Skill Exhibits
        ex_ids = list(sk_row.get("exhibitIds") or ())
        if not ex_ids and sk_row.get("iBulletEffectId"):
            ex_ids = [int(sk_row["iBulletEffectId"])]
        for ex_idx, eid in enumerate(ex_ids):
            ex_row = corpus.battle["exhibits"].get(str(eid)) or {}
            res_map = ex_row.get("resources") or {}
            role_map = {
                "szBulletImage": ("bullet", "projectiles"),
                "szFireEffectSwf": ("fire_fx", "effects"),
                "szExplodeFileName": ("impact_fx", "effects"),
                "szBlueTails": ("tail_blue", "effects"),
                "szRedTails": ("tail_red", "effects"),
                "szNoneTails": ("tail_neutral", "effects"),
                "szFireSound": ("fire_sfx", "audio"),
                "szExplodeSound": ("impact_sfx", "audio"),
            }
            for rk, rval in res_map.items():
                if not isinstance(rval, Mapping):
                    continue
                bname, cat = role_map.get(rk, (slugify_snake(rk), "effects"))
                if len(ex_ids) > 1:
                    bname = f"{bname}_{eid}"
                files, meta = _extract_descriptor_files(rval, assets_map)
                lg = str(rval.get("logical") or f"exhibit:{eid}:{rk}")
                items.append(
                    _AssetPlanItem(
                        tank_id=tid,
                        tank_slug=slug,
                        semantic_key=f"skills.{folder}.{bname}",
                        rel_dir=sk_dir,
                        base_name=bname,
                        category=cat,
                        logical=lg,
                        runtime_target=f"exhibit:{eid}:{rk}",
                        files=files,
                        meta=meta,
                        shared_name_hint=slugify_snake(Path(lg).stem, bname),
                        unresolved_reason=None if files else "missing_or_unconverted_exhibit",
                    )
                )

    # --- 4. Tank Buffs (placed under unique skill owner if unambiguous, else buffs/) ---
    for bid in sorted(all_typed_buffs):
        brow = corpus.battle["buffs"].get(str(bid)) or {}
        res_map = brow.get("resources") or {}
        if not res_map:
            continue
        owners = buff_owners.get(bid, [])
        if len(owners) == 1:
            rel_dir = f"skills/{owners[0]}"
            key_prefix = f"skills.{owners[0]}"
            stem_hint = slugify_snake(Path(str(brow.get("szBuffSwf") or brow.get("szBuffIcon") or f"buff_{bid}")).stem, f"buff_{bid}")
            prefix_name = f"buff_{stem_hint}_{bid}" if str(bid) not in stem_hint else f"buff_{stem_hint}"
        else:
            rel_dir = "buffs"
            key_prefix = "buffs"
            stem_hint = slugify_snake(Path(str(brow.get("szBuffSwf") or brow.get("szBuffIcon") or f"buff_{bid}")).stem, f"buff_{bid}")
            prefix_name = f"buff_{bid}_{stem_hint}"

        role_map = {"szBuffSwf": ("fx", "buffs"), "szBuffIcon": ("icon", "icons"), "szBuffMp3": ("sfx", "audio")}
        for rk, rval in res_map.items():
            if not isinstance(rval, Mapping):
                continue
            rsuffix, cat = role_map.get(rk, (slugify_snake(rk), "buffs"))
            bname = f"{prefix_name}_{rsuffix}"
            files, meta = _extract_descriptor_files(rval, assets_map)
            lg = str(rval.get("logical") or f"buff:{bid}:{rk}")
            items.append(
                _AssetPlanItem(
                    tank_id=tid,
                    tank_slug=slug,
                    semantic_key=f"{key_prefix}.{bname}",
                    rel_dir=rel_dir,
                    base_name=bname,
                    category=cat,
                    logical=lg,
                    runtime_target=f"buff:{bid}:{rk}",
                    files=files,
                    meta=meta,
                    shared_name_hint=slugify_snake(Path(lg).stem, f"buff_{rk}"),
                    unresolved_reason=None if files else "missing_or_unconverted_buff",
                )
            )

    # --- 5. SceneItems & Summoned AI NPCs ---
    for sid in sorted(all_typed_scenes):
        # Skip global map pickups 105, 106, 412 (shared map props, not tank kit artwork)
        if sid in (105, 106, 412):
            continue
        sitem = corpus.battle["sceneItems"].get(str(sid)) or {}
        for rk, rval in (sitem.get("resources") or {}).items():
            if not isinstance(rval, Mapping):
                continue
            files, meta = _extract_descriptor_files(rval, assets_map)
            lg = str(rval.get("logical") or f"sceneItem:{sid}:{rk}")
            bname = f"scene_{sid}_{slugify_snake(rk)}"
            items.append(
                _AssetPlanItem(
                    tank_id=tid,
                    tank_slug=slug,
                    semantic_key=f"scene_items.{bname}",
                    rel_dir="scene_items",
                    base_name=bname,
                    category="audio" if rk.lower().endswith(("mp3", "sound")) else "effects",
                    logical=lg,
                    runtime_target=f"sceneItem:{sid}:{rk}",
                    files=files,
                    meta=meta,
                    shared_name_hint=slugify_snake(Path(lg).stem, bname),
                    unresolved_reason=None if files else "missing_or_unconverted_scene_item",
                )
            )

    for nid in sorted(all_typed_npcs):
        ai = corpus.battle["aiNPCs"].get(str(nid)) or {}
        arms_id = ai.get("nArmsId")
        arms = corpus.battle["aiArms"].get(str(arms_id)) or {}
        npc_ext = arms.get("exhibitId")
        if npc_ext and str(npc_ext) in corpus.battle["appearances"]:
            npc_app = corpus.battle["appearances"][str(npc_ext)]
            for pk in ("body", "cannon"):
                part = npc_app.get(pk)
                if not isinstance(part, Mapping):
                    continue
                files, meta = _extract_descriptor_files(part, assets_map)
                src_lg = str((part.get("source") or {}).get("logical") or f"npc:{nid}:{pk}")
                bname = f"summon_{nid}_{pk}"
                items.append(
                    _AssetPlanItem(
                        tank_id=tid,
                        tank_slug=slug,
                        semantic_key=f"summons.{bname}",
                        rel_dir="summons",
                        base_name=bname,
                        category="effects",
                        logical=src_lg,
                        runtime_target=f"npc:{nid}:{pk}",
                        files=files,
                        meta=meta,
                        shared_name_hint=slugify_snake(Path(src_lg).stem, bname),
                        unresolved_reason=None if files else "missing_summon_part",
                    )
                )

    return items


def _ensure_unique_filename(used: set[str], stem: str, ext: str) -> str:
    cand = f"{stem}{ext}"
    if cand not in used:
        used.add(cand)
        return cand
    i = 2
    while True:
        cand = f"{stem}_v{i}{ext}"
        if cand not in used:
            used.add(cand)
            return cand
        i += 1


def _write_verified_copy(src: Path, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    if dst.is_file() and dst.stat().st_size == src.stat().st_size and sha256_file(dst) == sha256_file(src):
        return
    shutil.copy2(src, dst)


def organize_assets(
    *,
    tank_slugs: Iterable[str] | None = None,
    clean: bool = False,
) -> dict[str, Any]:
    """Organize legacy tank assets deterministically under assets/tanks/ and assets/shared/."""
    corpus = AuthoritativeAssetCorpus()
    legacy_defs = sorted([d for d in REGISTRY.all_definitions() if d.origin == "legacy"], key=lambda d: d.tank_id)
    selected_set = {s.strip().lower() for s in tank_slugs} if tank_slugs else None

    if clean and selected_set is None:
        if ORGANIZED_TANKS_DIR.exists():
            # Preserve overrides.json if user already configured overrides
            saved_overrides = ORGANIZED_OVERRIDES_PATH.read_text(encoding="utf-8") if ORGANIZED_OVERRIDES_PATH.is_file() else None
            shutil.rmtree(ORGANIZED_TANKS_DIR)
            if saved_overrides is not None:
                ORGANIZED_TANKS_DIR.mkdir(parents=True, exist_ok=True)
                ORGANIZED_OVERRIDES_PATH.write_text(saved_overrides, encoding="utf-8")
        if ORGANIZED_SHARED_DIR.exists():
            shutil.rmtree(ORGANIZED_SHARED_DIR)

    ORGANIZED_TANKS_DIR.mkdir(parents=True, exist_ok=True)
    ORGANIZED_SHARED_DIR.mkdir(parents=True, exist_ok=True)

    # Phase A: Collect full 91-tank plan FIRST so shared resource ownership is globally accurate!
    plans_by_slug: dict[str, tuple[TankDefinition, list[_AssetPlanItem]]] = {}
    sha_owners: dict[str, set[int]] = defaultdict(set)
    logical_owners: dict[str, set[int]] = defaultdict(set)

    for defn in legacy_defs:
        plan = _collect_tank_plan(defn, corpus)
        plans_by_slug[defn.slug] = (defn, plan)
        for it in plan:
            if not it.files:
                continue
            logical_owners[it.logical].add(defn.tank_id)
            primary_sha = it.files[0]["sha256"]
            sha_owners[primary_sha].add(defn.tank_id)

    # Determine shared signatures: shared whenever primary_sha OR multi-file signature OR logical is used by > 1 tank
    def _file_sig(item: _AssetPlanItem) -> str:
        return "|".join(f["sha256"] for f in item.files)

    sig_tanks: dict[str, set[int]] = defaultdict(set)
    sig_items: dict[str, list[_AssetPlanItem]] = defaultdict(list)
    for _, plan in plans_by_slug.values():
        for it in plan:
            if it.files:
                sig = _file_sig(it)
                sig_tanks[sig].add(it.tank_id)
                sig_items[sig].append(it)

    # Materialize assets/shared/ once per shared signature
    shared_dir_map = {
        "audio": "audio",
        "projectiles": "projectiles",
        "buffs": "buffs",
        "icons": "icons",
        "portraits": "portraits",
        "effects": "effects",
        "appearance_default": "appearances",
        "appearance_skin": "appearances",
        "appearance_level_look": "appearances",
        "appearance_transform": "appearances",
    }
    shared_used_names: dict[str, set[str]] = defaultdict(set)
    shared_manifest_entries: dict[str, dict[str, Any]] = {}
    sig_to_shared: dict[str, dict[str, Any]] = {}
    duplicate_refs_avoided = 0
    duplicate_bytes_saved = 0

    for sig, tank_ids in sorted(sig_tanks.items()):
        rep_items = sig_items[sig]
        rep = rep_items[0]
        is_shared = len(tank_ids) > 1 or len(logical_owners[rep.logical]) > 1
        if not is_shared:
            continue
        subcat = shared_dir_map.get(rep.category, "effects")
        name_hint = slugify_snake(rep.shared_name_hint or rep.base_name, "shared_asset")
        ext0 = Path(rep.files[0]["diskPath"]).suffix.lower() or ".png"
        fname0 = _ensure_unique_filename(shared_used_names[subcat], name_hint, ext0)
        stem0 = Path(fname0).stem
        rel0 = f"{subcat}/{fname0}"
        dst0 = ORGANIZED_SHARED_DIR / rel0
        _write_verified_copy(rep.files[0]["diskPath"], dst0)

        extra_pages: list[str] = []
        for idx, f in enumerate(rep.files[1:], 1):
            p_ext = Path(f["diskPath"]).suffix.lower() or ext0
            p_name = _ensure_unique_filename(shared_used_names[subcat], f"{stem0}_part_{idx:02d}", p_ext)
            _write_verified_copy(f["diskPath"], ORGANIZED_SHARED_DIR / subcat / p_name)
            extra_pages.append(f"{subcat}/{p_name}")

        meta_rel = None
        if rep.meta is not None:
            meta_obj = copy.deepcopy(rep.meta)
            meta_obj["organizedFiles"] = [rel0, *extra_pages]
            meta_rel = f"{subcat}/{stem0}.meta.json"
            (ORGANIZED_SHARED_DIR / meta_rel).write_text(json.dumps(meta_obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            shared_used_names[subcat].add(Path(meta_rel).name)

        shared_key = f"shared.{subcat}.{stem0}"
        dims = image_dimensions(dst0) if dst0.suffix.lower() in IMAGE_EXTS else None
        entry = {
            "sharedKey": shared_key,
            "category": subcat,
            "path": rel0,
            "repoPath": f"assets/shared/{rel0}",
            "pagePaths": extra_pages,
            "metaPath": meta_rel,
            "sha256": rep.files[0]["sha256"],
            "bytes": sum(int(f["bytes"]) for f in rep.files),
            **({"width": dims[0], "height": dims[1]} if dims else {}),
            "tankIds": sorted(tank_ids),
            "logicals": sorted({x.logical for x in rep_items}),
            "sourceUrls": sorted({f["url"] for x in rep_items for f in x.files}),
        }
        shared_manifest_entries[shared_key] = entry
        sig_to_shared[sig] = entry

        # Count saved copies (total references minus the 1 stored copy)
        total_bytes_one_copy = sum(int(f["bytes"]) for f in rep.files)
        ref_count = len(rep_items)
        if ref_count > 1:
            duplicate_refs_avoided += ref_count - 1
            duplicate_bytes_saved += total_bytes_one_copy * (ref_count - 1)

    SHARED_MANIFEST_PATH.write_text(
        json.dumps({"schemaVersion": 1, "assets": shared_manifest_entries}, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    # Phase B: Write requested tanks (or all 91)
    index_tanks: list[dict[str, Any]] = []
    target_defs = [d for d in legacy_defs if selected_set is None or d.slug.lower() in selected_set]

    for defn in target_defs:
        _, plan = plans_by_slug[defn.slug]
        tank_dir = ORGANIZED_TANKS_DIR / defn.slug
        if clean and tank_dir.exists():
            shutil.rmtree(tank_dir)
        tank_dir.mkdir(parents=True, exist_ok=True)

        used_per_dir: dict[str, set[str]] = defaultdict(set)
        local_sig_written: dict[str, tuple[str, list[str], str | None]] = {}
        assets_entries: dict[str, dict[str, Any]] = {}
        unresolved: list[dict[str, Any]] = []

        for it in plan:
            if not it.files:
                unresolved.append(
                    {
                        "semanticKey": it.semantic_key,
                        "logical": it.logical,
                        "runtimeTarget": it.runtime_target,
                        "reason": it.unresolved_reason or "source_missing",
                    }
                )
                continue

            sig = _file_sig(it)
            if sig in sig_to_shared:
                sh = sig_to_shared[sig]
                rel_from_tank = f"../../shared/{sh['path']}"
                assets_entries[it.semantic_key] = {
                    "semanticKey": it.semantic_key,
                    "category": it.category,
                    "shared": True,
                    "sharedKey": sh["sharedKey"],
                    "path": rel_from_tank,
                    "repoPath": sh["repoPath"],
                    "pagePaths": [f"../../shared/{p}" for p in sh.get("pagePaths") or ()],
                    **({"metaPath": f"../../shared/{sh['metaPath']}"} if sh.get("metaPath") else {}),
                    "logical": it.logical,
                    "runtimeTarget": it.runtime_target,
                    "sourceUrl": it.files[0]["url"],
                    "sourceUrls": [f["url"] for f in it.files],
                    "originalSha256": it.files[0]["sha256"],
                    "sha256": sh["sha256"],
                    "bytes": sh["bytes"],
                    **({"width": sh["width"], "height": sh["height"]} if "width" in sh else {}),
                    "overrideEnabled": False,
                }
                continue

            # Intra-tank dedup: exact same file bytes already stored for this tank (e.g. shop portrait == default portrait)
            if sig in local_sig_written:
                rel0, extra_pages, meta_rel = local_sig_written[sig]
                dst0 = tank_dir / rel0
                dims = image_dimensions(dst0) if dst0.suffix.lower() in IMAGE_EXTS else None
                duplicate_refs_avoided += 1
                duplicate_bytes_saved += sum(int(f["bytes"]) for f in it.files)
                assets_entries[it.semantic_key] = {
                    "semanticKey": it.semantic_key,
                    "category": it.category,
                    "shared": False,
                    "dedupAliasOf": rel0,
                    "path": rel0,
                    "repoPath": f"assets/tanks/{defn.slug}/{rel0}",
                    "pagePaths": extra_pages,
                    **({"metaPath": meta_rel} if meta_rel else {}),
                    "logical": it.logical,
                    "runtimeTarget": it.runtime_target,
                    "sourceUrl": it.files[0]["url"],
                    "sourceUrls": [f["url"] for f in it.files],
                    "originalSha256": it.files[0]["sha256"],
                    "sha256": it.files[0]["sha256"],
                    "bytes": sum(int(f["bytes"]) for f in it.files),
                    **({"width": dims[0], "height": dims[1]} if dims else {}),
                    "overrideEnabled": False,
                }
                continue

            ext0 = Path(it.files[0]["diskPath"]).suffix.lower() or ".png"
            fname0 = _ensure_unique_filename(used_per_dir[it.rel_dir], it.base_name, ext0)
            stem0 = Path(fname0).stem
            rel0 = f"{it.rel_dir}/{fname0}"
            dst0 = tank_dir / rel0
            _write_verified_copy(it.files[0]["diskPath"], dst0)

            extra_pages = []
            for idx, f in enumerate(it.files[1:], 1):
                p_ext = Path(f["diskPath"]).suffix.lower() or ext0
                p_name = _ensure_unique_filename(used_per_dir[it.rel_dir], f"{stem0}_part_{idx:02d}", p_ext)
                _write_verified_copy(f["diskPath"], tank_dir / it.rel_dir / p_name)
                extra_pages.append(f"{it.rel_dir}/{p_name}")

            meta_rel = None
            if it.meta is not None:
                meta_obj = copy.deepcopy(it.meta)
                meta_obj["organizedFiles"] = [rel0, *extra_pages]
                meta_fname = _ensure_unique_filename(used_per_dir[it.rel_dir], stem0, ".meta.json")
                meta_rel = f"{it.rel_dir}/{meta_fname}"
                (tank_dir / meta_rel).write_text(json.dumps(meta_obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

            local_sig_written[sig] = (rel0, extra_pages, meta_rel)
            dims = image_dimensions(dst0) if dst0.suffix.lower() in IMAGE_EXTS else None
            assets_entries[it.semantic_key] = {
                "semanticKey": it.semantic_key,
                "category": it.category,
                "shared": False,
                "path": rel0,
                "repoPath": f"assets/tanks/{defn.slug}/{rel0}",
                "pagePaths": extra_pages,
                **({"metaPath": meta_rel} if meta_rel else {}),
                "logical": it.logical,
                "runtimeTarget": it.runtime_target,
                "sourceUrl": it.files[0]["url"],
                "sourceUrls": [f["url"] for f in it.files],
                "originalSha256": it.files[0]["sha256"],
                "sha256": it.files[0]["sha256"],
                "bytes": sum(int(f["bytes"]) for f in it.files),
                **({"width": dims[0], "height": dims[1]} if dims else {}),
                "overrideEnabled": False,
            }

        # Record classification summary for appearances & skills
        battle_tank = corpus.battle["tanks"].get(str(defn.tank_id)) or {}
        dep = corpus.battle["dependencyManifests"]["tanks"].get(str(defn.tank_id)) or {}
        base_row = corpus.sqlite["tank_base"].get(str(defn.tank_id)) or {}
        slot_map = _classify_skill_slots(defn.tank_id, base_row, battle_tank, corpus.battle["skills"], corpus.sqlite["skill"])
        default_ext_id = int((battle_tank.get("baseExternalByLevel") or {}).get("1") or 0)
        level_look_ints = sorted(int(x) for x in (dep.get("levelLooks") or {}).keys())
        skin_ints = sorted(
            (
                {int(x) for x in (corpus.ui["skins_by_tank"].get(str(defn.tank_id)) or ())}
                | {int(x) for x in (dep.get("skins") or {}).keys()}
            )
            - set(level_look_ints)
        )
        transforms = sorted(
            {
                int(k.split(".")[1].split("_")[1])
                for k in assets_entries
                if k.startswith("appearances.transform_")
            }
        )
        manifest_doc = {
            "schemaVersion": 1,
            "tankId": defn.tank_id,
            "slug": defn.slug,
            "name": defn.name,
            "status": defn.status,
            "origin": defn.origin,
            "selectable": defn.selectable,
            "botCompatible": defn.bot_compatible,
            "defaultExternalId": default_ext_id,
            "appearances": {
                "default": default_ext_id,
                "skins": skin_ints,
                "levelLooks": level_look_ints,
                "transforms": transforms,
            },
            "skills": {
                slot_info[1]: {
                    "skillId": int(sid),
                    "slot": slot_info[0],
                    "name": (corpus.battle["skills"].get(str(sid)) or corpus.sqlite["skill"].get(str(sid)) or {}).get("szName") or f"Skill {sid}",
                }
                for sid, slot_info in sorted(slot_map.items())
            },
            "assets": assets_entries,
            "unresolved": unresolved,
            "stats": {
                "totalEntries": len(assets_entries),
                "uniqueLocalEntries": sum(1 for e in assets_entries.values() if not e["shared"] and not e.get("dedupAliasOf")),
                "sharedEntries": sum(1 for e in assets_entries.values() if e["shared"]),
                "intraTankDedupEntries": sum(1 for e in assets_entries.values() if e.get("dedupAliasOf")),
                "unresolvedCount": len(unresolved),
                "localDiskBytes": sum(p.stat().st_size for p in tank_dir.rglob("*") if p.is_file() and p.name != "manifest.json" and not p.name.endswith(".meta.json")),
            },
        }
        (tank_dir / "manifest.json").write_text(json.dumps(manifest_doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

        index_tanks.append(
            {
                "tankId": defn.tank_id,
                "slug": defn.slug,
                "name": defn.name,
                "status": defn.status,
                "origin": defn.origin,
                "selectable": defn.selectable,
                "botCompatible": defn.bot_compatible,
                "manifestPath": f"assets/tanks/{defn.slug}/manifest.json",
                "totalAssets": manifest_doc["stats"]["totalEntries"],
                "sharedAssets": manifest_doc["stats"]["sharedEntries"],
                "unresolvedCount": manifest_doc["stats"]["unresolvedCount"],
            }
        )

    # Also reference existing M11 custom/original packages without creating a competing convention
    custom_entries: list[dict[str, Any]] = []
    if CUSTOM_TANKS_DIR.is_dir():
        for mf in sorted(CUSTOM_TANKS_DIR.glob("*/tank_manifest.json")):
            cm = _load_json(mf)
            custom_entries.append(
                {
                    "tankId": int(cm["tankId"]),
                    "slug": str(cm["slug"]),
                    "name": str(cm["name"]),
                    "status": "dev_fixture" if cm.get("devOnly") else "custom",
                    "origin": "original",
                    "devOnly": bool(cm.get("devOnly")),
                    "manifestPath": f"server/bangbang/gameplay/tanks/custom/{cm['slug']}/tank_manifest.json",
                    "assetManifestPath": f"server/bangbang/gameplay/tanks/custom/{cm['slug']}/asset_manifest.json",
                }
            )

    shared_bytes_on_disk = sum(
        p.stat().st_size for p in ORGANIZED_SHARED_DIR.rglob("*") if p.is_file() and p.name != "manifest.json" and not p.name.endswith(".meta.json")
    )
    tanks_bytes_on_disk = sum(t_item["stats"]["localDiskBytes"] for t_item in (
        _load_json(ORGANIZED_TANKS_DIR / entry["slug"] / "manifest.json") for entry in index_tanks
    ))

    index_doc = {
        "schemaVersion": 1,
        "legacyCount": len(index_tanks),
        "activeCount": sum(1 for t in index_tanks if t["status"] == "active"),
        "retiredCount": sum(1 for t in index_tanks if t["status"] == "retired"),
        "customPackageCount": len(custom_entries),
        "sharedSummary": {
            "sharedEntryCount": len(shared_manifest_entries),
            "sharedBytesOnDisk": shared_bytes_on_disk,
            "duplicateRefsAvoided": duplicate_refs_avoided,
            "duplicateBytesSaved": duplicate_bytes_saved,
        },
        "storageSummary": {
            "tanksMediaBytes": tanks_bytes_on_disk,
            "sharedMediaBytes": shared_bytes_on_disk,
            "totalOrganizedMediaBytes": tanks_bytes_on_disk + shared_bytes_on_disk,
        },
        "tanks": index_tanks,
        "customPackages": custom_entries,
    }
    ORGANIZED_INDEX_PATH.write_text(json.dumps(index_doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return index_doc


def validate_organized_assets(tank_slugs: Iterable[str] | None = None) -> list[str]:
    """Validate organized manifests, file hashes, PNG dimensions, naming rules, and symlinks."""
    errors: list[str] = []
    if not ORGANIZED_INDEX_PATH.is_file():
        return [f"Missing organized index: {ORGANIZED_INDEX_PATH}"]
    if not SHARED_MANIFEST_PATH.is_file():
        return [f"Missing shared manifest: {SHARED_MANIFEST_PATH}"]

    shared_doc = _load_json(SHARED_MANIFEST_PATH)
    for skey, sinfo in (shared_doc.get("assets") or {}).items():
        fpath = (ORGANIZED_SHARED_DIR / sinfo["path"]).resolve()
        if not fpath.is_file() or fpath.is_symlink():
            errors.append(f"shared missing or symlink: {skey} -> {fpath}")
            continue
        if sha256_file(fpath) != sinfo["sha256"]:
            errors.append(f"shared sha256 mismatch: {skey}")
        for page_rel in sinfo.get("pagePaths") or ():
            pp = (ORGANIZED_SHARED_DIR / page_rel).resolve()
            if not pp.is_file() or pp.is_symlink():
                errors.append(f"shared page missing: {skey} -> {pp}")
        if sinfo.get("metaPath"):
            mp = (ORGANIZED_SHARED_DIR / sinfo["metaPath"]).resolve()
            if not mp.is_file():
                errors.append(f"shared metadata missing: {skey} -> {mp}")

    selected_set = {s.strip().lower() for s in tank_slugs} if tank_slugs else None
    index_doc = _load_json(ORGANIZED_INDEX_PATH)
    for entry in index_doc.get("tanks") or ():
        slug = entry["slug"]
        if selected_set is not None and slug.lower() not in selected_set:
            continue
        tank_dir = ORGANIZED_TANKS_DIR / slug
        mpath = tank_dir / "manifest.json"
        if not mpath.is_file():
            errors.append(f"missing manifest for {slug}: {mpath}")
            continue
        manifest = _load_json(mpath)
        for akey, info in (manifest.get("assets") or {}).items():
            rel = str(info.get("path") or "")
            fpath = (tank_dir / rel).resolve()
            if not fpath.is_file() or fpath.is_symlink():
                errors.append(f"{slug}.{akey} missing or symlink: {fpath}")
                continue
            # Check filename naming convention (no opaque hash stems, snake_case)
            stem = fpath.stem
            if not SNAKE_CASE_RE.fullmatch(stem) or MD5_LIKE_RE.fullmatch(stem):
                errors.append(f"{slug}.{akey} invalid filename stem: {fpath.name}")
            disk_sha = sha256_file(fpath)
            if disk_sha != info.get("sha256"):
                errors.append(f"{slug}.{akey} sha256 mismatch: manifest={info.get('sha256')} disk={disk_sha}")
            if fpath.suffix.lower() in IMAGE_EXTS and "width" in info and "height" in info:
                dims = image_dimensions(fpath)
                if dims != (info["width"], info["height"]):
                    errors.append(f"{slug}.{akey} dimensions mismatch: expected={(info['width'], info['height'])} actual={dims}")
            if info.get("metaPath"):
                mp = (tank_dir / info["metaPath"]).resolve()
                if not mp.is_file():
                    errors.append(f"{slug}.{akey} metadata missing: {mp}")
            for p_rel in info.get("pagePaths") or ():
                pp = (tank_dir / p_rel).resolve()
                if not pp.is_file() or pp.is_symlink():
                    errors.append(f"{slug}.{akey} page missing: {pp}")

        # Ensure no empty directories inside tank_dir
        for d in tank_dir.rglob("*"):
            if d.is_dir() and not any(d.iterdir()):
                errors.append(f"{slug} has empty directory: {d}")

    return errors


def generate_contact_sheet(slug: str, out_path: Path, *, max_tiles: int = 48) -> Path:
    """Render a compact labeled contact sheet PNG for visual verification."""
    from PIL import Image, ImageDraw

    tank_dir = ORGANIZED_TANKS_DIR / slug
    mpath = tank_dir / "manifest.json"
    if not mpath.is_file():
        raise FileNotFoundError(f"Organized manifest not found for {slug}: {mpath}")
    manifest = _load_json(mpath)
    entries = []
    for akey, info in (manifest.get("assets") or {}).items():
        p = (tank_dir / info["path"]).resolve()
        if p.is_file() and p.suffix.lower() in IMAGE_EXTS:
            entries.append((akey, info, p))
    # Prioritize key visual slots: body, cannon, portraits, skins, skills, buffs
    def _sort_key(item: tuple[str, dict[str, Any], Path]) -> tuple[int, str]:
        k = item[0]
        if k.startswith("body."): return (0, k)
        if k.startswith("portraits."): return (1, k)
        if k.startswith("skills."): return (2, k)
        if k.startswith("appearances."): return (3, k)
        return (4, k)

    entries.sort(key=_sort_key)
    entries = entries[:max_tiles]

    cols = 4
    tile_w, tile_h = 240, 220
    pad = 12
    rows = max(1, (len(entries) + cols - 1) // cols)
    canvas = Image.new("RGBA", (cols * tile_w + pad * 2, rows * tile_h + 64), (24, 28, 36, 255))
    draw = ImageDraw.Draw(canvas)
    draw.text((pad, 14), f"{manifest['name']} ({manifest['tankId']} | {slug}) - {len(entries)}/{len(manifest['assets'])} assets", fill=(240, 244, 255, 255))

    for idx, (akey, info, p) in enumerate(entries):
        r, c = divmod(idx, cols)
        x0 = pad + c * tile_w
        y0 = 48 + r * tile_h
        draw.rectangle([x0 + 2, y0 + 2, x0 + tile_w - 4, y0 + tile_h - 4], fill=(38, 44, 56, 255), outline=(80, 92, 112, 255))
        try:
            with Image.open(p) as im:
                rgba = im.convert("RGBA")
                # If sprite sheet (e.g. body 8 rows or multi-frame strip), crop first frame cell from meta
                meta_path = (tank_dir / info["metaPath"]).resolve() if info.get("metaPath") else None
                cell_cropped = False
                if meta_path and meta_path.is_file():
                    try:
                        mdata = _load_json(meta_path)
                        frames = mdata.get("frames") or (mdata.get("animation") or {}).get("frames") or []
                        if frames and isinstance(frames[0], Mapping) and all(k in frames[0] for k in ("sx", "sy", "w", "h")):
                            f0 = frames[0]
                            rgba = rgba.crop((int(f0["sx"]), int(f0["sy"]), int(f0["sx"]) + int(f0["w"]), int(f0["sy"]) + int(f0["h"])))
                            cell_cropped = True
                    except Exception:
                        pass
                if not cell_cropped:
                    if akey.endswith((".default", ".body")) and rgba.height >= 800:
                        cw = rgba.width if rgba.width <= 300 else rgba.width // max(1, rgba.width // 150)
                        ch = rgba.height // 8
                        rgba = rgba.crop((0, 0, min(rgba.width, cw), min(rgba.height, ch)))
                    elif rgba.width > 400 and rgba.height <= 400:
                        rgba = rgba.crop((0, 0, min(rgba.width, rgba.height), rgba.height))
                rgba.thumbnail((tile_w - 24, tile_h - 56), Image.Resampling.LANCZOS)
                px = x0 + (tile_w - rgba.width) // 2
                py = y0 + 10 + (tile_h - 56 - rgba.height) // 2
                canvas.alpha_composite(rgba, (px, py))
        except Exception as exc:
            draw.text((x0 + 10, y0 + 40), f"ERR: {exc}", fill=(255, 100, 100, 255))
        tag = "[S] " if info.get("shared") else ""
        label = f"{tag}{akey}"
        if len(label) > 34:
            label = label[:31] + "..."
        draw.text((x0 + 8, y0 + tile_h - 40), label, fill=(215, 225, 240, 255))
        dims_txt = f"{info.get('width', '?')}x{info.get('height', '?')} ({Path(info['path']).name})"
        draw.text((x0 + 8, y0 + tile_h - 24), dims_txt[:34], fill=(150, 168, 192, 255))

    out_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(out_path, format="PNG")
    return out_path


def _load_overrides_doc(path: Path) -> dict[str, Any]:
    if path.is_file():
        data = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            data.setdefault("schemaVersion", 1)
            data.setdefault("overrides", {})
            return data
    return {"schemaVersion": 1, "enabledTanks": [], "includeShared": False, "overrides": {}}


def update_organized_hashes(
    slug: str,
    *,
    semantic_key: str | None = None,
    enable_override: bool = False,
    tanks_dir: Path | None = None,
    overrides_path: Path | None = None,
) -> dict[str, Any]:
    """Recompute sha256/bytes/dimensions in <slug>/manifest.json and optionally opt-in override."""
    t_root = (tanks_dir or ORGANIZED_TANKS_DIR).resolve()
    tank_dir = (t_root / slug).resolve()
    mpath = tank_dir / "manifest.json"
    if not mpath.is_file():
        raise FileNotFoundError(f"Organized manifest not found for {slug}: {mpath}")
    manifest = _load_json(mpath)
    assets = manifest.get("assets") or {}
    targets = [semantic_key] if semantic_key else [k for k, v in assets.items() if not v.get("shared")]
    updated: list[str] = []

    ov_path = overrides_path or (t_root / "overrides.json")
    ov_doc = _load_overrides_doc(ov_path)
    tank_ov = ov_doc.setdefault("overrides", {}).setdefault(slug, {}) if enable_override else None

    for key in targets:
        if key not in assets:
            raise KeyError(f"Unknown semanticKey {key!r} for tank {slug}")
        entry = assets[key]
        fpath = (tank_dir / entry["path"]).resolve()
        if not fpath.is_file():
            raise FileNotFoundError(f"Missing organized asset file: {fpath}")
        new_sha = sha256_file(fpath)
        new_bytes = int(fpath.stat().st_size)
        entry["sha256"] = new_sha
        entry["bytes"] = new_bytes
        if fpath.suffix.lower() in IMAGE_EXTS:
            dims = image_dimensions(fpath)
            if dims is None:
                raise ValueError(f"Invalid image file: {fpath}")
            entry["width"], entry["height"] = dims
        if enable_override:
            is_changed = new_sha != entry.get("originalSha256")
            entry["overrideEnabled"] = True
            if is_changed:
                entry["artworkOverride"] = True
            tank_ov[key] = {"enabled": True, "artworkOverride": bool(is_changed)}
        updated.append(key)

    mpath.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    if enable_override:
        ov_path.parent.mkdir(parents=True, exist_ok=True)
        ov_path.write_text(json.dumps(ov_doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return {"slug": slug, "updatedKeys": updated, "overrideEnabled": enable_override}


def revert_organized_asset(
    slug: str,
    *,
    semantic_key: str | None = None,
    tanks_dir: Path | None = None,
    overrides_path: Path | None = None,
) -> dict[str, Any]:
    """Restore original file bytes from legacy sourceUrl and disable overrides cleanly."""
    t_root = (tanks_dir or ORGANIZED_TANKS_DIR).resolve()
    tank_dir = (t_root / slug).resolve()
    mpath = tank_dir / "manifest.json"
    if not mpath.is_file():
        raise FileNotFoundError(f"Organized manifest not found for {slug}: {mpath}")
    manifest = _load_json(mpath)
    assets = manifest.get("assets") or {}
    targets = [semantic_key] if semantic_key else [
        k for k, v in assets.items()
        if not v.get("shared") and (v.get("overrideEnabled") or v.get("artworkOverride") or v.get("sha256") != v.get("originalSha256"))
    ]
    reverted: list[str] = []

    ov_path = overrides_path or (t_root / "overrides.json")
    ov_doc = _load_overrides_doc(ov_path) if ov_path.is_file() else None

    for key in targets:
        if key not in assets:
            raise KeyError(f"Unknown semanticKey {key!r} for tank {slug}")
        entry = assets[key]
        if not entry.get("shared") and entry.get("sourceUrl"):
            legacy_src = url_to_disk(entry["sourceUrl"])
            if legacy_src is None or not legacy_src.is_file():
                raise FileNotFoundError(f"Legacy source missing for {slug}.{key}: {entry['sourceUrl']}")
            dst = (tank_dir / entry["path"]).resolve()
            shutil.copy2(legacy_src, dst)
            entry["sha256"] = sha256_file(dst)
            entry["bytes"] = int(dst.stat().st_size)
            if dst.suffix.lower() in IMAGE_EXTS:
                dims = image_dimensions(dst)
                if dims:
                    entry["width"], entry["height"] = dims
        entry["overrideEnabled"] = False
        entry.pop("artworkOverride", None)
        if ov_doc is not None and slug in ov_doc.get("overrides", {}):
            ov_doc["overrides"][slug].pop(key, None)
            if not ov_doc["overrides"][slug]:
                ov_doc["overrides"].pop(slug, None)
        reverted.append(key)

    mpath.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    if ov_doc is not None:
        if semantic_key is None and slug in (ov_doc.get("enabledTanks") or ()):
            ov_doc["enabledTanks"] = [s for s in ov_doc["enabledTanks"] if s != slug]
        ov_path.write_text(json.dumps(ov_doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return {"slug": slug, "revertedKeys": reverted}
