"""Fresh-start character & admin loadout builder for Bang Bang VIE builds."""
from __future__ import annotations

from copy import deepcopy
import json
import os
from pathlib import Path
import time
import uuid

from bangbang.persistence import storage
from bangbang.persistence.roster_policy import is_retired_tank, resolve_active_tank_record
from bangbang.persistence.storage_import import GARAGE_FIELDS, tank_instance_payload
from bangbang.services import mail_rewards, starter_appearance


def load_active_profile(db) -> dict | None:
    """Return active starter profile dict from SQLite settings or env JSON, or None for legacy/dev."""
    row = db.execute("SELECT value FROM settings WHERE name='starter_profile_v1'").fetchone()
    if row is not None:
        try:
            data = json.loads(row[0])
            if isinstance(data, dict) and data.get('mode'):
                return data
        except (TypeError, ValueError):
            pass
    env_path = os.environ.get('BB_STARTER_PROFILE', '').strip()
    if env_path:
        path = Path(env_path)
        if path.is_file():
            try:
                data = json.loads(path.read_text(encoding='utf-8'))
                if isinstance(data, dict) and data.get('mode'):
                    return data
            except (OSError, ValueError):
                pass
    return None


def _skin_item_record(template_id: int, slot: int, now: int) -> dict:
    from bangbang.services import inventory_service as inventory
    item = dict.fromkeys(inventory.FIELDS, 0)
    item.update(
        uuid='skin-' + uuid.uuid4().hex,
        template_id=int(template_id),
        count=1,
        slot_no=int(slot),
        create_time=now,
        ext_flag=1,
        level=0,
    )
    return item


def build_fresh_character_data(
    db,
    ident: int,
    username: str,
    profile_cfg: dict,
    seed: dict,
    *,
    is_admin: bool = False,
) -> tuple[dict, list[dict], list[dict], list[int]]:
    """Build (world_state, garage_tanks, skin_items, currency) for a fresh player or admin."""
    from bangbang.services.bot_setup_service import AI_TANKS
    from bangbang.services.tank_skins import base_external

    now = int(time.time())
    catalog = mail_rewards.catalog(db)
    levels = {
        (int(r['nTankId']), int(r['nLevel']))
        for r in mail_rewards.rows(db, 'TankUpTemplate_table.xml')
        if r.get('nTankId') and r.get('nLevel')
    }

    admin_cfg = profile_cfg.get('admin_account') or {}
    if is_admin:
        player_level = int(admin_cfg.get('level', 36))
        currency = [int(x) for x in (admin_cfg.get('currency') or [1_000_000, 10_000_000, 1_000_000, 0, 0, 0])]
        target_tank_level = int(admin_cfg.get('unlock_all_tanks_level', 6))
        unlock_all_tanks = True
    else:
        player_level = int(profile_cfg.get('player_level', 1))
        currency = [int(x) for x in (profile_cfg.get('currency') or [0, 5000, 2000, 0, 0, 0])]
        target_tank_level = 1
        unlock_all_tanks = bool(profile_cfg.get('unlock_all_active_tanks_lv1', True))

    if len(currency) < 6:
        currency = (currency + [0] * 6)[:6]

    if unlock_all_tanks:
        tank_ids = [
            int(tid)
            for tid in AI_TANKS
            if not is_retired_tank(tid) and tid not in storage.DEFERRED_TANKS and (tid, 1) in levels
        ]
    else:
        configured = [int(tid) for tid in (profile_cfg.get('starter_tank_ids') or [10000019])]
        tank_ids = [
            tid for tid in configured
            if not is_retired_tank(tid) and tid not in storage.DEFERRED_TANKS and (tid, 1) in levels
        ]
        if not tank_ids:
            tank_ids = [10000019]

    records: list[dict] = []
    for tid in tank_ids:
        lvl = target_tank_level
        while lvl > 1 and (tid, lvl) not in levels:
            lvl -= 1
        tank = {field: '' if fmt == 's' else 0 for field, fmt in GARAGE_FIELDS}
        tank.update(
            uuid=f'char-{ident}-tank-{tid}',
            tank_id=int(tid),
            level=int(lvl),
            cont_type=0,
            own_time=now,
        )
        tank['external_id'] = int(base_external(tank, db))
        tank_instance_payload(tank)
        records.append(tank)

    state = deepcopy(seed['state'])
    state.update(
        char_id=ident,
        char_uuid=f'multiplayer-char-{ident}',
        name=username,
        level=player_level,
        exp=0,
        room=None,
        battle=None,
        avatar=starter_appearance.ASH,
        decorate_id=0,
        crystal_build={},
        military_build={},
        military_star=0,
        guild_build={},
        booster_build={},
        booster_attack=0,
    )

    selected = resolve_active_tank_record(state, records) or records[0]
    for r in records:
        r['ext_flag'] = (int(r.get('ext_flag', 0)) & ~2) | (2 if r is selected else 0)
    state['selected_tank_uuid'] = selected['uuid']
    state['tank_id'] = int(selected['tank_id'])
    state['tank_level'] = int(selected.get('level', 1))
    state['tank_strength'] = int(selected.get('stth_level', 0))
    state['tank_ext'] = int(selected.get('external_id', 0))
    state['halo_id'] = int(selected.get('halo_id', 0))
    state['skin_frame_type'] = int(selected.get('skin_frame_type', 0))

    skin_capacity = int(mail_rewards.CAPACITIES.get(6, 512))
    if is_admin and admin_cfg.get('unlock_all_ready_skins', True):
        skin_ids = [int(r['id']) for r in catalog.values() if r.get('category') == 'skin']
    else:
        allowed_skins = {int(r['id']) for r in catalog.values() if r.get('category') == 'skin'}
        skin_ids = [
            int(sid) for sid in (profile_cfg.get('starter_skin_item_ids') or ())
            if int(sid) in allowed_skins
        ]
    skins = [
        _skin_item_record(sid, idx, now)
        for idx, sid in enumerate(skin_ids[:skin_capacity])
    ]
    return state, records, skins, currency
