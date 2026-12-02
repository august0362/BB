"""Songoku's persistent evolution and charged directional beam."""
import math
import struct

from bangbang.engine.battle_runtime import TankActions
from bangbang.engine.collision import point_at, rect_contact
from bangbang.engine.combat_math import D
from bangbang.gameplay.modifiers import battle_levels
from bangbang.gameplay.tanks._melee_common import aimed, enemies, in_strip, prepare_displacement
from bangbang.gameplay.tanks.abilities.base import CastPreparation
from bangbang.gameplay.tanks.songoku_data import (
    BASIC, BEAM, BEAM_COOLDOWN, BEAM_WINDUP, BURST_DAMAGE, BURST_PUSH, BURST_RADIUS,
    EVOLUTION, EVOLUTION_LOCKOUT, FORM_AURAS, FORMS, KI_HALF_WIDTH, KI_TEMPLATES,
    MUZZLE_DISTANCE, TELEPORT, TELEPORT_COOLDOWN, TELEPORT_RANGE, TELEPORT_WINDUP,
)
from bangbang.network.combat_codecs import props, scene


class SongokuActions(TankActions):
    SLOT_SKILLS = {0: BASIC, 1: TELEPORT, 2: BEAM, 10: EVOLUTION}
    PERSISTENT_PRESENTATION_BUFFS = frozenset(FORM_AURAS[1:])

    def __init__(self, *args):
        super().__init__(*args)
        self.info["songoku_stage"] = 0
        self.match_started_at = self.clock()
        self.nearby = 0
        self.teleport = None
        self.ready = None
        self.evolution_unlocked = False

    @property
    def stage(self):
        return self.info.get("songoku_stage", 0)

    def evolution_requirement_met(self, now):
        if self.stage >= len(FORMS) - 1:
            return False
        seconds, level, *_ = FORMS[self.stage + 1]
        if self.arena.ruleset.allow_battle_levels and battle_levels.enabled(self):
            return self.info.get("battle_level", 1) >= level
        pk = self.arena.pk or {}
        if self.arena.geometry.id in (30, 40) and "match_started_at" in pk:
            start = pk["match_started_at"] + 3000
        else:
            start = max(pk.get("begin", self.match_started_at), pk.get("intro_until", 0))
        return now - start >= seconds * 1000

    def evolution_available(self, now):
        return (self.cooldowns[10] <= now
                and not self.blocked("attack", now) and not self.skill_sealed(10, now))

    def skill_sealed(self, slot, now):
        return (slot == 10 and not self.evolution_requirement_met(now)) or super().skill_sealed(slot, now)

    def _cooldown(self, slot, changed=False):
        count = 0 if slot == 10 and not self.evolution_requirement_met(self.clock()) else -1
        body = props(self.SLOT_SKILLS[slot], slot, count, self.cooldowns[slot])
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
        unlocked = self.evolution_requirement_met(now)
        if self.evolution_unlocked is not unlocked:
            self.evolution_unlocked = unlocked
            packets.append(self._cooldown(10))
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
        if geometry.wall_contact(origin, muzzle) is not None:
            return muzzle, muzzle
        stops = (
            geometry.wall_contact(muzzle, endpoint),
            rect_contact(muzzle, endpoint, self.arena.water_rects(now)),
        )
        stop = min((hit for hit in stops if hit is not None), default=1.0)
        return muzzle, tuple(round(coord) for coord in point_at(muzzle, endpoint, stop))

    def _release_beam(self, cast, now):
        if not CastPreparation.matches_token(self, cast):
            return []
        if super().blocked("attack", now) or self.skill_sealed(2, now):
            return CastPreparation.cancel(self, now)
        packets = CastPreparation.clear_ready(self, now)
        stage = cast["stage"]
        start, dest = self._beam_line(cast["origin"], cast["bearing"], stage, now)
        packets.append(scene(skills=(self._skill_event(BEAM, start, dest),)))
        width, damage = FORMS[stage][2], FORMS[stage][4]
        length = math.dist(start, dest)
        raw = self.combat_stat("iEgAtk", now) * damage
        for enemy in enemies(self, area=True):
            if in_strip(enemy.position_at(now), start, dest, length, width):
                packets.extend(self.damage(raw, now, target=enemy, school="energy")[0])
                if self.arena.pk and self.arena.pk["finished"]:
                    break
        return packets

    def _evolve(self, start, now):
        previous = FORM_AURAS[self.stage]
        self.info["songoku_stage"] = self.stage + 1
        self.cooldowns[10] = now + self.skill_cooldown(EVOLUTION_LOCKOUT, 10)
        self.evolution_unlocked = self.evolution_requirement_met(now)
        packets = super().remove_buff(previous, now) if previous else []
        packets.extend(self._buff(FORM_AURAS[self.stage], now, duration=-1))
        packets.extend((self._cooldown(10), scene(skills=(self._skill_event(EVOLUTION, start, start),))))
        raw = self.combat_stat("iEgAtk", now) * BURST_DAMAGE
        for target in enemies(self, area=True):
            origin = target.position_at(now)
            if math.dist(start, origin) > BURST_RADIUS:
                continue
            packets.extend(self.damage(raw, now, target=target, school="energy")[0])
            if self.arena.pk and self.arena.pk["finished"]:
                break
            if target.alive and not target.cc_immune(now):
                origin, stopped = prepare_displacement(target, now)
                packets.extend(stopped)
                bearing = origin if origin != start else (start[0] + 1, start[1])
                dest = aimed(start, bearing, math.dist(start, origin) + BURST_PUSH, fixed=True)
                duration = target._set_motion(origin, dest, 720, now, kind=1)
                target.forced_until = now + duration
                packets.append(scene(moves=(target._move_event(target.motion[1], 720, 1),)))
        return packets

    def _event(self, now, kind, data):
        if kind == "goku_aura":
            if not self.alive or data[0] != self.generation:
                return []
            self._queue(now + 1000, kind, *data)
            return self._aura(now)
        if kind == "goku_beam":
            return self._release_beam(data[0], now)
        if kind == "goku_teleport":
            cast, = data
            if self.teleport is not cast or not self.alive:
                return []
            self.teleport = None
            target = self.arena.actors.get(cast["target"])
            if not target or not target.alive or target.generation != cast["target_generation"]:
                return []
            dest = self.blink_destination(self.position_at(now), target.position_at(now))
            self.position, self.motion, self.forced_until = dest, None, now
            packets = [scene(moves=(self._move_event(dest, 0, 5),))]
            if target.camp != self.camp:
                packets.extend(self.damage(cast["power"] * 2, now, target=target, school="energy")[0])
                packets.extend(self._buff(316213, now, target.id))
            return packets
        return super()._event(now, kind, data)

    def cast(self, slot, start, dest, target_id, now):
        if (slot not in self.SLOT_SKILLS or self.blocked("attack", now)
                or self.skill_sealed(slot, now) or self.cooldowns[slot] > now):
            return []
        if slot == 10:
            return self._evolve(start, now) if self.evolution_requirement_met(now) else []
        if slot == 1:
            target = self.arena.actors.get(target_id)
            if (self.teleport or not target or not target.alive or target.is_untargetable()
                    or target.info.get("npc_template") or math.dist(start, target.position_at(now)) > TELEPORT_RANGE):
                return []
            if target.camp != self.camp:
                from bangbang.ai.legacy_policy import team_visible
                if not team_visible(self.arena, self, target, now):
                    return []
            self.cooldowns[slot] = now + self.skill_cooldown(TELEPORT_COOLDOWN, slot)
            self.teleport = dict(target=target.id, target_generation=target.generation,
                                 power=self.combat_stat("iEgAtk", now))
            self._queue(now + TELEPORT_WINDUP, "goku_teleport", self.teleport)
            return [self._cooldown(slot), scene(skills=(self._skill_event(TELEPORT, start, dest, target_id),)),
                    *self._buff(316201, now, target.id, duration=TELEPORT_WINDUP)]
        if start == dest:
            return []
        if slot == 0:
            self.cooldowns[slot] = now + self.skill_cooldown(self.fire_interval(now), slot)
            scale, multiplier = FORMS[self.stage][-2:]
            return self.shoot(KI_TEMPLATES[self.stage], start, dest, now,
                              self.combat_stat("iEgAtk", now) * multiplier, school="energy", basic=True,
                              projectile_radius=KI_HALF_WIDTH * scale) + [self._cooldown(slot)]
        if self.teleport:
            return []
        self.cooldowns[slot] = now + self.skill_cooldown(BEAM_COOLDOWN, slot)
        origin, packets = prepare_displacement(self, now, interrupt=False, cancel_motion=True)
        bearing = (origin[0] + dest[0] - start[0], origin[1] + dest[1] - start[1])
        muzzle, endpoint = self._beam_line(origin, bearing, self.stage, now)
        packets.append(self._cooldown(slot))
        packets.extend(CastPreparation.begin_windup(
            self, slot, BEAM, BEAM_WINDUP, muzzle, endpoint, 0, "goku_beam",
            {"origin": origin, "bearing": bearing, "stage": self.stage}, now, lock_movement=False,
        ))
        return packets
