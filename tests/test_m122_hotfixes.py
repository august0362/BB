"""M12.2 regression tests for Songoku tuning, surrender rules, and map collision."""
from __future__ import annotations

import json
import math
from pathlib import Path
import shutil
import sqlite3
import struct
import sys

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "server"))

from bangbang.engine.geometry import BattleMap
from bangbang.engine.headless import HeadlessMatchConfig, SimulationWorld
from bangbang.gameplay.tanks.songoku_data import FORMS
from bangbang.network.ws_bridge import NativeGuard, WebSocketError
from bangbang.persistence import storage
from bangbang.services.multiplayer_battle import BattleService
from bangbang.services.room_service import RoomHub

PVP_MAP_IDS = (1, 4, 7, 9, 10, 12, 14, 17, 18, 19, 20, 21, 30, 34, 35, 36, 37, 40, 50, 70, 169, 170)


@pytest.fixture(scope="module", autouse=True)
def isolated_db(tmp_path_factory):
    database = tmp_path_factory.mktemp("m122") / "bangbang.sqlite3"
    shutil.copy2(ROOT / "data/bangbang.sqlite3", database)
    with pytest.MonkeyPatch.context() as patch:
        patch.setenv("BB_DATABASE", str(database))
        storage._resolved_database.cache_clear()
        yield database
        storage.close_cached_connections()
        storage._resolved_database.cache_clear()


def _goku_match(map_id=7, size=1):
    world = SimulationWorld()
    world.reset(HeadlessMatchConfig(
        map_id=map_id, team_size=size, camp1_tanks=(10000042,),
        camp2_tanks=(10000019,) * size, bot_attacks=False, disable_map_buffs=True,
    ), seed=202)
    return world


def test_battle_entry_uses_locked_tank_and_retains_the_garage_primary():
    from bangbang.services import prebattle_selection

    primary = dict(uuid="garage", tank_id=10000064, level=6, external_id=10608)
    songoku = dict(uuid="match", tank_id=10000042, level=5, external_id=273)
    records = [primary, songoku]
    state = dict(selected_tank_uuid=primary["uuid"], tank_id=primary["tank_id"],
                 room=dict(room_id=101, room_type=2))
    prebattle_selection.begin(state, records)
    selected = prebattle_selection.select(state, struct.pack("<IIIB", 101, 10000042, 0, 2),
                                          records, {10000042, 10000064})
    assert selected is songoku

    # A reconnect/loading step can start with the primary still in the state.
    prebattle_selection.use_tank(state, primary)
    assert prebattle_selection.tank_for_battle(state, records) is songoku
    assert (state["tank_id"], state["tank_level"], state["tank_ext"]) == (10000042, 5, 273)
    assert state["selected_tank_uuid"] == primary["uuid"]
    prebattle_selection.restore_primary(state, records)
    assert (state["tank_id"], state["tank_ext"]) == (10000064, 10608)


def test_songoku_e_hybrid_target_and_ground_teleport():
    world = _goku_match(7, 1)
    player, enemy = world.arena.player, world.arena.bot
    now = world.clock.now
    player.position = (540, 540)
    enemy.position = (900, 540)
    enemy_hp_before = enemy.hp

    # Reject self-targeting
    assert player.cast(1, player.position, player.position, player.id, now) == []

    # Ground teleport clamps >432 to 432 and lands safely without hitting enemy
    assert player.cast(1, player.position, (1200, 540), 0, now)
    world.arena.tick(now + 600)
    assert math.isclose(math.dist((540, 540), player.position), 432, abs_tol=2)
    assert world.arena.geometry.can_walk_to(player.position)
    assert enemy.hp == enemy_hp_before
    assert not enemy.has_buff(316213, now + 600)

    # Clear cooldown and verify ground teleport never places tank inside a wall
    now2 = world.clock.advance(7000)
    player.position = (360, 260)
    assert player.cast(1, player.position, (120, 120), 0, now2)
    world.arena.tick(now2 + 600)
    assert world.arena.geometry.can_walk_to(player.position)
    assert world.arena.geometry.in_playable_region(player.position)

    # Targeted enemy teleport deals 200% EATK and 1s stun
    now3 = world.clock.advance(7000)
    player.position = (540, 540)
    enemy.position = (740, 540)
    hp_before = enemy.hp
    assert player.cast(1, player.position, enemy.position, enemy.id, now3)
    world.arena.tick(now3 + 600)
    assert enemy.hp < hp_before
    assert enemy.has_buff(316213, now3 + 600)


def test_songoku_e_falls_back_to_ground_when_the_target_is_out_of_range():
    world = _goku_match()
    arena = world.arena
    player, enemy = arena.player, arena.bot
    now = world.clock.advance(1000)
    player.position, enemy.position = (540, 540), (990, 540)
    old_hp = enemy.hp
    cast = struct.pack("<IIBhh", arena.scene_id, enemy.id, 1, 960, 540)
    assert player.handle(503, cast)
    arena.tick(now + 600)
    assert player.position == (960, 540)
    assert enemy.hp == old_hp


def test_songoku_e_still_lands_when_the_target_is_lost_during_windup():
    world = _goku_match()
    arena = world.arena
    player, enemy = arena.player, arena.bot
    now = world.clock.advance(1000)
    player.position, enemy.position = (540, 540), (800, 540)
    assert player.cast(1, player.position, enemy.position, enemy.id, now)
    old_hp = enemy.hp
    enemy.position = (1030, 540)
    arena.tick(now + 600)
    assert player.position == (800, 540)
    assert enemy.hp == old_hp


def test_songoku_space_pierces_walls_and_damages_only_during_its_stage_duration():
    # Map 12 has wall blocks across the middle; beam must not be truncated by walls
    world = _goku_match(12, 3)
    player = world.arena.player
    # SSJ1 at 15s and SSJ2 at 35s (450ms charge, 1200ms beam).
    now = world.clock.set(world.arena.pk["intro_until"] + 15_000)
    assert player.cast(10, player.position, player.position, 0, now)
    now = world.clock.advance(20_000)
    assert player.cast(10, player.position, player.position, 0, now)
    assert player.stage == 2

    player.position = (900, 620)
    opponents = [a for a in world.arena.actors.values() if a.camp == 2 and not a.info.get("npc_template")]
    # Place opp0 beyond a wall (y=600 terrain rect at x=1128..1440) inside 576 beam range
    opponents[0].position = (1300, 620)
    opponents[1].position = (1300, 900)  # outside beam initially
    opponents[2].position = (1300, 950)
    hp0 = opponents[0].hp
    hp1 = opponents[1].hp
    hp2 = opponents[2].hp

    # Also test Map boundary clipping rather than wall clipping
    start, dest = player._beam_line(player.position, (1300, 620), 2, now)
    assert math.dist(start, dest) >= 570

    assert player.cast(2, player.position, (1300, 620), 0, now)
    world.arena.tick(now + 449)
    assert opponents[0].hp == hp0  # SSJ2 charges for 450ms
    world.arena.tick(now + 450)
    assert opponents[0].hp < hp0  # Hit even behind/inside wall corridor!
    hp0_after = opponents[0].hp

    world.arena.tick(now + 450 + 800)
    assert opponents[0].hp < hp0_after
    assert opponents[1].hp == hp1

    # At +900ms the tank enters the beam. The following pulse is at +1000ms.
    opponents[1].position = (1260, 620)
    world.arena.tick(now + 450 + 900)
    assert opponents[1].hp == hp1
    world.arena.tick(now + 450 + 1000)
    assert opponents[1].hp < hp1
    final_hp = [enemy.hp for enemy in opponents]

    # opp2 enters AFTER 1200ms sustained beam ends -> no damage
    opponents[2].position = (1260, 620)
    world.arena.tick(now + 450 + 1250)
    assert [enemy.hp for enemy in opponents] == final_hp
    assert opponents[2].hp == hp2


def test_songoku_forms_table_matches_m122_thresholds():
    assert [(f[0], f[1], f[7], f[8]) for f in FORMS] == [
        (0, 1, 650, 800),
        (15, 2, 550, 1000),
        (35, 4, 450, 1200),
        (60, 6, 350, 1400),
        (90, 8, 250, 1600),
    ]
    from bangbang.engine.combat_math import D
    assert (FORMS[4][2], FORMS[4][3], FORMS[4][4]) == (176, 706, D("4.45"))

    # SSJ4 beam geometry reaches 706 range and 176 width on open field
    world = _goku_match(7, 3)
    player = world.arena.player
    begin = world.arena.pk["begin"]
    for sec in (15_000, 35_000, 60_000, 90_000):
        t = world.clock.set(begin + sec)
        world.arena.tick(t)
        assert player.cast(10, player.position, player.position, 0, t)
    assert player.stage == 4
    now = world.clock.advance(2_000)
    player.position, player.motion = (300, 540), None
    opponents = [a for a in world.arena.actors.values() if a.camp == 2 and not a.info.get("npc_template")]
    # Muzzle distance defaults to 31 -> beam start=(331,540), end=(1037,540)
    # Opp0 at (1020, 540+86) is at dx=689 (beyond old 672, inside new 706) & dy=86 (beyond old 84, inside new 88)
    opponents[0].position, opponents[0].motion = (1020, 540 + 86), None
    opponents[1].position, opponents[1].motion = (1020, 540 + 96), None  # outside half-width 88
    opponents[2].position, opponents[2].motion = (1080, 540), None       # beyond muzzle+706=1037
    hp0, hp1, hp2 = opponents[0].hp, opponents[1].hp, opponents[2].hp
    assert player.cast(2, player.position, (1064, 540), 0, now)
    world.arena.tick(now + 250)
    assert opponents[0].hp < hp0
    assert opponents[1].hp == hp1
    assert opponents[2].hp == hp2


def test_surrender_bridge_validation_and_multiplayer_voting(isolated_db):
    session = NativeGuard("game", None)
    session.bound_profile = 1
    session._validate_m3(512, struct.pack("<I", 42))
    session._validate_m3(512, struct.pack("<IB", 42, 1))
    session._validate_m3(512, struct.pack("<IB", 42, 0))
    with pytest.raises((ValueError, WebSocketError)):
        session._validate_m3(512, struct.pack("<IB", 42, 2))
    with pytest.raises((ValueError, WebSocketError)):
        session._validate_m3(512, struct.pack("<IB", 0, 1))

    # Build a 2-human team + opponent multiplayer battle via RoomHub + BattleService
    hub = RoomHub()
    svc = BattleService()
    def make_state(pid, name, camp):
        return {
            "char_id": pid, "char_uuid": f"u{pid}", "name": name, "level": 30, "sex": 1,
            "vip_level": 0, "avatar": 0, "decorate_id": 0, "military_star": 0,
            "elo": 1000, "elo_section": 1, "pre_elo_section": 1, "booster_attack": 0,
            "tank_id": 10000042, "tank_level": 5, "tank_strength": 0, "tank_ext": 273,
            "halo_id": 0, "skin_frame_type": 0, "room": {"camp": camp}, "battle": None,
        }

    s101 = make_state(910101, "Goku1", 1)
    s102 = make_state(910102, "Goku2", 1)
    s201 = make_state(910201, "BotOpp", 2)
    conn = sqlite3.connect(str(isolated_db))
    for pid, st in ((910101, s101), (910102, s102), (910201, s201)):
        conn.execute("INSERT OR REPLACE INTO worlds(profile_id, state, arena, updated_ms) VALUES(?,?,NULL,0)",
                     (pid, json.dumps(st)))
    conn.commit()
    conn.close()

    def pub(name):
        return {"name": name, "level": 30, "avatar_id": 0, "tank_id": 10000042, "tank_level": 5, "external_id": 273}
    g101 = hub.register(910101, pub("Goku1"), {"state": s101, "player_brief": b"1" * 45, "other_brief": b"1" * 50})
    g102 = hub.register(910102, pub("Goku2"), {"state": s102, "player_brief": b"2" * 45, "other_brief": b"2" * 50})
    g201 = hub.register(910201, pub("BotOpp"), {"state": s201, "player_brief": b"3" * 45, "other_brief": b"3" * 50})
    created = hub.create(910101, g101, {"mode": 3, "map_id": 19, "name": "M122Surrender"})
    code = created["code"]
    hub.join(910102, g102, code, camp=1)
    hub.join(910201, g201, code, camp=2)
    for pid, gid in ((910102, g102), (910201, g201), (910101, g101)):
        hub.command(pid, gid, {"v": 1, "request_id": f"r-{pid}", "action": "ready", "ready": True})
    hub.begin_selection(910101, g101)
    for pid, gid in ((910101, g101), (910102, g102), (910201, g201)):
        hub.lock(pid, gid)
    claim = hub.claim_selection_starts()[0]
    room_id = claim["room_id"]
    room_data = hub.start_battle(room_id, claim["claim_id"])
    scene_id = int(room_data.get("scene_id") or room_id)
    room_cfg = dict(room_data["config"])
    room_cfg.update(owner_id=910101, scene_id=scene_id, members=room_data["members"], ranked=True)
    human_states = {910101: s101, 910102: s102, 910201: s201}
    s101["multiplayer_object_id"], s102["multiplayer_object_id"], s201["multiplayer_object_id"] = 1, 2, 3

    try:
        svc.start(room_id, room_cfg, human_states, [])
        for pid in (910101, 910102, 910201):
            svc.loaded(pid, 100)
            svc.entry(pid)

        def ping(scene, kind=2, x=250, y=300):
            return struct.pack('<IBHH', scene, kind, x, y)

        session._validate_m3(620, ping(scene_id))
        for invalid in (ping(0), ping(scene_id, 5), ping(scene_id)[:-1]):
            with pytest.raises(ValueError):
                session._validate_m3(620, invalid)
        for payload in (ping(scene_id + 1), ping(scene_id, x=65535), ping(scene_id), ping(scene_id, 3)):
            svc.handle(910101, 620, payload)
        expected_ping = struct.pack('<IIBHH', scene_id, 1, 2, 250, 300)
        for pid in (910101, 910102):
            assert [body for mid, body in svc.drain_presented(pid) if mid == 1780] == [expected_ping]
        assert not any(mid == 1780 for mid, _ in svc.drain_presented(910201))

        # 1 human on 2-human team voting Yes must NOT unilaterally forfeit
        svc.surrender(910101, scene_id, 1)
        assert not svc.status(910101)["finished"]
        with pytest.raises(ValueError):
            svc.surrender(910101, scene_id, 1)  # Duplicate vote rejected

        # Teammate 910102 votes No -> vote fails (1/2) & starts 60s cooldown
        svc.surrender(910102, scene_id, 0)
        assert not svc.status(910101)["finished"]
        with pytest.raises(ValueError):
            svc.surrender(910101, scene_id, 1)  # Cooldown active

        # Ranked leave by 910101 when 910102 is still active must NOT forfeit 910102's match
        svc.leave(910101, forfeit=True)
        assert not svc.status(910102)["finished"]

        # Now 910102 is the sole active human on camp 1 -> surrender settles immediately
        svc.surrender(910102, scene_id, 1)
        assert svc.status(910102)["finished"]
    finally:
        svc.close()
        hub.unregister(910101, g101)
        hub.unregister(910102, g102)
        hub.unregister(910201, g201)


def test_all_pvp_maps_spawns_and_map12_map18_collision():
    for map_id in PVP_MAP_IDS:
        gm = BattleMap(map_id)
        for key in ("spawns", "respawns"):
            for camp, points in gm.data[key].items():
                for idx in range(len(points)):
                    pt = gm.spawn(camp, idx, respawn=(key == "respawns"))
                    assert gm.can_walk_to(pt), f"Map {map_id} {key}[{camp}][{idx}]={pt} blocked"
                    has_step = any(gm.can_walk_step(pt, (pt[0] + dx, pt[1] + dy))
                                   for dx, dy in ((24, 0), (-24, 0), (0, 24), (0, -24)))
                    assert has_step, f"Map {map_id} {key}[{camp}][{idx}]={pt} has no 24px exit"

    gm12 = BattleMap(12)
    assert len(gm12._overlay_walls) == 48
    assert not gm12.can_walk_to((84, 1260))  # Previously trapped DB spawn is now correctly wall-blocked
    gm12.remove_objects(())
    assert len(gm12._overlay_walls) == 48
    assert not gm12.can_walk_to((84, 1260))

    gm18 = BattleMap(18)
    assert not gm18.in_playable_region((1980, 1092))  # 4-cell trapped strip sealed
    assert gm18.can_walk_to((1932, 1188))  # Nearby open ground unaffected

    # Test deep-wall recovery helper & blink water-safe landing
    recovered = gm12.nearest_walkable_position((84, 1260))
    assert recovered is not None
    assert gm12.can_walk_to(recovered)
    assert any(gm12.can_walk_step(recovered, (recovered[0] + dx, recovered[1] + dy))
               for dx, dy in ((24, 0), (-24, 0), (0, 24), (0, -24)))


def test_songoku_r_ki_burst_while_waiting_for_evolution():
    from bangbang.gameplay.tanks.songoku_data import BURST, EVOLUTION, KI_BURST_COOLDOWN, KI_BURST_RADIUS
    from bangbang.services import tank_studio

    world = _goku_match(7, 3)
    player = world.arena.player
    begin = world.arena.pk["begin"]
    now = world.clock.set(begin + 2_000)
    player.position = (600, 540)
    opponents = [a for a in world.arena.actors.values() if a.camp == 2 and not a.info.get("npc_template")]
    in_range, cc_immune, out_of_range = opponents[0], opponents[1], opponents[2]
    in_range.position = (680, 540)  # distance 80 <= 168
    cc_immune.position = (600, 620)  # distance 80 <= 168, CC immune
    out_of_range.position = (900, 540)  # distance 300 > 168
    cc_immune.cc_immune = lambda _now: True
    hp_in, hp_cc, hp_out = in_range.hp, cc_immune.hp, out_of_range.hp

    # Before 15s the circular burst damages both enemies, but only moves the one without CC immunity.
    assert player.r_action(now) == (BURST, 0)
    assert not player.skill_sealed(10, now)
    packets = player.cast(10, player.position, player.position, 0, now)
    assert packets
    assert player.stage == 0
    assert player.burst_cooldown_until == now + KI_BURST_COOLDOWN
    wire_burst = struct.pack("<IIIhhhhBB", player.id, 0, BURST, 600, 540, 600, 540, 0, 1)
    assert any(code == 1564 and wire_burst in data for code, data in packets)
    assert player.cast(10, player.position, player.position, 0, now + KI_BURST_COOLDOWN - 1) == []

    world.arena.tick(now + 200)
    assert in_range.hp < hp_in
    assert cc_immune.hp < hp_cc
    assert out_of_range.hp == hp_out
    assert in_range.position_at(now + 200)[0] > 760
    assert math.dist(cc_immune.position_at(now + 200), (600, 620)) < 1
    assert math.dist(out_of_range.position_at(now + 200), (900, 540)) < 1
    assert world.arena.geometry.can_walk_to(in_range.position_at(now + 200))
    assert not in_range.has_buff(316213, now + 200)

    # When 15s threshold arrives mid burst-CD, update() switches R to ready Saiyan Evolution
    now_evolve = world.clock.set(begin + 15_000)
    # Force active burst CD across evolution threshold
    player.burst_cooldown_until = now_evolve + 3_000
    tick_packets = world.arena.tick(now_evolve)
    assert any(code == 1572 and struct.unpack_from("<IBbQ", data)[0] == EVOLUTION for code, data in tick_packets)
    assert player.r_action(now_evolve)[0] == EVOLUTION
    assert player.cast(10, player.position, player.position, 0, now_evolve)
    assert player.stage == 1
    assert player.r_action(now_evolve)[0] == BURST

    # Advance to SSJ4 -> R stays unlocked as Ki Burst (316402)
    for sec in (35_000, 60_000, 90_000):
        t = world.clock.set(begin + sec)
        world.arena.tick(t)
        assert player.cast(10, player.position, player.position, 0, t)
    assert player.stage == 4
    after_ssj4 = world.clock.advance(2_000)
    assert player.r_action(after_ssj4)[0] == BURST
    assert player.cast(10, player.position, player.position, 0, after_ssj4)

    # Tank Studio practice session exposes R as unsealed Ki Burst (316402, 5000ms CD) at spawn
    mgr = tank_studio.TankStudioPracticeManager()
    studio_snap = mgr.create_session(10000042)
    try:
        r_slot = next(s for s in studio_snap["player"]["slots"] if s["slot"] == 10)
        assert r_slot["skillId"] == BURST
        assert r_slot["sealed"] is False
        assert r_slot["cooldownMs"] == KI_BURST_COOLDOWN
        assert r_slot["range"] == KI_BURST_RADIUS
    finally:
        mgr.close_session(studio_snap["sessionId"])


def test_songoku_burst_stuns_at_wall_contact_and_scales_by_form():
    from bangbang.gameplay.tanks.songoku_data import BURST, kit_payload

    radii = [stage["burstRadius"] for stage in kit_payload()["stages"]]
    assert radii == [168, 192, 216, 240, 264]
    for stage in (0, 4):
        world = _goku_match(7, 1)
        player, enemy = world.arena.player, world.arena.bot
        now = world.clock.set(world.arena.pk["begin"] + 2000)
        player.info["songoku_stage"] = stage
        player.position = (600, 540)
        enemy.position = (820, 540)
        hp = enemy.hp
        assert player.r_action(now)[0] == BURST
        player.cast(10, player.position, player.position, 0, now)
        assert (enemy.hp < hp) == (stage == 4)

    world = _goku_match(7, 1)
    player, enemy = world.arena.player, world.arena.bot
    now = world.clock.set(world.arena.pk["begin"] + 2000)
    # Two clear poses beside a wall on Việt Dã. The outward push is clipped.
    player.position, enemy.position = (468, 264), (408, 264)
    original_hp = enemy.hp
    assert world.arena.geometry.can_walk_to(enemy.position)
    player.cast(10, player.position, player.position, 0, now)
    assert enemy.hp < original_hp
    assert not enemy.has_buff(316213, now)
    landing, end = enemy.motion[1], enemy.motion[3]
    assert landing == (396, 264)
    world.arena.tick(end)
    assert enemy.has_buff(316213, end)
    assert enemy.blocked("attack", end)
    assert not enemy.has_buff(316213, end + 800)
