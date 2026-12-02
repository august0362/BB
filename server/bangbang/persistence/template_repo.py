"""Read the existing client tables without substituting provisional V1 values.

SkillData and BulletExhibitTableData call HashMap.put in XML order, so the final
SkillTemplate/BulletExhibit entry for an ID wins. Other ambiguous tables need a verified parser policy;
in particular, this module does not guess how duplicate Effect IDs execute.
Missing fields remain absent. Consumers must not silently invent a stat/skill.
"""
from __future__ import annotations

from functools import lru_cache
import json
from bangbang.persistence.storage import template_rows, database_path

_OVERLAY_KEYS = {
    'GuildSkillTemplate_table.xml': ('nGuildSkillId', 'nLevel'),
    'SkillTemplate_table.xml': ('nId',),
    'BuffTemplate_table.xml': ('nBuffId',),
    'SceneItem_Templet.xml': ('nItemId',),
    'PropsTemplate_table.xml': ('nTemplateId',),
}
_OVERLAY_FILES = ('supplementary_skills.json', 'map_buffs_v1.json')


@lru_cache(maxsize=4)
def _load_overlay_json(name: str) -> dict:
    from bangbang.application.paths import GAMEPLAY_DATA_DIR
    return json.loads((GAMEPLAY_DATA_DIR / name).read_text(encoding='utf-8'))


def _merge_m10a_overlays(filename: str, rows: tuple[dict[str, str], ...]) -> tuple[dict[str, str], ...]:
    """Apply read-only in-memory M10A Balance V1 additions without mutating SQLite."""
    key_fields = _OVERLAY_KEYS.get(filename)
    if key_fields is None:
        return rows
    additions = []
    for name in _OVERLAY_FILES:
        entries = _load_overlay_json(name).get('template_overlays', {}).get(filename)
        if entries:
            additions.extend(entries)
    if not additions:
        return rows
    result = [dict(row) for row in rows]
    existing = {tuple(row.get(k) for k in key_fields) for row in result}
    for entry in additions:
        row = {k: str(v) for k, v in entry.items() if v is not None}
        key = tuple(row.get(k) for k in key_fields)
        if key not in existing:
            result.append(row)
            existing.add(key)
    return tuple(result)


class _TableRows(tuple):
    """Indexes belong to this loaded table, so clearing _rows drops them too."""
    def __init__(self, rows):
        self.indexes = {}

    def candidates(self, keys):
        if not keys:
            return self
        field, value = keys[0]
        if field not in self.indexes:
            index = {}
            for row in self:
                index.setdefault(row.get(field), []).append(row)
            self.indexes[field] = index
        return self.indexes[field].get(str(value), ())


@lru_cache(maxsize=32)
def _rows(filename: str, database: str) -> tuple[dict[str, str], ...]:
    from bangbang.gameplay.modes.world_boss.data import merge_rows
    merged = merge_rows(filename, template_rows(filename))
    return _TableRows(_merge_m10a_overlays(filename, merged))


def table_rows_merged(filename: str) -> tuple[dict[str, str], ...]:
    """Return read-only cached rows including World Boss and M10A in-memory overlays."""
    return _rows(filename, str(database_path()))


def preload():
    """Read static combat tables before accepting players, not on first hit."""
    for name in _OVERLAY_FILES:
        _load_overlay_json(name)
    database = str(database_path())
    # World Boss NPCs spawn after the native introduction. Warm their three
    # static tables here, before accepting sockets, rather than opening SQLite
    # for the first spawn/fireball inside a live combat tick.
    for table in ('TankBase', 'TankUp', 'TankStrengthen', 'Skill', 'Effect', 'Buff',
                  'GuildSkill', 'Props', 'AINpc', 'AINpcArms', 'AINpcLevel'):
        _rows(table + 'Template_table.xml', database)
    _rows('SceneItem_Templet.xml', database)


@lru_cache(maxsize=4096)
def _matching_row(filename: str, database: str, keys: tuple) -> dict:
    matches = [row for row in _rows(filename,database).candidates(keys)
               if all(row.get(key) == str(value) for key, value in keys)]
    if not matches:
        raise ValueError(f"Missing battle template {filename}: {keys}")
    if len(matches) > 1 and filename not in ("SkillTemplate_table.xml", "BulletExhibit_table.xml"):
        raise ValueError(f"Ambiguous battle template {filename}: {keys}; "
                         "duplicate handling has not been verified")
    # BulletExhibitTableData.parseData likewise uses HashMap.put in XML order.
    # Return a copy so a live buff or caller cannot mutate cached source data.
    # A private dict supports a C-level copy instead of reconstructing every
    # field from a tuple on every buff/stat lookup. It is never returned by
    # table_row or exposed to mutable game state. Same cache keys/lifetime.
    return dict(matches[-1])


def table_row(filename: str, **keys: int) -> dict[str, str]:
    return _matching_row(filename,str(database_path()),tuple(sorted(keys.items()))).copy()


def table_row_ro(filename: str, **keys: int) -> dict[str, str]:
    """Read-only cached template row; callers MUST NOT mutate the returned dict."""
    return _matching_row(filename,str(database_path()),tuple(sorted(keys.items())))


def buff_row_ro(template: int) -> dict[str, str]:
    """Read-only fast lookup for BuffTemplate_table.xml; callers MUST NOT mutate."""
    return _matching_row('BuffTemplate_table.xml',str(database_path()),(('nBuffId',template),))


def active_buff_effect_types(templates):
    """Static template lookup only; callers still filter live owner/expiry.

    Resolve the database once per scan, not once per active buff. Do not cache
    active sets or permanently pin a training database into a gameplay server.
    Clearing _matching_row invalidates these reads exactly like table_row.
    """
    if not templates:
        return set()
    database = str(database_path())
    return {int(_matching_row('BuffTemplate_table.xml',database,(('nBuffId',template),))['nEffectType'])
            for template in templates}


def tank_stats(tank_id, level, strength=0):
    stats = table_row('TankUpTemplate_table.xml', nTankId=tank_id, nLevel=level)
    if strength:
        row = table_row('TankStrengthenTemplate_table.xml', nTankId=tank_id,
                        nTankLevel=level, nLevel=strength)
        # TankInstanceTool adds the current strengthening row, not all prior rows.
        for stat, bonus in (('iHp','nHpValue'),('iAttack','nAttackValue'),('iEgAtk','nAttackValue')):
            stats[stat] = str(int(stats.get(stat,0)) + int(row.get(bonus,0)))
    return stats
