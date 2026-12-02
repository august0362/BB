"""Authoritative headless simulation scenarios for B, S, and P evaluation (Phase 7).

Reuses the real `SimulationWorld` (`server/bangbang/engine/headless.py`) under the
`pvp_competitive` ruleset. Never creates a simplified second combat engine.
"""
from __future__ import annotations

from dataclasses import dataclass, field
import math
from pathlib import Path
import struct
import sys
from typing import Any, Mapping, Sequence

REPO_ROOT = Path(__file__).resolve().parents[2]
SERVER_DIR = REPO_ROOT / "server"
if str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))

from bangbang.engine.combat_math import D
from bangbang.engine.headless import HeadlessMatchConfig, SimulationWorld

# Controlled reference opponent & teammate pool spanning roles (all Lv6 competitive):
# Gundam (10000019, Fighter/Balanced), Iron Man (10000001, Mage), Panda (10000003, Defender),
# Sniper (10000101, Marksman), Chopper (10000029, Support).
REFERENCE_TANK_ID = 10000019  # Gundam — clean baseline projectile tank
REFERENCE_TEAMMATES_2 = (10000003, 10000001)  # Panda + Iron Man
REFERENCE_TEAMMATES_4 = (10000003, 10000001, 10000101, 10000029)
REFERENCE_OPPONENTS_1V1 = (10000019, 10000001, 10000003)

# Default scenario weights for B = 200 * weighted_expected_match_score
DEFAULT_B_SCENARIO_WEIGHTS: dict[str, float] = {
    "stationary_1v1": 0.12,
    "open_move_1v1": 0.14,
    "evasion_1v1": 0.12,
    "kite_pursuit_1v1": 0.12,
    "obstacles_1v1": 0.12,
    "team_3v3": 0.14,
    "team_5v5": 0.12,
    "objective_3v3": 0.12,
}

# Alternative weight profiles for sensitivity reporting (Phase 7.2)
ALT_B_SCENARIO_WEIGHTS: dict[str, dict[str, float]] = {
    "team_heavy": {
        "stationary_1v1": 0.05,
        "open_move_1v1": 0.08,
        "evasion_1v1": 0.07,
        "kite_pursuit_1v1": 0.08,
        "obstacles_1v1": 0.07,
        "team_3v3": 0.25,
        "team_5v5": 0.20,
        "objective_3v3": 0.20,
    },
    "duel_heavy": {
        "stationary_1v1": 0.20,
        "open_move_1v1": 0.20,
        "evasion_1v1": 0.18,
        "kite_pursuit_1v1": 0.18,
        "obstacles_1v1": 0.14,
        "team_3v3": 0.04,
        "team_5v5": 0.03,
        "objective_3v3": 0.03,
    },
}

# Maps warmed for offline balance evaluation
BALANCE_MAP_IDS: tuple[int, ...] = (7, 19, 20)

_COMPASS: tuple[tuple[int, float, float], ...] = (
    (0, -0.70710678, -0.70710678),
    (1, 0.0, -1.0),
    (2, 0.70710678, -0.70710678),
    (3, 1.0, 0.0),
    (4, 0.70710678, 0.70710678),
    (5, 0.0, 1.0),
    (6, -0.70710678, 0.70710678),
    (7, -1.0, 0.0),
)


def _dir_for_vec(dx: float, dy: float) -> int:
    if abs(dx) < 1e-6 and abs(dy) < 1e-6:
        return 8
    best_d = 8
    best_dot = -2.0
    for d, vx, vy in _COMPASS:
        dot = dx * vx + dy * vy
        if dot > best_dot:
            best_dot = dot
            best_d = d
    return best_d


def _move_pkt(scene_id: int, pos: tuple[int, int], direction: int) -> tuple[int, bytes]:
    x = max(0, min(65535, int(round(pos[0]))))
    y = max(0, min(65535, int(round(pos[1]))))
    return (501, struct.pack("<HHBI", x, y, int(direction), int(scene_id)))


def _basic_pkt(scene_id: int, start: tuple[int, int], dest: tuple[int, int]) -> tuple[int, bytes]:
    sx = max(-32768, min(32767, int(round(start[0]))))
    sy = max(-32768, min(32767, int(round(start[1]))))
    dx = max(-32768, min(32767, int(round(dest[0]))))
    dy = max(-32768, min(32767, int(round(dest[1]))))
    return (510, struct.pack("<Ihhhh", int(scene_id), sx, sy, dx, dy))


def _place_for_micro_duel(arena: Any, distance: int = 280) -> None:
    """Place two 1v1 duelists symmetrically in an open area of map 20."""
    actors = [a for a in arena.actors.values() if not a.info.get("npc_template")]
    if len(actors) != 2:
        return
    a1, a2 = sorted(actors, key=lambda a: a.camp)
    cx, cy = arena.geometry.width // 2, arena.geometry.height // 2
    half = distance // 2
    p1 = arena.free_position((cx - half, cy), arena.clock()) or (cx - half, cy)
    p2 = arena.free_position((cx + half, cy), arena.clock()) or (cx + half, cy)
    for actor, pos in ((a1, p1), (a2, p2)):
        actor.position = tuple(int(round(v)) for v in pos)
        actor.spawn = actor.position
        actor.motion = None


def _micro_policy_commands(
    arena: Any,
    actor: Any,
    enemy: Any,
    now: int,
    mode: str,
    step_idx: int,
) -> list[tuple[int, bytes]]:
    """Deterministic symmetric micro-policies for stationary, evasion, and kiting duels."""
    if not actor.alive or not enemy.alive:
        return []
    pos = actor.position_at(now)
    epos = enemy.position_at(now)
    dx = epos[0] - pos[0]
    dy = epos[1] - pos[1]
    dist = math.hypot(dx, dy)
    fire_range = float(actor.stats.get("nFireRange", 480))
    can_step = actor.motion is None or now >= actor.motion[3] - 20
    cmds: list[tuple[int, bytes]] = []

    if mode == "stationary_1v1":
        # Walk into firing range if needed, then stand still and fire on cooldown.
        if dist > max(120.0, fire_range * 0.90) and can_step:
            cmds.append(_move_pkt(arena.scene_id, pos, _dir_for_vec(dx, dy)))
        if dist <= fire_range * 1.02 and now >= actor.cooldowns.get(0, 0):
            cmds.append(_basic_pkt(arena.scene_id, pos, epos))
        return cmds

    if mode == "evasion_1v1":
        # Strafe perpendicular to opponent while firing basics; dodging genuinely tests projectile & move speed.
        if can_step:
            sign = 1.0 if ((step_idx // 24) % 2 == 0) else -1.0
            if dist > max(140.0, fire_range * 0.88):
                mvx, mvy = dx * 0.65 - dy * 0.75 * sign, dy * 0.65 + dx * 0.75 * sign
            elif dist < 180.0:
                mvx, mvy = -dx * 0.55 - dy * 0.83 * sign, -dy * 0.55 + dx * 0.83 * sign
            else:
                mvx, mvy = -dy * sign, dx * sign
            cmds.append(_move_pkt(arena.scene_id, pos, _dir_for_vec(mvx, mvy)))
        if dist <= fire_range * 1.02 and now >= actor.cooldowns.get(0, 0):
            cmds.append(_basic_pkt(arena.scene_id, pos, epos))
        return cmds

    if mode == "kite_pursuit_1v1":
        # Maintain preferred range (~86% of own fire_range): kite back if enemy is closer,
        # pursue aggressively if enemy is farther.
        if can_step:
            preferred = max(160.0, fire_range * 0.86)
            if dist > preferred + 28.0:
                cmds.append(_move_pkt(arena.scene_id, pos, _dir_for_vec(dx, dy)))
            elif dist < preferred - 36.0:
                sign = 1.0 if ((step_idx // 28) % 2 == 0) else -1.0
                mvx = -dx * 0.85 - dy * 0.35 * sign
                mvy = -dy * 0.85 + dx * 0.35 * sign
                cmds.append(_move_pkt(arena.scene_id, pos, _dir_for_vec(mvx, mvy)))
            else:
                sign = 1.0 if ((step_idx // 28) % 2 == 0) else -1.0
                cmds.append(_move_pkt(arena.scene_id, pos, _dir_for_vec(-dy * sign, dx * sign)))
        if dist <= fire_range * 1.02 and now >= actor.cooldowns.get(0, 0):
            cmds.append(_basic_pkt(arena.scene_id, pos, epos))
        return cmds

    return cmds


@dataclass
class MatchTelemetry:
    scenario: str
    seed: int
    test_camp: int
    winner: int
    match_score: float  # 1.0 win, 0.5 draw, 0.0 loss for test_camp
    ticks: int
    scores: dict[int, int]
    actor_metrics: dict[int, dict[str, float]] = field(default_factory=dict)


def _install_telemetry_wrappers(arena: Any) -> dict[int, dict[str, float]]:
    """Attach lightweight offline telemetry counters to non-NPC tank actors."""
    metrics: dict[int, dict[str, float]] = {}
    for aid, actor in arena.actors.items():
        if actor.info.get("npc_template"):
            continue
        m = {
            "camp": float(actor.camp),
            "tank_id": float(actor.info["tank_id"]),
            "healing_done": 0.0,
            "shielding_granted": 0.0,
            "alive_ticks": 0.0,
            "total_ticks": 0.0,
        }
        metrics[aid] = m

        orig_restore = actor.restore_hp
        def _wrap_restore(amount, now, _orig=orig_restore, _a=actor, _m=m):
            before = float(_a.hp)
            pkts = _orig(amount, now)
            after = float(_a.hp)
            if after > before:
                _m["healing_done"] += after - before
            return pkts
        actor.restore_hp = _wrap_restore

        orig_shield = actor.add_shield
        def _wrap_shield(template, amount, now, *args, _orig=orig_shield, _a=actor, _m=m, **kwargs):
            before = sum(float(s.remaining) for s in _a.shields if s.expires_ms > now)
            pkts = _orig(template, amount, now, *args, **kwargs)
            after = sum(float(s.remaining) for s in _a.shields if s.expires_ms > now)
            if after > before:
                _m["shielding_granted"] += after - before
            return pkts
        actor.add_shield = _wrap_shield
    return metrics


def _apply_skill_perturbation(actor: Any, perturbation: Mapping[str, float] | None) -> None:
    """Apply controlled offline parameter perturbations (e.g. +/-10%) for Phase 7.3 S sensitivity."""
    if not perturbation:
        return
    dmg_mult = float(perturbation.get("skill_damage_mult", 1.0))
    cd_mult = float(perturbation.get("skill_cooldown_mult", 1.0))
    heal_mult = float(perturbation.get("heal_mult", 1.0))
    shield_mult = float(perturbation.get("shield_mult", 1.0))
    dur_mult = float(perturbation.get("buff_duration_mult", 1.0))

    if abs(dmg_mult - 1.0) > 1e-6:
        orig_dmg = actor.damage
        def _wrap_dmg(raw, now, *args, basic=False, _orig=orig_dmg, _mult=D(str(dmg_mult)), **kwargs):
            if not basic:
                raw = D(raw) * _mult
            return _orig(raw, now, *args, basic=basic, **kwargs)
        actor.damage = _wrap_dmg

    if abs(cd_mult - 1.0) > 1e-6:
        orig_cd = actor.skill_cooldown
        def _wrap_cd(duration, slot=None, _orig=orig_cd, _mult=cd_mult):
            res = _orig(duration, slot)
            if slot != 0 and res > 0:
                return max(1, int(round(res * _mult)))
            return res
        actor.skill_cooldown = _wrap_cd

    if abs(heal_mult - 1.0) > 1e-6:
        orig_restore = actor.restore_hp
        def _wrap_heal(amount, now, _orig=orig_restore, _mult=D(str(heal_mult))):
            return _orig(D(amount) * _mult, now)
        actor.restore_hp = _wrap_heal

    if abs(shield_mult - 1.0) > 1e-6:
        orig_shield = actor.add_shield
        def _wrap_sh(template, amount, now, *args, _orig=orig_shield, _mult=D(str(shield_mult)), **kwargs):
            return _orig(template, D(amount) * _mult, now, *args, **kwargs)
        actor.add_shield = _wrap_sh

    if abs(dur_mult - 1.0) > 1e-6:
        orig_buff = actor._buff
        def _wrap_buff(template, now, owner=None, *, duration=None, stacks=None, refresh=False, _orig=orig_buff, _mult=dur_mult):
            if duration is not None and duration > 0:
                duration = max(1, int(round(duration * _mult)))
            return _orig(template, now, owner, duration=duration, stacks=stacks, refresh=refresh)
        actor._buff = _wrap_buff


def run_match(
    *,
    scenario: str,
    camp1_tanks: Sequence[int],
    camp2_tanks: Sequence[int],
    test_camp: int = 1,
    seed: int = 0,
    bot_ai: str = "legacy",
    step_ms: int = 50,
    max_steps: int = 1200,
    disable_skills: bool = False,
    disabled_slots: tuple[int, ...] = (),
    disable_passives: bool = False,
    disable_map_buffs: bool = True,
    enable_crystals: bool = False,
    enable_supplementary: bool = False,
    custom_base_stats: Mapping[Any, Mapping[str, Any]] | None = None,
    target_perturbation: Mapping[str, float] | None = None,
    perturb_camp: int | None = None,
    map_id_override: int | None = None,
) -> MatchTelemetry:
    """Execute one deterministic headless match and return authoritative score + telemetry."""
    is_micro = scenario in ("stationary_1v1", "evasion_1v1", "kite_pursuit_1v1")
    if map_id_override is not None:
        map_id = int(map_id_override)
    elif scenario in ("stationary_1v1", "open_move_1v1", "evasion_1v1", "kite_pursuit_1v1"):
        map_id = 20
    elif scenario == "objective_3v3":
        map_id = 7
    else:
        map_id = 19

    team_size = len(camp1_tanks)
    assert len(camp2_tanks) == team_size

    cfg = HeadlessMatchConfig(
        map_id=map_id,
        team_size=team_size,
        rl_actors_camp1=1 if is_micro else 1,
        rl_actors_camp2=1 if is_micro else 0,
        camp1_tanks=tuple(int(t) for t in camp1_tanks),
        camp2_tanks=tuple(int(t) for t in camp2_tanks),
        bot_ai=bot_ai,
        bot_guild=enable_supplementary,
        bot_crystals=enable_crystals,
        bot_military=False,
        rl_guild=enable_supplementary,
        rl_crystals=enable_crystals,
        rl_military=False,
        bot_attacks=not is_micro,
        step_ms=step_ms,
        max_steps=max_steps,
        ruleset="pvp_competitive",
        disable_skills=disable_skills,
        disabled_slots=disabled_slots,
        disable_passives=disable_passives,
        disable_map_buffs=disable_map_buffs,
        custom_base_stats=custom_base_stats,
    )

    world = SimulationWorld()
    res = world.reset(cfg, seed=seed)
    arena = world.arena

    if is_micro:
        _place_for_micro_duel(arena, distance=280 if scenario == "stationary_1v1" else 400)
    else:
        # Make slot 1 use the exact same bot AI controller as all other actors for 100% parity!
        arena.actors[1].info["human"] = False
        arena.bot_attacks = True

    metrics = _install_telemetry_wrappers(arena)
    if target_perturbation and perturb_camp in (1, 2):
        # Perturb the primary evaluated actor (first actor on perturb_camp).
        camp_actors = sorted(
            (a for a in arena.actors.values() if not a.info.get("npc_template") and a.camp == perturb_camp),
            key=lambda a: a.id,
        )
        if camp_actors:
            _apply_skill_perturbation(camp_actors[0], target_perturbation)

    # Identify micro-duelists once
    duel_a1 = duel_a2 = None
    if is_micro:
        tanks = sorted(
            (a for a in arena.actors.values() if not a.info.get("npc_template")),
            key=lambda a: a.camp,
        )
        if len(tanks) == 2:
            duel_a1, duel_a2 = tanks

    for step_idx in range(max_steps):
        if res.done:
            break
        cmds = None
        if is_micro and duel_a1 is not None and duel_a2 is not None:
            now = world.clock.now
            c1 = _micro_policy_commands(arena, duel_a1, duel_a2, now, scenario, step_idx)
            c2 = _micro_policy_commands(arena, duel_a2, duel_a1, now, scenario, step_idx)
            cmds = {}
            if c1:
                cmds[duel_a1.id] = c1
            if c2:
                cmds[duel_a2.id] = c2
        res = world.step(cmds)
        for aid, m in metrics.items():
            m["total_ticks"] += 1.0
            if arena.actors[aid].alive:
                m["alive_ticks"] += 1.0

        # Micro-duel early termination on first kill (clean duel resolution!)
        if is_micro and not res.done:
            s1, s2 = res.scores.get(1, 0), res.scores.get(2, 0)
            if s1 > 0 or s2 > 0:
                break

    # Resolve final match score for test_camp (win=1.0, draw=0.5, loss=0.0)
    s1 = int(res.scores.get(1, 0))
    s2 = int(res.scores.get(2, 0))
    winner = int(res.winner)
    if winner not in (1, 2):
        if s1 > s2:
            winner = 1
        elif s2 > s1:
            winner = 2
        else:
            # Tie-break only if both teams have zero score on a timed-out duel:
            # check damage dealt ratio ONLY if strictly separated by >5%, else exact draw 0.5.
            dmg = {1: 0.0, 2: 0.0}
            pk_stats = (arena.pk or {}).get("stats", {})
            for aid, row in pk_stats.items():
                if aid in arena.actors:
                    dmg[arena.actors[aid].camp] += float(row[6])
            total_dmg = dmg[1] + dmg[2]
            if is_micro and total_dmg > 0 and abs(dmg[1] - dmg[2]) / total_dmg > 0.05:
                winner = 1 if dmg[1] > dmg[2] else 2
            else:
                winner = 0

    if winner == test_camp:
        match_score = 1.0
    elif winner == 0:
        match_score = 0.5
    else:
        match_score = 0.0

    pk_stats = (arena.pk or {}).get("stats", {})
    for aid, m in metrics.items():
        row = pk_stats.get(aid)
        if row:
            m["deaths"] = float(row[0])
            m["kills"] = float(row[2])
            m["assists"] = float(row[3])
            m["damage_dealt"] = float(row[6])
            m["structure_damage"] = float(row[7])
            m["damage_taken"] = float(row[13])
        m["survival_ratio"] = round(m["alive_ticks"] / max(1.0, m["total_ticks"]), 4)
        m["objective_score"] = float(res.scores.get(int(m["camp"]), 0))

    return MatchTelemetry(
        scenario=scenario,
        seed=seed,
        test_camp=test_camp,
        winner=winner,
        match_score=match_score,
        ticks=res.tick,
        scores={1: s1, 2: s2},
        actor_metrics=metrics,
    )
