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
from bangbang.gameplay.maps import map_objects
from bangbang.gameplay.modifiers import guild_combat
from bangbang.gameplay.modes.pvp.death_mode import reset_round
from bangbang.gameplay.tanks.luffy_data import BASIC_TEMPLATES, FORM_MARKERS, HAKI_BASICS, HAKI_MARKERS
from bangbang.gameplay.tanks.songoku_data import FORM_AURAS, KI_TEMPLATES
from bangbang.persistence import storage
from bangbang.persistence.battle_persistence import resume_packets
from bangbang.ai.legacy.tanks.bot_ai11 import basic_range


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
    for elapsed, stage in [(15_000, 1), (35_000, 2), (60_000, 3), (90_000, 4)]:
        assert not player.evolution_requirement_met(begin + elapsed - 1)
        assert player.cast(10, pos, pos, 0, begin + elapsed)
        assert player.info["songoku_stage"] == stage
    assert not player.evolution_requirement_met(begin + 900_000)


@pytest.mark.parametrize("map_id", (12, 14, 50, 169))
def test_base_maps_allow_saiyan_forms_at_battle_level_one(map_id):
    world = match(map_id)
    player = world.arena.player
    assert player.info["battle_level"] == 1
    pos = player.position_at(world.clock.now)
    begin = world.arena.pk["intro_until"]
    for stage, elapsed in enumerate((15_000, 35_000, 60_000, 90_000), 1):
        assert not player.evolution_requirement_met(begin + elapsed - 1)
        assert player.cast(10, pos, pos, 0, begin + elapsed)
        assert player.stage == stage


def test_evolution_survives_checkpoint_and_death():
    world = match(14)
    player = world.arena.player
    pos = player.position_at(world.clock.now)
    begin = world.arena.pk["intro_until"]
    now = world.clock.advance(begin + 15_000 - 1 - world.clock.now)
    assert not player.evolution_requirement_met(now)
    now = world.clock.advance(1)
    assert player.cast(10, pos, pos, 0, now)
    assert player.stage == 1
    now = world.clock.advance(20_000)
    assert player.cast(10, pos, pos, 0, now)
    player.strip_defenses(now)
    assert player.info["songoku_stage"] == 2
    assert player.has_buff(316312, now)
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


def test_beam_hits_in_pulses_and_stays_on_the_visible_strip():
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
    world.arena.tick(now + 849)
    assert [actor.hp for actor in opponents] == after
    player.position = (372, 780)
    world.arena.tick(now + 850)
    second = [actor.hp for actor in opponents]
    assert [hp < old for hp, old in zip(second, after)] == [True, True, False, False, False]
    world.arena.tick(now + 1250)
    last = [actor.hp for actor in opponents]
    assert [hp < old for hp, old in zip(last, second)] == [True, True, False, False, False]
    world.arena.tick(now + 1500)
    assert [actor.hp for actor in opponents] == last


def test_evolved_ki_blast_contact_matches_visual_width():
    for stage in (0, 4):
        world = match(14)
        player, opponent = world.arena.player, world.arena.bot
        player.position = (1332, 468)
        opponent.position = (1652, 523)
        begin = world.arena.pk["intro_until"]
        for elapsed in (15_000, 35_000, 60_000, 90_000)[:stage]:
            world.clock.set(begin + elapsed)
            assert player.cast(10, player.position, player.position, 0, world.clock.now)
        assert player.stage == stage
        now = world.clock.now
        previous_hp = opponent.hp
        player.cast(0, player.position, (1670, 468), 0, now)
        assert any(args and args[0] == "flight" and args[1][0]["template"] == KI_TEMPLATES[stage]
                   for _, _, _, args in world.arena.pending)
        world.arena.tick(now + 610)
        assert (opponent.hp < previous_hp) is bool(stage)


def test_beam_pending_pulses_continue_after_checkpoint_without_replaying_release():
    world = match(7)
    player, enemy = world.arena.player, world.arena.bot
    now = world.clock.now
    player.position, enemy.position = (372, 540), (550, 540)
    assert player.cast(2, player.position, enemy.position, 0, now)
    release = world.clock.set(now + 650)
    world.arena.tick(release)
    snapshot = world.snapshot()
    hp_at_release = enemy.hp
    after = world.clock.set(release + 200)
    world.arena.tick(after)
    expected = enemy.hp
    assert expected < hp_at_release

    world.restore_snapshot(snapshot)
    world.arena.tick(world.clock.now + 199)
    assert world.arena.bot.hp == hp_at_release
    packets = world.arena.tick(world.clock.now + 200)
    assert world.arena.bot.hp == expected
    release_event = struct.pack("<IIIhhhhBB", player.id, 0, 316301, 403, 540, 883, 540, 0, 1)
    assert not any(code == 1564 and release_event in body for code, body in packets)


@pytest.mark.parametrize('stage, reach', tuple(enumerate((336, 348, 360, 372, 384))))
def test_ki_blast_reach_by_form_matches_bot_range(stage, reach):
    world = match(7)
    player = world.arena.player
    player.info['songoku_stage'] = stage
    now = world.clock.now
    start = (372, 540)
    assert player.cast(0, start, (450, 540), 0, now)
    flight = next(args[1][0] for _, _, _, args in world.arena.pending if args and args[0] == 'flight')
    assert flight['end'] == (start[0] + reach, start[1])
    assert flight['speed'] == 560
    assert basic_range(player, now) == reach


@pytest.mark.parametrize('stage, ratio', [(3, '3.20'), (4, '4.45')])
def test_space_damage_scales_before_mitigation(stage, ratio):
    world = match(7)
    player = world.arena.player
    player.info['songoku_stage'] = stage
    now = world.clock.now
    player.position, player.motion = (372, 540), None
    start = player.position
    enemy = world.arena.bot
    enemy.position, enemy.motion = (550, 540), None
    damage = player.damage
    hits = []

    def record(raw, at, **kwargs):
        if kwargs.get('target') is enemy:
            hits.append((at, raw))
        return damage(raw, at, **kwargs)

    player.damage = record
    assert player.cast(2, start, (start[0] + 300, start[1]), 0, now)
    release = now + (350 if stage == 3 else 250)
    world.arena.tick(release)
    damage_budget = player.combat_stat('iEgAtk', release) * D(ratio)
    duration = 1400 if stage == 3 else 1600
    world.arena.tick(release + duration)
    assert [at - release for at, _ in hits] == list(range(0, duration, 200))
    assert sum(raw for _, raw in hits) == pytest.approx(damage_budget, abs=D('.001'))


def test_solo_map_ping_echoes_to_the_sender():
    arena = match(7).arena
    request = struct.pack('<IBHH', arena.scene_id, 1, 250, 300)
    packets = arena.tactical_ping(arena.player, request)
    assert packets == [(1780, struct.pack('<IIBHH', arena.scene_id, arena.player.id, 1, 250, 300))]
    assert arena.tactical_ping(arena.player, request) == []


@pytest.mark.parametrize("tank,stage,haki,template", [
    *((10000042, stage, False, template) for stage, template in enumerate(KI_TEMPLATES)),
    *((10000046, stage, False, template) for stage, template in enumerate(BASIC_TEMPLATES)),
    *((10000046, stage, True, template) for stage, template in enumerate(HAKI_BASICS)),
])
def test_sequential_fire_preserves_the_current_basic_projectile(tank, stage, haki, template):
    world = SimulationWorld()
    world.reset(HeadlessMatchConfig(map_id=7, camp1_tanks=(tank,), camp2_tanks=(10000019,),
                                    bot_attacks=False), seed=153)
    arena, actor = world.arena, world.arena.player
    now = world.clock.advance(5000)
    start = actor.position = (1392, 852)
    if tank == 10000042:
        actor.info['songoku_stage'] = stage
        if stage:
            actor._buff(FORM_AURAS[stage], now, duration=-1)
    else:
        actor.info['luffy_gear'] = stage
        if stage:
            actor._buff(FORM_MARKERS[stage], now, duration=-1)
        if haki:
            actor.haki_gear = stage
            actor._buff(HAKI_MARKERS[stage], now, duration=6000)

    actor.info['guild'] = {'1': {'group': 1800, 'level': 9, 'skill': 510309}}
    assert guild_combat.cast(actor, start, 0, now)
    assert actor.cast(0, start, (1392, 988), 0, now)
    main, = [args[1][0] for _, _, callback, args in arena.pending if callback == actor._event and args[0] == 'flight']
    secondary = sorted((time, args[1][0]) for time, _, callback, args in arena.pending
                       if callback == actor._event and args[0] == 'guild_extra')
    assert [time - now for time, _ in secondary] == [100, 200]
    for _, extra in secondary:
        assert extra['template'] == main['template'] == template
        assert extra['damage_scale'] == D('.50') and extra['no_proc']
        assert extra.get('splash') == main.get('splash')

    ident = arena.new_id(4)
    arena.pk.setdefault('drops', {})[ident] = dict(id=ident, template=106, pos=start)
    map_objects.tick(arena, now + 650)
    assert actor.has_buff(204, now + 650) and not actor.has_buff(510309, now + 650)
    actor.cooldowns[0] = 0
    assert actor.cast(0, start, (1392, 988), 0, now + 650)
    map_shot, = [args[1][0] for _, _, callback, args in arena.pending
                 if callback == actor._event and args[0] == 'map_ammo_shot']
    assert map_shot['template'] == template
    assert actor.map_ammo['remaining'] == 9


@pytest.mark.parametrize('stage', [3, 4])
def test_ssj4_ki_blast_splashes_in_a_circle_on_impact(stage):
    world = match(7, 3)
    player = world.arena.player
    start = player.position = (1392, 852)
    primary, nearby, distant = [a for a in world.arena.actors.values()
                               if a.camp == 2 and not a.info.get('npc_template')]
    primary.position, nearby.position, distant.position = (1392, 988), (1512, 988), (1562, 988)
    ally, *others = [a for a in world.arena.actors.values() if a.camp == 1 and a is not player
                     and not a.info.get('npc_template')]
    ally.position = (1292, 988)
    for actor in others:
        actor.position = (1032, 780)
    player.info['songoku_stage'] = stage
    now = world.clock.advance(5000)
    targets = (primary, nearby, distant, ally)
    before = [actor.hp for actor in targets]
    assert player.cast(0, start, primary.position, 0, now)
    packets = world.arena.tick(now + 800)
    lost_primary, lost_nearby, lost_distant, lost_ally = [hp - actor.hp for hp, actor in zip(before, targets)]
    assert lost_primary > 0
    assert (0 < lost_nearby < lost_primary) if stage == 4 else (lost_nearby == 0)
    assert lost_distant == lost_ally == 0
    visual = player._skill_event(KI_TEMPLATES[-1], primary.position, primary.position, primary.id)
    assert any(code == 1564 and visual in body for code, body in packets) is (stage == 4)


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
    now = world.clock.set(start + 15_000)
    assert player.cast(10, player.position, player.position, 0, now)
    reset_round(arena, now + 5000)
    assert arena.player.stage == 1
    assert arena.player.evolution_requirement_met(start + 35_000)
