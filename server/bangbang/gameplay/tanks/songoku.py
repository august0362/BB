"""Songoku's persistent evolution and charged directional beam."""
import math
import struct

from bangbang.engine.battle_runtime import TankActions
from bangbang.engine.collision import point_at
from bangbang.engine.combat_math import D
from bangbang.gameplay.tanks._melee_common import aimed, enemies, in_strip, prepare_displacement
from bangbang.gameplay.tanks.abilities.base import CastPreparation
from bangbang.gameplay.tanks.songoku_data import (
    BASIC, BEAM, BEAM_COOLDOWN, BEAM_TICK_MS, BURST, BURST_DAMAGE, BURST_PUSH,
    EVOLUTION, EVOLUTION_LOCKOUT, FORM_AURAS, FORMS, KI_BURST_COOLDOWN,
    KI_BURST_DAMAGE, KI_BURST_PUSH, KI_BURST_RADII, KI_BURST_WALL_STUN_MS, KI_HALF_WIDTH, KI_TEMPLATES,
    MUZZLE_DISTANCE, SSJ4_KI_SPLASH_POWER, SSJ4_KI_SPLASH_RADIUS,
    TELEPORT, TELEPORT_COOLDOWN, TELEPORT_RANGE, TELEPORT_WINDUP,
)
from bangbang.network.combat_codecs import props, scene


class SongokuActions(TankActions):
    SLOT_SKILLS = {0: BASIC, 1: TELEPORT, 2: BEAM, 10: EVOLUTION}
    MULTI_SHOT_BASIC_TEMPLATES = KI_TEMPLATES
    PERSISTENT_PRESENTATION_BUFFS = frozenset(FORM_AURAS[1:])
    burst_cooldown_until = 0
    evolution_cooldown_until = 0

    def __init__(self, *args):
        super().__init__(*args)
        self.info["songoku_stage"] = 0
        self.match_started_at = self.clock()
        self.nearby = 0
        self.teleport = None
        self.ready = None
        self.active_beam = None
        self.evolution_unlocked = False

    @property
    def stage(self):
        return self.info.get("songoku_stage", 0)

    @property
    def burst_radius(self):
        return KI_BURST_RADII[self.stage]

    def evolution_requirement_met(self, now):
        if self.stage >= len(FORMS) - 1:
            return False
        seconds = FORMS[self.stage + 1][0]
        pk = self.arena.pk or {}
        if self.arena.geometry.id in (30, 40) and "match_started_at" in pk:
            start = pk["match_started_at"] + 3000
        else:
            start = max(pk.get("begin", self.match_started_at), pk.get("intro_until", 0))
        return now - start >= seconds * 1000

    def r_action(self, now):
        if self.evolution_requirement_met(now):
            return EVOLUTION, self.evolution_cooldown_until
        return BURST, self.burst_cooldown_until

    def evolution_available(self, now):
        return (self.evolution_requirement_met(now) and self.evolution_cooldown_until <= now
                and not self.blocked("attack", now) and not self.skill_sealed(10, now))

    def burst_available(self, now):
        return (not self.evolution_requirement_met(now) and self.burst_cooldown_until <= now
                and not self.blocked("attack", now) and not self.skill_sealed(10, now))

    def _cooldown(self, slot, changed=False, *, now=None):
        now = self.clock() if now is None else now
        if slot == 10:
            skill_id, end_ms = self.r_action(now)
            self.cooldowns[10] = end_ms
        else:
            skill_id, end_ms = self.SLOT_SKILLS[slot], self.cooldowns[slot]
        body = props(skill_id, slot, -1, end_ms)
        return 1572, body + struct.pack("<I", self.id)

    def _count(self, now):
        position = self.position_at(now)
        return min(3, sum(
            actor.alive and actor.camp != self.camp and not actor.info.get("npc_template")
            and math.dist(position, actor.position_at(now)) <= 432
            for actor in self.arena.actors.values()
        ))

    def attr_bonus(self, attributes, now):
        value = super().attr_bonus(attributes, now)
        if 5 in attributes:
            for aura, bonus in zip(FORM_AURAS[1:], (D("1"), D("1.1"), D("1.3"), D("1.5"))):
                if self.has_buff(aura, now):
                    value -= bonus
        return value

    def remove_buff(self, template, now, *, expired=False):
        if self.alive and template == FORM_AURAS[self.stage]:
            return []
        return super().remove_buff(template, now, expired=expired)

    @staticmethod
    def defense_buff(template):
        return template not in SongokuActions.PERSISTENT_PRESENTATION_BUFFS and TankActions.defense_buff(template)

    def on_spawn(self, now):
        self.nearby = 0
        self.teleport = self.ready = None
        self.active_beam = None
        self._queue(now, "goku_aura", self.generation)
        return self._buff(316141, now) + self.evolution_presentation(now, refresh=True)

    def evolution_presentation(self, now, *, refresh=False):
        if self.stage and (refresh or not self.has_buff(FORM_AURAS[self.stage], now)):
            return self._buff(FORM_AURAS[self.stage], now, duration=-1)
        return []

    def update(self, now):
        packets = super().update(now)
        if self.ready and self.skill_sealed(2, now):
            packets.extend(self.interrupt(now))
        # Legacy checkpoints have no queued pulses for beams already fired.
        if self.active_beam and "end" not in self.active_beam:
            self.active_beam = None
        unlocked = self.evolution_requirement_met(now)
        if self.evolution_unlocked is not unlocked:
            self.evolution_unlocked = unlocked
            packets.append(self._cooldown(10, now=now))
        return packets

    def _aura(self, now):
        count = self._count(now)
        packets = []
        if count != self.nearby:
            if self.nearby:
                packets.extend(self.remove_buff(316130 + self.nearby, now))
            self.nearby = count
        if count:
            packets.extend(self._buff(316130 + count, now))
        return packets

    def blocked(self, action, now):
        return self.ready is not None or super().blocked(action, now)

    def _speed(self, now):
        return 0 if self.ready is not None else super()._speed(now)

    def interrupt(self, now):
        if not self.alive:
            self.teleport = None
            self.active_beam = None
        # A placed Instant Transmission retains the original CC behavior.
        return CastPreparation.cancel(self, now)

    def on_control(self, source, template, now):
        if self.ready and (super().blocked("attack", now) or self.skill_sealed(2, now)):
            return self.interrupt(now)
        return super().on_control(source, template, now)

    def _beam_line(self, origin, bearing, stage, now):
        distance = MUZZLE_DISTANCE.get(int(self.info.get("tank_ext") or 273), 31)
        _, _, _, reach, *_ = FORMS[stage]
        muzzle = aimed(origin, bearing, distance, fixed=True)
        endpoint = aimed(origin, bearing, distance + reach, fixed=True)
        geometry = self.arena.geometry
        if not geometry.inside(muzzle):
            return muzzle, muzzle
        fraction = 1.0
        for coord, dest_coord, hi in ((muzzle[0], endpoint[0], geometry.width), (muzzle[1], endpoint[1], geometry.height)):
            delta = dest_coord - coord
            if delta > 0 and dest_coord > hi:
                fraction = min(fraction, (hi - coord) / delta)
            elif delta < 0 and dest_coord < 0:
                fraction = min(fraction, (0 - coord) / delta)
        fraction = max(0.0, fraction)
        return muzzle, tuple(round(coord) for coord in point_at(muzzle, endpoint, fraction))

    def _tick_active_beam(self, beam, now):
        if self.active_beam is not beam:
            return []
        if not self.alive or now >= beam["end"]:
            self.active_beam = None
            return []
        start, dest = beam["start"], beam["dest"]
        length = math.dist(start, dest)
        packets = []
        for enemy in enemies(self, area=True):
            if in_strip(enemy.position_at(now), start, dest, length, beam["width"]):
                packets.extend(self.damage(beam["raw"], now, target=enemy, school="energy")[0])
                if self.arena.pk and self.arena.pk["finished"]:
                    self.active_beam = None
                    return packets
        self._queue(now + BEAM_TICK_MS, "goku_beam_tick", beam)
        return packets

    def _release_beam(self, cast, now):
        if not CastPreparation.matches_token(self, cast):
            return []
        if super().blocked("attack", now) or self.skill_sealed(2, now):
            return CastPreparation.cancel(self, now)
        packets = CastPreparation.clear_ready(self, now)
        stage = cast["stage"]
        width, damage_ratio = FORMS[stage][2], FORMS[stage][4]
        beam_ms = FORMS[stage][8]
        origin = self.position_at(now)
        start, dest = self._beam_line(origin, cast["bearing"], stage, now)
        packets.append(scene(skills=(self._skill_event(BEAM, start, dest),)))
        total = self.combat_stat("iEgAtk", now) * damage_ratio
        self.active_beam = {
            "start": start, "dest": dest, "end": now + beam_ms,
            "width": width, "raw": total / (beam_ms // BEAM_TICK_MS),
        }
        packets.extend(self._tick_active_beam(self.active_beam, now))
        return packets

    def _teleport_target(self, target_id, start, now):
        target = self.arena.actors.get(target_id)
        if (not target or target is self or not target.alive or target.is_untargetable()
                or target.info.get("npc_template")
                or math.dist(start, target.position_at(now)) > TELEPORT_RANGE):
            return None
        if target.camp != self.camp:
            from bangbang.ai.legacy_policy import team_visible
            if not team_visible(self.arena, self, target, now):
                return None
        return target

    def _teleport_landing(self, start, aim, now):
        if start == aim or self.effect_blocked():
            return None
        point = aimed(start, aim, TELEPORT_RANGE)
        landing = self.blink_destination(start, point)
        if landing == start:
            landing = self.arena.free_position(point, now)
        # Geometry may round endpoints to whole world units.
        if landing and landing != start and math.dist(start, landing) <= TELEPORT_RANGE + 1:
            return landing
        return None

    def _push_nearby(self, start, now, *, push, damage_ratio):
        packets = []
        raw = self.combat_stat("iEgAtk", now) * damage_ratio
        for target in enemies(self, area=True):
            origin = target.position_at(now)
            if math.dist(start, origin) > self.burst_radius:
                continue
            packets.extend(self.damage(raw, now, target=target, school="energy")[0])
            if self.arena.pk and self.arena.pk["finished"]:
                break
            if target.alive and not target.cc_immune(now) and not target.effect_blocked():
                origin, stopped = prepare_displacement(target, now)
                packets.extend(stopped)
                bearing = origin if origin != start else (start[0] + 1, start[1])
                dest = aimed(start, bearing, math.dist(start, origin) + push, fixed=True)
                speed = 720
                duration = target._set_motion(origin, dest, speed, now, kind=1)
                landing, end = target.motion[1], now + duration
                target.forced_until = end
                packets.append(scene(moves=(target._move_event(landing, speed, 1),)))
                if math.dist(landing, dest) > 1:
                    self._queue(end, "goku_burst_wall", {
                        "target": target.id, "generation": target.generation, "motion": target.motion,
                    })
        return packets

    def _ki_burst(self, start, now):
        self.burst_cooldown_until = now + self.skill_cooldown(KI_BURST_COOLDOWN, 10)
        self.cooldowns[10] = self.burst_cooldown_until
        packets = [self._cooldown(10, now=now), scene(skills=(self._skill_event(BURST, start, start),))]
        packets.extend(self._push_nearby(start, now, push=KI_BURST_PUSH, damage_ratio=KI_BURST_DAMAGE))
        return packets

    def _evolve(self, start, now):
        previous = FORM_AURAS[self.stage]
        self.info["songoku_stage"] = self.stage + 1
        lockout = now + self.skill_cooldown(EVOLUTION_LOCKOUT, 10)
        self.evolution_cooldown_until = lockout
        self.burst_cooldown_until = max(self.burst_cooldown_until, lockout)
        self.evolution_unlocked = self.evolution_requirement_met(now)
        packets = super().remove_buff(previous, now) if previous else []
        packets.extend(self._buff(FORM_AURAS[self.stage], now, duration=-1))
        packets.extend((self._cooldown(10, now=now), scene(skills=(self._skill_event(EVOLUTION, start, start),))))
        packets.extend(self._push_nearby(start, now, push=BURST_PUSH, damage_ratio=BURST_DAMAGE))
        return packets

    def _event(self, now, kind, data):
        if kind == "goku_aura":
            if not self.alive or data[0] != self.generation:
                return []
            self._queue(now + 1000, kind, *data)
            return self._aura(now)
        if kind == "goku_beam":
            return self._release_beam(data[0], now)
        if kind == "goku_beam_tick":
            return self._tick_active_beam(data[0], now)
        if kind == "goku_burst_wall":
            cast, = data
            target = self.arena.actors.get(cast["target"])
            if (target and target.alive and target.generation == cast["generation"] and target.motion == cast["motion"]
                    and not target.cc_immune(now) and not target.effect_blocked()):
                return self._buff(316213, now, target.id, duration=KI_BURST_WALL_STUN_MS)
            return []
        if kind == "goku_teleport":
            cast, = data
            if self.teleport is not cast or not self.alive:
                return []
            self.teleport = None
            start = self.position_at(now)
            target = self._teleport_target(cast["target"], start, now)
            if target and target.generation != cast["target_generation"]:
                target = None
            aim = target.position_at(now) if target else cast["dest"]
            dest = self._teleport_landing(start, aim, now)
            if dest is None and (not target or self.effect_blocked()):
                self.cooldowns[1] = now
                return [self._cooldown(1, now=now)]
            dest = dest or start
            self.position, self.motion, self.forced_until = dest, None, now
            packets = [scene(moves=(self._move_event(dest, 0, 5),))]
            if target is not None and target.camp != self.camp:
                packets.extend(self.damage(cast["power"] * 2, now, target=target, school="energy")[0])
                packets.extend(self._buff(316213, now, target.id))
            return packets
        return super()._event(now, kind, data)

    def cast(self, slot, start, dest, target_id, now):
        if (slot not in self.SLOT_SKILLS or self.blocked("attack", now)
                or self.skill_sealed(slot, now)
                or (slot != 10 and self.cooldowns[slot] > now)):
            return []
        if slot == 10:
            skill_id, end_ms = self.r_action(now)
            if end_ms > now:
                return []
            center = self.position_at(now)
            return self._evolve(center, now) if skill_id == EVOLUTION else self._ki_burst(center, now)
        if slot == 1:
            if self.teleport or target_id == self.id or not self._inside(dest):
                return []
            target = self._teleport_target(target_id, start, now)
            aim = target.position_at(now) if target else dest
            landing = aim if target else self._teleport_landing(start, aim, now)
            if landing is None:
                return []
            self.cooldowns[slot] = now + self.skill_cooldown(TELEPORT_COOLDOWN, slot)
            self.teleport = dict(target=target.id if target else 0, target_generation=target.generation if target else 0,
                                 dest=aim, power=self.combat_stat("iEgAtk", now) if target else D(0))
            self._queue(now + TELEPORT_WINDUP, "goku_teleport", self.teleport)
            target_id = self.teleport["target"]
            return [self._cooldown(slot, now=now),
                    scene(skills=(self._skill_event(TELEPORT, start, landing, target_id),)),
                    *self._buff(316201, now, target_id or self.id, duration=TELEPORT_WINDUP)]
        if start == dest:
            return []
        if slot == 0:
            self.cooldowns[slot] = now + self.skill_cooldown(self.fire_interval(now), slot)
            scale, multiplier = FORMS[self.stage][5:7]
            template = KI_TEMPLATES[self.stage]
            splash = (SSJ4_KI_SPLASH_RADIUS, SSJ4_KI_SPLASH_POWER) if template == KI_TEMPLATES[-1] else None
            return self.shoot(template, start, dest, now,
                              self.combat_stat("iEgAtk", now) * multiplier, school="energy", basic=True,
                              projectile_radius=KI_HALF_WIDTH * scale, splash=splash,
                              splash_effect=template if splash else None) + [self._cooldown(slot)]
        if self.teleport:
            return []
        self.cooldowns[slot] = now + self.skill_cooldown(BEAM_COOLDOWN, slot)
        origin, packets = prepare_displacement(self, now, interrupt=False, cancel_motion=True)
        bearing = (origin[0] + dest[0] - start[0], origin[1] + dest[1] - start[1])
        muzzle, endpoint = self._beam_line(origin, bearing, self.stage, now)
        charge_ms = FORMS[self.stage][7]
        packets.append(self._cooldown(slot))
        packets.extend(CastPreparation.begin_windup(
            self, slot, BEAM, charge_ms, muzzle, endpoint, 0, "goku_beam",
            {"origin": origin, "bearing": bearing, "stage": self.stage}, now, lock_movement=False,
        ))
        return packets
