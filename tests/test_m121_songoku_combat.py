"""Targeted M12.1 Songoku scenarios on an isolated template database."""
import math
from pathlib import Path
import shutil
import struct
import sys

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "server"))

from bangbang.engine.headless import HeadlessMatchConfig, SimulationWorld
from bangbang.engine.combat_math import D
from bangbang.gameplay.modes.pvp.death_mode import reset_round
from bangbang.gameplay.tanks.songoku_data import KI_TEMPLATES
from bangbang.persistence import storage
from bangbang.persistence.battle_persistence import resume_packets


@pytest.fixture(scope="module", autouse=True)
def isolated_db(tmp_path_factory):
    database = tmp_path_factory.mktemp("songoku") / "bangbang.sqlite3"
    shutil.copy2(ROOT / "data/bangbang.sqlite3", database)
    with pytest.MonkeyPatch.context() as patch:
        patch.setenv("BB_DATABASE", str(database))
        storage._resolved_database.cache_clear()
        yield
        storage.close_cached_connections()
        storage._resolved_database.cache_clear()


def match(map_id=19, size=1):
    world = SimulationWorld()
    world.reset(HeadlessMatchConfig(
        map_id=map_id, team_size=size, camp1_tanks=(10000042,),
        camp2_tanks=(10000019,) * size, bot_attacks=False, disable_map_buffs=True,
    ), seed=151)
    return world


def test_requires_each_time_threshold_and_stops_at_ssj4():
    world = match()
    player = world.arena.player
    pos = player.position_at(world.clock.now)
    begin = world.arena.pk["begin"]
    for elapsed, stage in [(60_000, 1), (180_000, 2), (300_000, 3), (420_000, 4)]:
        assert player.cast(10, pos, pos, 0, begin + elapsed - 1) == []
        assert player.cast(10, pos, pos, 0, begin + elapsed)
        assert player.info["songoku_stage"] == stage
    assert player.cast(10, pos, pos, 0, begin + 900_000) == []


def test_evolution_uses_battle_level_and_survives_checkpoint_and_death():
    world = match(14)
    player = world.arena.player
    pos = player.position_at(world.clock.now)
    now = world.clock.advance(500_000)
    assert not player.cast(10, pos, pos, 0, now)
    player.info["battle_level"] = 16
    assert player.cast(10, pos, pos, 0, now)
    assert player.info["songoku_stage"] == 1
    assert not player.cast(10, pos, pos, 0, now)
    assert player.cast(10, pos, pos, 0, now + 1000)
    player.strip_defenses(now + 1000)
    assert player.info["songoku_stage"] == 2
    assert player.has_buff(316312, now + 1000)
    world.clock.advance(1000)
    snapshot = world.snapshot()
    world.restore_snapshot(snapshot)
    player = world.arena.player
    assert player.info["songoku_stage"] == 2
    assert any(code == 1558 and struct.unpack_from("<II", data) == (player.id, 316312)
               for code, data in resume_packets(world.arena))
    player.commit_hp(0, world.clock.now)
    assert any(code == 1558 and struct.unpack_from("<II", data) == (player.id, 316312)
               for code, data in resume_packets(world.arena))
    player._respawn(world.clock.now + 10_000, player.generation)
    assert player.info["songoku_stage"] == 2
    assert player.has_buff(316312, world.clock.now + 10_000)
    assert match().arena.player.info["songoku_stage"] == 0


def test_beam_windup_can_be_interrupted():
    world = match(7)
    player, enemy = world.arena.player, world.arena.bot
    now = world.clock.now
    start = player.position_at(now)
    before = enemy.hp
    assert player.cast(2, start, enemy.position_at(now), enemy.id, now)
    player.interrupt(now + 200)
    assert player.ready is None
    world.arena.tick(now + 650)
    assert enemy.hp == before


def test_teleport_lands_after_six_tenths_and_stuns_enemy():
    world = match(7)
    player, enemy = world.arena.player, world.arena.bot
    now = world.clock.now
    player.position, enemy.position = (372, 540), (552, 540)
    before = enemy.hp
    assert player.cast(1, player.position, enemy.position, enemy.id, now)
    world.arena.tick(now + 599)
    assert enemy.hp == before
    world.arena.tick(now + 600)
    assert enemy.hp < before
    assert enemy.has_buff(316213, now + 600)
    assert not enemy.has_buff(316213, now + 1600)
    assert math.dist(player.position, enemy.position) <= 36


def test_beam_hits_two_targets_once_and_respects_width_and_range():
    world = match(7, 5)
    player = world.arena.player
    now = world.clock.now
    player.position = start = (372, 540)
    opponents = [actor for actor in world.arena.actors.values() if actor.camp == 2 and not actor.info.get("npc_template")]
    for actor, pos in zip(opponents, [(552, 540), (692, 570), (712, 592), (972, 540), (300, 540)]):
        actor.position = pos
    initial = [actor.hp for actor in opponents]
    assert player.cast(2, start, (720, 540), 0, now)
    world.arena.tick(now + 649)
    assert [actor.hp for actor in opponents] == initial
    packets = world.arena.tick(now + 650)
    hits = [actor.hp < before for actor, before in zip(opponents, initial)]
    assert hits == [True, True, False, False, False]
    wire = struct.pack("<IIIhhhhBB", player.id, 0, 316301, 403, 540, 883, 540, 0, 1)
    assert any(code == 1564 and wire in data for code, data in packets)
    after = [actor.hp for actor in opponents]
    world.arena.tick(now + 1150)
    assert [actor.hp for actor in opponents] == after


def test_evolved_ki_blast_contact_matches_visual_width():
    for stage in (0, 4):
        world = match(14)
        player, opponent = world.arena.player, world.arena.bot
        player.position = (1332, 468)
        opponent.position = (1652, 523)
        player.info["battle_level"] = 16
        for _ in range(stage):
            assert player.cast(10, player.position, player.position, 0, world.clock.now)
            world.clock.advance(1000)
        now = world.clock.now
        previous_hp = opponent.hp
        player.cast(0, player.position, (1670, 468), 0, now)
        assert any(args and args[0] == "flight" and args[1][0]["template"] == KI_TEMPLATES[stage]
                   for _, _, _, args in world.arena.pending)
        world.arena.tick(now + 610)
        assert (opponent.hp < previous_hp) is bool(stage)


def test_passive_stacks_in_evolved_form_and_keeps_attack_speed_cap():
    world = match(7, 3)
    player = world.arena.player
    now = world.clock.set(world.arena.pk["begin"] + 60_000)
    player.position = (372, 540)
    opponents = [a for a in world.arena.actors.values() if a.camp == 2 and not a.info.get("npc_template")]
    for opponent in opponents:
        opponent.position = (900, 540)
    assert player.cast(10, player.position, player.position, 0, now)
    for count in range(1, 4):
        opponents[count - 1].position = (552 + count * 24, 540)
        player._aura(now)
        assert player.attr_bonus((10,), now) == D(".2") * count
    player._buff(316131, now)
    player._buff(316132, now)
    assert player.attr_bonus((10,), now) > 1
    assert player.fire_interval(now) == (int(player.stats["iFireInterv"]) + 1) // 2


def test_death_mode_round_reset_keeps_match_clock_and_form():
    world = match(30)
    arena = world.arena
    player = arena.player
    start = arena.pk["match_started_at"] + 3000
    now = world.clock.set(start + 60_000)
    assert player.cast(10, player.position, player.position, 0, now)
    reset_round(arena, now + 5000)
    assert arena.player.stage == 1
    assert arena.player.evolution_requirement_met(start + 180_000)
