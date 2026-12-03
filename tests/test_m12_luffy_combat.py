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
    for stage, elapsed in enumerate((30000, 70000, 120000), 1):
        assert not actor.gear_eligible(begin + elapsed - 1)
        assert actor.cast(10, start, start, 0, begin + elapsed)
        assert actor.gear == stage
    world.clock.advance(begin + 121000 - world.clock.now)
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


@pytest.mark.parametrize('gear,haki,splashes', [(0, False, False), (1, True, False), (2, False, True), (3, True, True)])
def test_late_gear_basic_rounds_splash_only_near_the_impact(gear, haki, splashes):
    from bangbang.gameplay.tanks.luffy_data import HAKI_MARKERS

    world = match(size=3)
    actor = world.arena.player
    primary, nearby, distant, *others = [enemy for enemy in world.arena.actors.values()
                                         if actor._hostile_tank(actor, enemy)]
    start = actor.position = (1392, 852)
    primary.position, nearby.position, distant.position = (1392, 988), (1467, 988), (1587, 988)
    for enemy in others:
        enemy.position = (1032, 780)
    actor.info['luffy_gear'] = gear
    now = world.clock.advance(5000)
    if haki:
        actor.haki_gear = gear
        actor._buff(HAKI_MARKERS[gear], now, duration=6000)
    old_primary, old_nearby, old_distant = (enemy.hp for enemy in (primary, nearby, distant))

    assert actor.cast(0, start, primary.position, 0, now)
    world.arena.tick(now + 800)

    assert primary.hp < old_primary
    assert (nearby.hp < old_nearby) is splashes
    assert distant.hp == old_distant


def test_punch_packets_identify_contacts_without_dropping_gatling_aim_samples():
    from bangbang.gameplay.tanks.luffy_data import GATLING_HIT, GEARS, PUNCH
    from bangbang.services.tank_studio import _unpack_1564

    def skill_targets(packets, skill_id):
        return [skill[1] for command, body in packets if command == 1564
                for skill in _unpack_1564(body)['skills'] if skill[2] == skill_id]

    world = match()
    actor, enemy = world.arena.player, world.arena.bot
    now = world.clock.advance(5000)
    start = actor.position = (372, 540)
    aim = (680, 540)
    enemy.position = (540, 770)
    assert skill_targets(actor._elastic_punch(start, aim, now, 0), PUNCH) == [0]
    enemy.position = (510, 540)
    assert skill_targets(actor._elastic_punch(start, aim, now, 0), PUNCH) == [enemy.id]

    enemy.position, enemy.motion = (488, 790), None
    assert actor.cast(2, start, aim, 0, now)
    pulse = GEARS[0].channel_ms // GEARS[0].channel_hits
    assert skill_targets(world.arena.tick(now + pulse), GATLING_HIT) == [0]
    enemy.position = (490, 540)
    assert skill_targets(world.arena.tick(now + 2 * pulse), GATLING_HIT) == [enemy.id]


def test_gatling_sends_one_punch_path_per_enemy_in_the_current_cone():
    from bangbang.gameplay.tanks.luffy_data import GATLING_HIT, GEARS
    from bangbang.services.tank_studio import _unpack_1564

    world = match(size=3)
    actor = world.arena.player
    now = world.clock.advance(5000)
    actor.info['luffy_gear'] = 3
    start = actor.position = (372, 540)
    enemies = [other for other in world.arena.actors.values() if other.camp == 2]
    for enemy, point in zip(enemies, [(542, 570), (550, 510), (390, 715)]):
        enemy.position = point
        enemy.motion = None
    assert actor.cast(2, start, (740, 540), 0, now)
    pulse = GEARS[3].channel_ms // GEARS[3].channel_hits
    packets = world.arena.tick(now + pulse)
    strikes = [skill for command, body in packets if command == 1564
               for skill in _unpack_1564(body)['skills'] if skill[2] == GATLING_HIT]
    assert {strike[1]: tuple(strike[5:7]) for strike in strikes} == {
        enemy.id: enemy.position for enemy in enemies[:2]
    }
    assert all(strike[3] > start[0] for strike in strikes)


def test_gear4_haki_stays_available_outside_combat():
    from bangbang.ai.legacy.tanks.bot_ai04 import support_choices
    from bangbang.gameplay.tanks.luffy_data import HAKI, HAKI_STUN, SHOCKWAVE_RADIUS

    world = match(19)
    actor, enemy = world.arena.player, world.arena.bot
    start = actor.position = (372, 540)
    enemy.position = (1032, 540)
    begin = world.arena.pk['begin']
    for elapsed in (30000, 70000, 120000):
        now = begin + elapsed
        assert actor.cast(10, start, start, 0, now)

    assert not actor.in_r_combat(now)
    assert actor.r_wire == (HAKI, -1, 0)
    assert support_choices(actor, (), (), now) == []
    assert actor.cast(10, start, start, 0, now)
    assert actor.haki_active(now)
    assert not enemy.has_buff(HAKI_STUN, now)
    enemy.position = (start[0] + SHOCKWAVE_RADIUS + 1, start[1])
    assert not enemy.has_buff(HAKI_STUN, now + 1)
    assert not actor.cast(10, start, start, 0, now + 1)


@pytest.mark.parametrize('map_id', (12, 14, 50, 169))
def test_base_maps_allow_all_gears_at_battle_level_one(map_id):
    from bangbang.gameplay.tanks.luffy_data import EVOLUTION, HAKI

    world = match(map_id)
    actor = world.arena.player
    start = actor.position_at(world.clock.now)
    begin = world.arena.pk['intro_until']
    assert actor.info['battle_level'] == 1
    for gear, elapsed in enumerate((30000, 70000, 120000), 1):
        now = begin + elapsed
        assert actor.r_action(now - 1)[0] == HAKI
        assert actor.r_action(now) == (EVOLUTION, -1, 0)
        assert actor.cast(10, start, start, 0, now)
        assert actor.gear == gear
    assert actor.r_action(now) == (HAKI, -1, 0)


def test_rounds_keep_gear_plus_haki_cd():
    from bangbang.gameplay.modes.pvp.death_mode import reset_round
    from bangbang.gameplay.tanks.luffy_data import FORM_MARKERS

    world = match(30)
    arena = world.arena
    actor = arena.player
    actor.info['luffy_gear'] = 2
    actor.cooldowns[10] = world.clock.now + 17000
    reset_round(arena, world.clock.now + 4000)
    assert arena.player.gear == 2
    assert arena.player.cooldowns[10] == world.clock.now + 17000
    assert arena.player.has_buff(FORM_MARKERS[2], world.clock.now)


def test_r_switches_to_evolution_during_combat_without_resetting_haki():
    import struct

    from bangbang.ai.legacy.tanks.bot_ai04 import support_choices
    from bangbang.gameplay.tanks.luffy_data import EVOLUTION, HAKI

    world = match()
    actor, enemy = world.arena.player, world.arena.bot
    threshold = world.arena.pk['begin'] + 30000
    now = world.clock.advance(threshold - 500 - world.clock.now)
    start = actor.position = (372, 540)
    enemy.position = (1032, 540)
    assert not actor.in_r_combat(now)
    assert actor.r_action(now) == (HAKI, -1, 0)
    assert actor.cast(10, start, start, 0, now)
    haki_ready = actor.cooldowns[10]
    enemy.position = (552, 540)
    assert actor.damage(D(10), now, target=enemy)[1]
    assert actor.r_action(threshold - 1) == (HAKI, -1, haki_ready)
    assert actor.in_r_combat(threshold)
    packets = world.arena.tick(world.clock.advance(threshold - now))
    assert actor.r_wire == (EVOLUTION, -1, 0)
    assert any(code == 1572 and struct.unpack_from('<IBb', payload) == (EVOLUTION, 10, -1)
               and struct.unpack_from('<I', payload, 22)[0] == actor.id for code, payload in packets)
    assert support_choices(actor, (), (), threshold) == [(10, start, actor.id)]
    assert actor.cast(10, start, start, 0, threshold)
    assert actor.gear == 1
    assert actor.haki_gear == 0
    assert actor.r_wire == (HAKI, -1, haki_ready)
    assert not actor.cast(10, start, start, 0, haki_ready - 1)
    assert actor.cast(10, start, start, 0, haki_ready)


def test_pve_damage_counts_as_combat_for_bot_haki_timing():

    world = SimulationWorld()
    world.reset(HeadlessMatchConfig(map_id=7, team_size=1, ruleset='pve_progression',
                                   camp1_tanks=(10000046,), camp2_tanks=(10000019,),
                                   bot_attacks=False, disable_map_buffs=True), seed=155)
    actor, enemy = world.arena.player, world.arena.bot
    now = world.clock.advance(10000)
    # Chapter enemies use camp 0, so only a hit should trigger bot combat timing.
    enemy.camp = 0
    enemy.info['pve_npc'] = True
    enemy.position = (552, 540)
    actor.position = (372, 540)
    assert not actor.in_r_combat(now)
    assert actor.damage(D(150), now, target=enemy)[1]
    assert actor.in_r_combat(now + 3999)
    assert not actor.in_r_combat(now + 4000)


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
def test_each_gatling_spends_full_energy_on_gear_specific_hits_and_all_basic_aliases(gear):
    from bangbang.gameplay.tanks.luffy_data import BASIC_TEMPLATES, GEARS, HAKI_BASICS

    world = match()
    actor, enemy = world.arena.player, world.arena.bot
    now = world.clock.advance(5000)
    actor.info['luffy_gear'] = gear
    profile = GEARS[gear]
    actor.position = start = (372, 540)
    enemy.position = (492, 540)
    calls = []
    damage = actor.damage

    def capture(raw, when, **kwargs):
        if kwargs.get('target') is enemy:
            calls.append((raw, when))
        return damage(raw, when, **kwargs)

    actor.damage = capture
    assert actor.cast(2, start, enemy.position, 0, now)
    assert actor.cooldowns[2] == now + 25000
    world.arena.tick(now + profile.channel_ms + 100)
    assert calls == [(actor.combat_stat('iAttack', now) * profile.channel_power,
                      now + i * profile.channel_ms // profile.channel_hits)
                     for i in range(1, profile.channel_hits + 1)]
    assert actor.channel is None and actor.mp == 0
    world.arena.tick(now + profile.channel_ms + 1000)
    assert actor.mp == 20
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
    assert any(code == 1564 and struct.pack('<IIIhhhhBB', actor.id, 0, SPACE, 395, 540, 747, 540, 1, 1) in body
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


def test_gear4_gatling_widens_first_then_reaches_full_distance():
    world = match(size=5)
    actor = world.arena.player
    now = world.clock.advance(5000)
    actor.info['luffy_gear'] = 3
    actor.position = (372, 540)
    enemies = [other for other in world.arena.actors.values()
               if other.camp == 2 and not other.info.get('npc_template')]
    for enemy, point in zip(enemies, [(532, 684), (532, 396), (512, 714), (410, 750), (902, 540)]):
        enemy.position = point
    initial = [enemy.hp for enemy in enemies]
    assert actor.cast(2, actor.position, (740, 540), 0, now)
    world.arena.tick(now + 1599)
    assert [enemy.hp for enemy in enemies] == initial
    world.arena.tick(now + 1600)
    assert [enemy.hp < before for enemy, before in zip(enemies, initial)] == [True, True, False, False, False]
    world.arena.tick(now + 1899)
    assert actor.channel is not None and enemies[4].hp == initial[4]
    world.arena.tick(now + 2000)
    assert actor.channel is None and enemies[4].hp < initial[4]


@pytest.mark.parametrize('gear', range(4))
def test_gatling_steers_and_uses_gear_specific_walk_speed(gear):
    import struct

    world = match()
    actor, enemy = world.arena.player, world.arena.bot
    now = world.clock.advance(5000)
    actor.info['luffy_gear'] = gear
    start = actor.position = (372, 540)
    enemy.position = (372, 660)
    normal_speed = int(actor.stats['iSpeed'])
    assert actor.cast(2, start, (740, 540), 0, now)
    speed = round(normal_speed * (0, 0, .40, .47)[gear])
    assert actor._speed(now) == speed
    assert actor.blocked('attack', now)
    actor.handle(501, struct.pack('<HHBI', *start, 3, actor.scene_id))
    assert bool(actor.motion) == (gear >= 2)
    actor.handle(514, struct.pack('<Ihh', actor.scene_id, *enemy.position))
    actor.handle(514, struct.pack('<Ihh', actor.scene_id, -1, 540))
    before = enemy.hp
    world.arena.tick(now + 200)
    assert enemy.hp < before


def test_gatling_heals_and_builds_penetration_only_on_consecutive_hits():
    import struct

    world = match()
    actor, enemy = world.arena.player, world.arena.bot
    now = world.clock.advance(5000)
    start = actor.position = (372, 540)
    enemy.position = (492, 540)
    actor.commit_hp(actor.hp // 2, now)
    hp, enemy_hp = actor.hp, enemy.hp
    assert actor.cast(2, start, enemy.position, 0, now)
    for index in range(1, 9):
        world.clock.set(now + index * 200)
        world.arena.tick(world.clock.now)
        loss = enemy_hp - enemy.hp
        assert actor.hp - hp == pytest.approx(loss * D('.20'), abs=D(1))
        if index > 1:
            assert loss == last_loss if index == 8 else loss > last_loss
        hp, enemy_hp, last_loss = actor.hp, enemy.hp, loss
        if index == 4:
            world.restore_snapshot(world.snapshot())
            actor, enemy = world.arena.player, world.arena.bot
    actor.handle(514, struct.pack('<Ihh', actor.scene_id, 372, 660))
    world.clock.set(now + 1800)
    world.arena.tick(world.clock.now)
    assert enemy.hp == enemy_hp
    actor.handle(514, struct.pack('<Ihh', actor.scene_id, *enemy.position))
    world.arena.tick(now + 2000)
    assert 0 < enemy_hp - enemy.hp < last_loss


def test_gatling_release_restores_movement_and_stops_energy_and_hits():
    import struct

    world = match()
    actor, enemy = world.arena.player, world.arena.bot
    now = world.clock.advance(5000)
    actor.position, enemy.position = (372, 540), (492, 540)
    assert actor.cast(2, actor.position, (740, 540), 0, now)
    assert actor._speed(now) == 0
    world.clock.set(now + 210)
    world.arena.tick(world.clock.now)
    assert 0 < actor.mp < actor.MAX_MP
    before = enemy.hp, actor.mp
    invalid = struct.pack('<Ihh', actor.scene_id + 1, -1, -1)
    actor.handle(514, invalid)
    assert actor.channel
    release = struct.pack('<Ihh', actor.scene_id, -1, -1)
    assert actor.handle(514, release)
    assert actor.channel is None and actor._speed(world.clock.now) > 0
    world.arena.tick(now + 500)
    assert (enemy.hp, actor.mp) == before


def test_direct_elastic_punch_stuns_after_push_on_open_ground():
    world = match()
    actor, enemy = world.arena.player, world.arena.bot
    now = world.clock.advance(5000)
    actor.position, enemy.position = (372, 600), (550, 600)
    actor._elastic_punch(actor.position, (740, 600), now, 0)
    assert enemy.motion and not enemy.has_buff(320411, now)
    end = enemy.motion[3]
    world.arena.tick(end)
    assert enemy.has_buff(320411, end + 299)
    assert not enemy.has_buff(320411, end + 300)


def test_previous_short_hold_can_finish_after_checkpoint_restore():
    import heapq

    world = match()
    actor = world.arena.player
    now = world.clock.advance(5000)
    actor.info['luffy_gear'] = 3
    actor.position = (372, 540)
    assert actor.cast(2, actor.position, (740, 540), 0, now)
    actor.channel.pop('hits')
    actor.channel.pop('hit_power')
    actor.channel['end'] = now + 1000
    pending = world.arena.pending
    pending[:] = [event for event in pending
                  if not (event[3] and event[3][0] == 'luffy_punch' and event[3][1][1] > 10)]
    heapq.heapify(pending)
    world.restore_snapshot(world.snapshot())
    world.arena.tick(now + 1000)
    assert world.arena.player.channel is None and world.arena.player.mp == 0
