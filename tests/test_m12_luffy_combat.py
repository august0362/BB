"""Luffy Gear eligibility, recasts, and Haki on an isolated template database."""
import math

import pytest

from test_m121_songoku_combat import isolated_db
from bangbang.engine.combat_math import D
from bangbang.engine.headless import HeadlessMatchConfig, SimulationWorld


def match(map_id=7, size=1):
    world = SimulationWorld()
    world.reset(HeadlessMatchConfig(
        map_id=map_id, team_size=size, camp1_tanks=(10000046,),
        camp2_tanks=(10000019,) * size, bot_attacks=False, disable_map_buffs=True,
    ), seed=152)
    return world


def test_gear_advances_one_stage_and_survives_death_and_checkpoint():
    world = match(19)
    actor = world.arena.player
    start = actor.position_at(world.clock.now)
    begin = world.arena.pk['begin']
    for stage, elapsed in enumerate((60000, 180000, 300000), 1):
        assert not actor.cast(10, start, start, 0, begin + elapsed - 1)
        assert actor.cast(10, start, start, 0, begin + elapsed)
        assert actor.gear == stage
    world.clock.advance(begin + 301000 - world.clock.now)
    world.restore_snapshot(world.snapshot())
    actor = world.arena.player
    now = world.clock.now
    actor.passive_ready_at = now + 30000
    actor.commit_hp(0, now)
    actor._respawn(now + 10000, actor.generation)
    assert actor.gear == 3
    assert match().arena.player.gear == 0


def test_rush_has_one_recast_and_starts_cooldown_on_expiry():
    world = match()
    actor = world.arena.player
    now = world.clock.now
    start = actor.position = (372, 540)
    dest = (780, 540)
    assert actor.cast(1, start, dest, 0, now)
    assert math.dist(start, actor.motion[1]) == 336
    assert actor.cooldowns[1] == 0
    assert not actor.cast(1, start, dest, 0, now + 1)
    world.arena.tick(now + 3000)
    assert actor.cooldowns[1] == now + 11000


def test_haki_tiers_and_gear4_single_shockwave():
    world = match()
    actor, enemy = world.arena.player, world.arena.bot
    now = world.clock.now
    start = actor.position = (372, 540)
    enemy.position = (552, 540)
    assert actor.cast(10, start, start, 0, now)
    assert actor.attack_penetration_pct('physical', now) == D('.20')
    assert actor.attack_penetration_pct('energy', now) == D(0)
    assert actor.modify_incoming_damage(enemy, D(100), 'physical', False, now) == (D('.15'),)
    assert not actor.haki_active(now + 6000)
    actor.info['luffy_gear'] = 3
    now += 18000
    before = enemy.hp
    assert actor.cast(10, start, start, 0, now)
    assert actor.attack_penetration_pct('physical', now) == D('.30')
    from bangbang.gameplay.tanks.luffy_data import HAKI_STUN
    assert enemy.has_buff(HAKI_STUN, now + 749)
    assert not enemy.has_buff(HAKI_STUN, now + 750)
    assert enemy.hp == before



def test_level_maps_gate_by_battle_level_and_rounds_keep_gear_plus_haki_cd():
    from bangbang.gameplay.modes.pvp.death_mode import reset_round
    from bangbang.gameplay.tanks.luffy_data import FORM_MARKERS

    world = match(14)
    actor = world.arena.player
    now = world.clock.advance(400000)
    start = actor.position_at(now)
    assert not actor.gear_eligible(now)
    for level, gear in ((4, 1), (8, 2), (12, 3)):
        actor.info['battle_level'] = level
        assert actor.cast(10, start, start, 0, now)
        assert actor.gear == gear
    assert not actor.cast(10, start, start, 0, now)

    world = match(30)
    arena = world.arena
    actor = arena.player
    actor.info['luffy_gear'] = 2
    actor.cooldowns[10] = world.clock.now + 17000
    reset_round(arena, world.clock.now + 4000)
    assert arena.player.gear == 2
    assert arena.player.cooldowns[10] == world.clock.now + 17000
    assert arena.player.has_buff(FORM_MARKERS[2], world.clock.now)


def test_context_does_not_reveal_stealth_and_evolution_cannot_refill_haki():
    from bangbang.gameplay.tanks.luffy_data import EVOLUTION, HAKI

    world = match()
    actor, enemy = world.arena.player, world.arena.bot
    now = world.clock.advance(65000)
    start = actor.position = (372, 540)
    enemy.position = (552, 540)
    enemy.info['untargetable'] = True
    assert actor.r_action(now) == (EVOLUTION, -1, 0)
    enemy.info['untargetable'] = False
    assert actor.r_action(now)[0] == HAKI
    assert actor.cast(10, start, start, 0, now)
    enemy.position = (1032, 540)
    assert actor.cast(10, start, start, 0, now + 100)
    assert actor.gear == 1
    assert actor.haki_gear == 0
    enemy.position = (552, 540)
    assert not actor.cast(10, start, start, 0, now + 6001)
    assert actor.cast(10, start, start, 0, now + 18000)


def test_qualifying_damage_controls_r_for_exactly_four_seconds_in_pve():
    from bangbang.gameplay.tanks.luffy_data import EVOLUTION, HAKI

    world = SimulationWorld()
    world.reset(HeadlessMatchConfig(map_id=7, team_size=1, ruleset='pve_progression',
                                   camp1_tanks=(10000046,), camp2_tanks=(10000019,),
                                   bot_attacks=False, disable_map_buffs=True), seed=155)
    actor, enemy = world.arena.player, world.arena.bot
    now = world.clock.advance(10000)
    # Chapter enemies use camp 0 and only a hit should affect contextual R.
    enemy.camp = 0
    enemy.info['pve_npc'] = True
    enemy.position = (552, 540)
    actor.position = (372, 540)
    assert actor.r_action(now)[0] == EVOLUTION
    assert actor.damage(D(150), now, target=enemy)[1]
    assert actor.r_action(now + 3999)[0] == HAKI
    assert actor.r_action(now + 4000)[0] == EVOLUTION


def test_rubber_body_keeps_original_floor_duration_and_cooldown():
    world = match()
    actor, enemy = world.arena.player, world.arena.bot
    now = world.clock.advance(5000)
    actor.info['luffy_gear'] = 3
    enemy.damage(actor.max_hp * 3, now, target=actor)
    assert actor.hp == D(1)
    assert actor.passive_ready_at == now + 30000
    enemy.damage(D(300), now + 2999, target=actor)
    assert actor.hp == D(1)
    enemy.damage(D(300), now + 3000, target=actor)
    assert not actor.alive
    actor._respawn(now + 8000, actor.generation)
    assert actor.gear == 3
    assert actor.passive_ready_at == now + 30000


def test_dash_clips_to_walls_and_recast_keeps_punch_push_stun():
    from bangbang.gameplay.tanks.luffy_data import GEARS

    world = match()
    arena = world.arena
    actor, enemy = arena.player, arena.bot
    now = world.clock.now
    start = actor.position = (372, 540)
    for heading in ((372, 240), (90, 540), (372, 990), (850, 540)):
        endpoint = arena.clip_motion(start, heading, now)
        if 0 < math.dist(start, endpoint) < min(math.dist(start, heading), 336) - 5:
            break
    else:
        pytest.fail('Expected a wall within one dash of the test lane')
    assert actor.cast(1, start, heading, 0, now)
    assert math.dist(start, actor.motion[1]) < 336
    assert not actor.damage_immune('physical', now)

    world = match()
    arena = world.arena
    actor, enemy = arena.player, arena.bot
    now = world.clock.now
    start = actor.position = (372, 540)
    enemy.position = (735, 540)
    assert actor.cast(1, start, (720, 540), 0, now)
    ready = actor.rush['finish']
    world.clock.set(ready)
    before = enemy.hp
    assert actor.cast(1, actor.position_at(ready), (950, 540), 0, ready)
    assert actor.cooldowns[1] == ready + 8000
    assert not actor.cast(1, actor.position_at(ready), (950, 540), 0, ready)
    arena.tick(ready + GEARS[0].windup_ms - 1)
    assert enemy.hp == before
    arena.tick(ready + GEARS[0].windup_ms)
    assert enemy.hp < before
    assert enemy.motion and enemy.motion_kind == 1
    assert enemy.has_buff(320311, ready + GEARS[0].windup_ms)


@pytest.mark.parametrize('gear', range(4))
def test_each_gatling_channel_has_five_fixed_budget_hits_and_all_basic_aliases(gear):
    from bangbang.gameplay.tanks.luffy_data import BASIC_TEMPLATES, GEARS, HAKI_BASICS

    world = match()
    actor, enemy = world.arena.player, world.arena.bot
    now = world.clock.advance(5000)
    actor.info['luffy_gear'] = gear
    profile = GEARS[gear]
    actor.position = start = (372, 540)
    enemy.position = (552, 540)
    calls = []
    damage = actor.damage

    def capture(raw, when, **kwargs):
        calls.append((raw, when, kwargs.get('target').id))
        return damage(raw, when, **kwargs)

    actor.damage = capture
    assert actor.cast(2, start, enemy.position, 0, now)
    assert actor.cooldowns[2] == now + 25000
    world.arena.tick(now + profile.channel_ms + 100)
    assert calls == [(actor.combat_stat('iAttack', now) * D('.91'), now + i * profile.channel_ms // 5, enemy.id)
                     for i in range(1, 6)]
    assert actor.channel is None
    del actor.damage
    now = world.clock.set(now + 2000)
    assert actor.cast(0, start, enemy.position, 0, now)
    flights = [args[1][0] for _, _, _, args in world.arena.pending if args and args[0] == 'flight']
    assert flights[-1]['template'] == BASIC_TEMPLATES[gear]
    assert flights[-1]['speed'] == round(408000 / 700 * profile.basic_speed)
    assert flights[-1].get('projectile_radius', 0) == profile.basic_radius
    assert actor.cast(10, start, start, 0, now)
    now += actor.fire_interval(now)
    assert actor.cast(0, start, enemy.position, 0, now)
    flights = [args[1][0] for _, _, _, args in world.arena.pending if args and args[0] == 'flight']
    assert any(f['template'] == HAKI_BASICS[gear] and f['projectile_radius'] == profile.basic_radius + 7 for f in flights)


def test_channel_interrupt_and_resume_packet_match_authoritative_state():
    import struct
    from bangbang.gameplay.tanks.luffy_data import CHANNEL_MARKER, SPACE
    from bangbang.persistence.battle_persistence import resume_packets

    world = match()
    actor, enemy = world.arena.player, world.arena.bot
    now = world.clock.advance(5000)
    actor.position = (372, 540)
    enemy.position = (552, 540)
    assert actor.cast(2, actor.position, enemy.position, 0, now)
    world.clock.advance(250)
    world.arena.tick(world.clock.now)
    world.restore_snapshot(world.snapshot())
    actor, enemy = world.arena.player, world.arena.bot
    payloads = resume_packets(world.arena)
    assert any(code == 1558 and struct.unpack_from('<II', body) == (actor.id, CHANNEL_MARKER)
               for code, body in payloads)
    assert any(code == 1564 and struct.pack('<IIIhhhhBB', actor.id, 0, SPACE, 395, 540, 732, 540, 1, 1) in body
               for code, body in payloads)
    before = enemy.hp
    assert actor.interrupt(world.clock.now)
    world.arena.tick(now + 1000)
    assert enemy.hp == before


@pytest.mark.parametrize('size', (1, 3, 5))
def test_seeded_multiplayer_and_marl_on_luffy(size):
    from bangbang.ai.legacy.tanks.bot_ai04 import support_choices
    from bangbang.ai.rl_adapter.spaces import OBS_DIM, build_observation

    traces = []
    for _ in range(2):
        world = match(7, size)
        actor, enemy = world.arena.player, world.arena.bot
        now = world.clock.advance(65000)
        enemy.position = (1050, 540)
        actor.position = (372, 540)
        for other in world.arena.actors.values():
            if other.camp != actor.camp and other is not enemy and not other.info.get('npc_template'):
                other.position = enemy.position
        choices = support_choices(actor, [], [], now)
        assert choices == [(10, actor.position, actor.id)]
        assert len(build_observation(world.arena, actor.id)) == OBS_DIM
        result = actor.cast(10, actor.position, actor.position, actor.id, now)
        traces.append((actor.gear, tuple(result)))
    assert traces[0] == traces[1]


def test_gear4_gatling_covers_outer_flanks_and_finishes_in_450_ms():
    world = match(size=5)
    actor = world.arena.player
    now = world.clock.advance(5000)
    actor.info['luffy_gear'] = 3
    actor.position = (372, 540)
    enemies = [other for other in world.arena.actors.values()
               if other.camp == 2 and not other.info.get('npc_template')]
    for enemy, point in zip(enemies, [(532, 684), (532, 396), (512, 714), (410, 750), (1000, 540)]):
        enemy.position = point
    initial = [enemy.hp for enemy in enemies]
    assert actor.cast(2, actor.position, (740, 540), 0, now)
    world.arena.tick(now + 89)
    assert [enemy.hp for enemy in enemies] == initial
    world.arena.tick(now + 90)
    assert [enemy.hp < before for enemy, before in zip(enemies, initial)] == [True, True, False, False, False]
    world.arena.tick(now + 449)
    assert actor.channel is not None
    world.arena.tick(now + 450)
    assert actor.channel is None
