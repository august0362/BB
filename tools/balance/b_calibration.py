"""Phase 7.2 — B (Base Balance Score) synthetic calibration & formula discovery.

Runs on the actual headless engine (`SimulationWorld`) with skills, passives,
crystals, supplementary skills, external progression, and map buffs disabled.
Supports resumable JSONL checkpoints and parallel CPU worker pools.
"""
from __future__ import annotations

import argparse
from concurrent.futures import ProcessPoolExecutor, as_completed
import hashlib
import json
import math
from pathlib import Path
import random
import sys
import time
from typing import Any, Mapping, Sequence

import numpy as np

TOOL_DIR = Path(__file__).resolve().parent
if str(TOOL_DIR) not in sys.path:
    sys.path.insert(0, str(TOOL_DIR))

from b_formula import (
    ReferenceProfile,
    analytical_b0,
    fit_and_compare_b_models,
    local_sensitivity,
    predict_b,
)
from sim_scenarios import (
    ALT_B_SCENARIO_WEIGHTS,
    BALANCE_MAP_IDS,
    DEFAULT_B_SCENARIO_WEIGHTS,
    REFERENCE_OPPONENTS_1V1,
    REFERENCE_TANK_ID,
    REFERENCE_TEAMMATES_2,
    REFERENCE_TEAMMATES_4,
    run_match,
)

# Plain single-projectile basic-attack carriers (zero special basic procs when passives/skills off)
PHYSICAL_CARRIER_ID = 10000019  # Gundam (active physical basic projectile)
ENERGY_CARRIER_ID = 10000029    # Chopper (energy basic projectile)


def derive_sampling_domain(roster_path: Path) -> dict[str, tuple[float, float]]:
    """Derive valid realistic Lv6 attribute bounds directly from the authoritative roster."""
    roster = json.loads(roster_path.read_text(encoding="utf-8"))
    tanks = roster["tanks"]

    def _bounds(key: str, *, school_filter: str | None = None) -> tuple[float, float]:
        vals = []
        for t in tanks:
            if school_filter and t["basic_attack"]["actual_school"] != school_filter:
                continue
            v = float(t["levels"]["6"][key])
            if v > 0:
                vals.append(v)
        return (min(vals), max(vals))

    return {
        "hp": _bounds("hp"),
        "physical_attack": _bounds("physical_attack", school_filter="physical"),
        "energy_attack": _bounds("energy_attack", school_filter="energy"),
        "physical_armor": _bounds("physical_armor"),
        "energy_armor": _bounds("energy_armor"),
        "physical_pen": _bounds("physical_pen", school_filter="physical"),
        "energy_pen": _bounds("energy_pen", school_filter="energy"),
        "fire_interval_ms": _bounds("fire_interval_ms"),
        "move_speed": _bounds("move_speed"),
        "fire_range": _bounds("fire_range"),
    }


def generate_synthetic_configs(
    domain: Mapping[str, tuple[float, float]],
    *,
    n_configs: int = 48,
    seed: int = 2026,
) -> list[dict[str, Any]]:
    """Generate stratified Latin-hypercube synthetic tank configs + controlled interaction probes."""
    rng = random.Random(seed)
    configs: list[dict[str, Any]] = []

    # 1. Stratified LHS samples across realistic roster ranges (balanced physical & energy)
    keys = (
        "hp",
        "primary_attack",
        "physical_armor",
        "energy_armor",
        "primary_pen",
        "fire_interval_ms",
        "move_speed",
        "fire_range",
    )
    n_lhs = max(8, n_configs - 8)
    strata: dict[str, list[float]] = {}
    for k in keys:
        bins = [(i + rng.random()) / n_lhs for i in range(n_lhs)]
        rng.shuffle(bins)
        strata[k] = bins

    def lerp(bounds: tuple[float, float], u: float) -> int:
        lo, hi = bounds
        return int(round(lo + (hi - lo) * u))

    for i in range(n_lhs):
        school = "physical" if (i % 2 == 0) else "energy"
        atk_bounds = domain["physical_attack"] if school == "physical" else domain["energy_attack"]
        pen_bounds = domain["physical_pen"] if school == "physical" else domain["energy_pen"]
        atk_val = lerp(atk_bounds, strata["primary_attack"][i])
        pen_val = lerp(pen_bounds, strata["primary_pen"][i])
        cfg = {
            "config_id": f"syn_lhs_{i:03d}",
            "basic_school": school,
            "carrier_tank_id": PHYSICAL_CARRIER_ID if school == "physical" else ENERGY_CARRIER_ID,
            "hp": lerp(domain["hp"], strata["hp"][i]),
            "physical_attack": atk_val if school == "physical" else 150,
            "energy_attack": atk_val if school == "energy" else 150,
            "physical_armor": lerp(domain["physical_armor"], strata["physical_armor"][i]),
            "energy_armor": lerp(domain["energy_armor"], strata["energy_armor"][i]),
            "physical_pen": pen_val if school == "physical" else 18,
            "energy_pen": pen_val if school == "energy" else 18,
            "fire_interval_ms": lerp(domain["fire_interval_ms"], strata["fire_interval_ms"][i]),
            "move_speed": lerp(domain["move_speed"], strata["move_speed"][i]),
            "fire_range": lerp(domain["fire_range"], strata["fire_range"][i]),
            "proj_speed": 686.0 if school == "physical" else 565.0,
        }
        configs.append(cfg)

    # 2. Controlled interaction probes around the reference midpoint (isolate DPS/EHP/Range/Speed)
    ref = ReferenceProfile()
    base_probe = {
        "basic_school": "physical",
        "carrier_tank_id": PHYSICAL_CARRIER_ID,
        "hp": int(ref.ref_hp),
        "physical_attack": int(ref.ref_attack),
        "energy_attack": 150,
        "physical_armor": int(ref.ref_phys_armor),
        "energy_armor": int(ref.ref_eng_armor),
        "physical_pen": int(ref.ref_phys_pen),
        "energy_pen": 18,
        "fire_interval_ms": int(ref.ref_fire_interval_ms),
        "move_speed": int(ref.ref_move_speed),
        "fire_range": int(ref.ref_fire_range),
        "proj_speed": 686.0,
    }
    probes = [
        ("syn_probe_ref", {}),
        ("syn_probe_high_hp", {"hp": 5800}),
        ("syn_probe_high_dps", {"physical_attack": 370, "fire_interval_ms": 620}),
        ("syn_probe_high_armor", {"physical_armor": 300, "energy_armor": 300}),
        ("syn_probe_glass_kiter", {"hp": 3100, "physical_attack": 360, "move_speed": 182, "fire_range": 540}),
        ("syn_probe_slow_bruiser", {"hp": 6200, "physical_armor": 260, "move_speed": 152, "fire_range": 350}),
        ("syn_probe_fast_pen", {"physical_pen": 58, "fire_interval_ms": 520, "move_speed": 180}),
        ("syn_probe_energy_ref", {"basic_school": "energy", "carrier_tank_id": ENERGY_CARRIER_ID, "energy_attack": int(ref.ref_attack), "energy_pen": int(ref.ref_eng_pen), "proj_speed": 565.0}),
    ]
    for cid, overrides in probes[: max(0, n_configs - n_lhs)]:
        c = dict(base_probe, config_id=cid)
        c.update(overrides)
        configs.append(c)

    return configs


def _config_to_stat_overrides(cfg: Mapping[str, Any]) -> dict[str, str]:
    return {
        "iHp": str(int(cfg["hp"])),
        "iAttack": str(int(cfg["physical_attack"])),
        "iEgAtk": str(int(cfg["energy_attack"])),
        "iArmor": str(int(cfg["physical_armor"])),
        "iEgArmor": str(int(cfg["energy_armor"])),
        "iCentesis": str(int(cfg["physical_pen"])),
        "iEgCtsis": str(int(cfg["energy_pen"])),
        "iFireInterv": str(int(cfg["fire_interval_ms"])),
        "iSpeed": str(int(cfg["move_speed"])),
        "nFireRange": str(int(cfg["fire_range"])),
    }


_WORKER_WARMED = False


def _ensure_worker_warm(db_path: str | None = None) -> None:
    global _WORKER_WARMED
    if _WORKER_WARMED:
        return
    repo_root = Path(__file__).resolve().parents[2]
    server_dir = str(repo_root / "server")
    if server_dir not in sys.path:
        sys.path.insert(0, server_dir)
    from bangbang.engine.headless import SimulationWorld

    SimulationWorld.warmup(map_ids=BALANCE_MAP_IDS, db_path=db_path)
    _WORKER_WARMED = True


def evaluate_single_config(
    cfg: Mapping[str, Any],
    *,
    seeds: Sequence[int] = (11, 23),
    step_ms: int = 50,
    micro_max_steps: int = 600,
    team_max_steps: int = 1200,
    db_path: str | None = None,
) -> dict[str, Any]:
    """Evaluate one tank configuration across all 8 B-calibration scenarios with side swaps."""
    _ensure_worker_warm(db_path)

    carrier = int(cfg["carrier_tank_id"])
    stat_overrides = _config_to_stat_overrides(cfg)
    scenario_scores: dict[str, list[float]] = {k: [] for k in DEFAULT_B_SCENARIO_WEIGHTS}
    total_matches = 0
    total_ticks = 0
    t0 = time.perf_counter()

    # Build controlled matchups for each scenario (with side swaps camp1 <-> camp2!)
    for seed_idx, seed in enumerate(seeds):
        opp_1v1 = REFERENCE_OPPONENTS_1V1[seed_idx % len(REFERENCE_OPPONENTS_1V1)]
        bot_policy = "legacy" if (seed_idx % 2 == 0) else "elite_v1"

        for test_camp in (1, 2):
            # 1-5: 1v1 scenarios (stationary, open_move, evasion, kite_pursuit, obstacles)
            c1_1v1 = (carrier,) if test_camp == 1 else (opp_1v1,)
            c2_1v1 = (opp_1v1,) if test_camp == 1 else (carrier,)
            custom_1v1 = {f"camp{test_camp}": stat_overrides}

            for sc in ("stationary_1v1", "evasion_1v1", "kite_pursuit_1v1", "open_move_1v1", "obstacles_1v1"):
                ms = micro_max_steps if sc in ("stationary_1v1", "evasion_1v1", "kite_pursuit_1v1") else team_max_steps
                res = run_match(
                    scenario=sc,
                    camp1_tanks=c1_1v1,
                    camp2_tanks=c2_1v1,
                    test_camp=test_camp,
                    seed=seed * 31 + test_camp,
                    bot_ai=bot_policy,
                    step_ms=step_ms,
                    max_steps=ms,
                    disable_skills=True,
                    disable_passives=True,
                    disable_map_buffs=True,
                    enable_crystals=False,
                    enable_supplementary=False,
                    custom_base_stats=custom_1v1,
                )
                scenario_scores[sc].append(res.match_score)
                total_matches += 1
                total_ticks += res.ticks

            # 6 & 8: 3v3 & objective_3v3 (identical controlled teammates on both teams;
            # actor_id 1 or 4 gets custom_base_stats so teammate stats are untouched!)
            team_test_3 = (carrier,) + REFERENCE_TEAMMATES_2
            team_ref_3 = (REFERENCE_TANK_ID,) + REFERENCE_TEAMMATES_2
            c1_3 = team_test_3 if test_camp == 1 else team_ref_3
            c2_3 = team_ref_3 if test_camp == 1 else team_test_3
            target_actor_3 = 1 if test_camp == 1 else 4
            custom_3 = {target_actor_3: stat_overrides}

            for sc in ("team_3v3", "objective_3v3"):
                res = run_match(
                    scenario=sc,
                    camp1_tanks=c1_3,
                    camp2_tanks=c2_3,
                    test_camp=test_camp,
                    seed=seed * 37 + test_camp,
                    bot_ai=bot_policy,
                    step_ms=step_ms,
                    max_steps=team_max_steps,
                    disable_skills=True,
                    disable_passives=True,
                    disable_map_buffs=True,
                    enable_crystals=False,
                    enable_supplementary=False,
                    custom_base_stats=custom_3,
                )
                scenario_scores[sc].append(res.match_score)
                total_matches += 1
                total_ticks += res.ticks

            # 7: 5v5 (4 controlled teammates identical on both teams)
            team_test_5 = (carrier,) + REFERENCE_TEAMMATES_4
            team_ref_5 = (REFERENCE_TANK_ID,) + REFERENCE_TEAMMATES_4
            c1_5 = team_test_5 if test_camp == 1 else team_ref_5
            c2_5 = team_ref_5 if test_camp == 1 else team_test_5
            target_actor_5 = 1 if test_camp == 1 else 6
            custom_5 = {target_actor_5: stat_overrides}

            res = run_match(
                scenario="team_5v5",
                camp1_tanks=c1_5,
                camp2_tanks=c2_5,
                test_camp=test_camp,
                seed=seed * 41 + test_camp,
                bot_ai=bot_policy,
                step_ms=step_ms,
                max_steps=team_max_steps,
                disable_skills=True,
                disable_passives=True,
                disable_map_buffs=True,
                enable_crystals=False,
                enable_supplementary=False,
                custom_base_stats=custom_5,
            )
            scenario_scores["team_5v5"].append(res.match_score)
            total_matches += 1
            total_ticks += res.ticks

    means = {sc: round(sum(vals) / max(1, len(vals)), 4) for sc, vals in scenario_scores.items()}
    weighted_score = sum(means[sc] * w for sc, w in DEFAULT_B_SCENARIO_WEIGHTS.items())
    b_target = round(200.0 * weighted_score, 4)

    alt_b = {
        name: round(200.0 * sum(means[sc] * w for sc, w in weights.items()), 4)
        for name, weights in ALT_B_SCENARIO_WEIGHTS.items()
    }

    return {
        "config_id": str(cfg["config_id"]),
        "config": dict(cfg),
        "b0_analytical": round(analytical_b0(cfg), 4),
        "b_target": b_target,
        "alt_weight_b": alt_b,
        "scenario_expected_scores": means,
        "matches": total_matches,
        "ticks": total_ticks,
        "elapsed_s": round(time.perf_counter() - t0, 3),
    }


def _worker_task(args: tuple[dict[str, Any], tuple[int, ...], int, int, int, str | None]) -> dict[str, Any]:
    cfg, seeds, step_ms, micro_steps, team_steps, db_path = args
    return evaluate_single_config(
        cfg,
        seeds=seeds,
        step_ms=step_ms,
        micro_max_steps=micro_steps,
        team_max_steps=team_steps,
        db_path=db_path,
    )


def run_b_calibration(
    *,
    roster_path: Path,
    out_dir: Path,
    n_configs: int = 40,
    seeds: Sequence[int] = (11, 23),
    step_ms: int = 50,
    micro_max_steps: int = 600,
    team_max_steps: int = 1200,
    workers: int = 1,
    db_path: str | None = None,
) -> dict[str, Any]:
    """Run resumable B calibration dataset generation, formula fitting, and roster B scoring."""
    out_dir.mkdir(parents=True, exist_ok=True)
    jsonl_path = out_dir / "b_calibration_dataset.jsonl"

    domain = derive_sampling_domain(roster_path)
    configs = generate_synthetic_configs(domain, n_configs=n_configs, seed=2026)

    # Load completed checkpoint records if resuming
    completed: dict[str, dict[str, Any]] = {}
    if jsonl_path.exists():
        for line in jsonl_path.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line:
                continue
            rec = json.loads(line)
            completed[str(rec["config_id"])] = rec

    pending = [c for c in configs if str(c["config_id"]) not in completed]
    t0 = time.perf_counter()

    if pending:
        seed_tuple = tuple(int(s) for s in seeds)
        if workers <= 1:
            for cfg in pending:
                rec = evaluate_single_config(
                    cfg,
                    seeds=seed_tuple,
                    step_ms=step_ms,
                    micro_max_steps=micro_max_steps,
                    team_max_steps=team_max_steps,
                    db_path=db_path,
                )
                completed[rec["config_id"]] = rec
                with jsonl_path.open("a", encoding="utf-8") as fh:
                    fh.write(json.dumps(rec, ensure_ascii=False) + "\n")
        else:
            task_args = [
                (cfg, seed_tuple, step_ms, micro_max_steps, team_max_steps, db_path)
                for cfg in pending
            ]
            with ProcessPoolExecutor(max_workers=workers) as ex:
                futs = [ex.submit(_worker_task, arg) for arg in task_args]
                for fut in as_completed(futs):
                    rec = fut.result()
                    completed[rec["config_id"]] = rec
                    with jsonl_path.open("a", encoding="utf-8") as fh:
                        fh.write(json.dumps(rec, ensure_ascii=False) + "\n")

    records = [completed[str(c["config_id"])] for c in configs if str(c["config_id"]) in completed]
    fit_summary = fit_and_compare_b_models(records, seed=42, alpha=1.0)

    # Weight sensitivity summary across all simulated configs
    weight_sensitivity: dict[str, dict[str, float]] = {}
    for alt_name in ALT_B_SCENARIO_WEIGHTS:
        diffs = [abs(r["b_target"] - r["alt_weight_b"][alt_name]) for r in records]
        weight_sensitivity[alt_name] = {
            "mean_abs_diff": round(float(np.mean(diffs)), 4) if diffs else 0.0,
            "max_abs_diff": round(float(np.max(diffs)), 4) if diffs else 0.0,
        }

    # Score all 91 real roster tanks (diagnostics only — NEVER auto-mutate!)
    roster = json.loads(roster_path.read_text(encoding="utf-8"))
    roster_b_scores: list[dict[str, Any]] = []
    for t in roster["tanks"]:
        lv6 = dict(t["levels"]["6"])
        lv6["basic_school"] = t["basic_attack"]["actual_school"]
        lv6["proj_speed"] = t["basic_attack"]["projectile_speed_ups"] or 686.0
        b0 = round(analytical_b0(lv6), 2)
        b_pred = round(predict_b(lv6, fit_summary), 2)
        sens = local_sensitivity(lv6, fit_summary)
        flag = "in_budget" if 95.0 <= b_pred <= 105.0 else ("above_105" if b_pred > 105.0 else "below_95")
        roster_b_scores.append({
            "tank_id": t["tank_id"],
            "name": t["name"],
            "primary_role": t["primary_role"],
            "basic_school": lv6["basic_school"],
            "b0_analytical": b0,
            "b_predicted": b_pred,
            "provisional_budget_flag": flag,
            "top_sensitivities_plus10pct": {
                k: v for k, v in sens["delta_b_per_plus10pct"].items() if abs(v) >= 0.4
            },
        })

    summary = {
        "schema_version": 1,
        "configs_evaluated": len(records),
        "total_matches": sum(int(r["matches"]) for r in records),
        "total_ticks": sum(int(r["ticks"]) for r in records),
        "elapsed_s": round(time.perf_counter() - t0, 2),
        "scenario_weights": DEFAULT_B_SCENARIO_WEIGHTS,
        "weight_sensitivity": weight_sensitivity,
        "valid_input_domain": {k: [v[0], v[1]] for k, v in domain.items()},
        "formula_comparison": fit_summary,
        "provisional_budget_range": [95.0, 105.0],
        "roster_b_scores": roster_b_scores,
        "dataset_sha256": hashlib.sha256(jsonl_path.read_bytes()).hexdigest() if jsonl_path.exists() else "",
    }
    (out_dir / "b_calibration_summary.json").write_text(
        json.dumps(summary, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    return summary


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Run Phase 7.2 B-score calibration")
    parser.add_argument("--roster", type=Path, default=TOOL_DIR / "data" / "roster.json")
    parser.add_argument("--out", type=Path, default=TOOL_DIR / "results")
    parser.add_argument("--n-configs", type=int, default=40)
    parser.add_argument("--seeds", type=str, default="11,23")
    parser.add_argument("--step-ms", type=int, default=50)
    parser.add_argument("--micro-steps", type=int, default=600)
    parser.add_argument("--team-steps", type=int, default=1200)
    parser.add_argument("--workers", type=int, default=1)
    parser.add_argument("--db", type=str, default=None)
    args = parser.parse_args()
    seeds_list = [int(s.strip()) for s in args.seeds.split(",") if s.strip()]
    res = run_b_calibration(
        roster_path=args.roster,
        out_dir=args.out,
        n_configs=args.n_configs,
        seeds=seeds_list,
        step_ms=args.step_ms,
        micro_max_steps=args.micro_steps,
        team_max_steps=args.team_steps,
        workers=args.workers,
        db_path=args.db,
    )
    print(
        "B calibration done:",
        res["configs_evaluated"],
        "configs,",
        res["total_matches"],
        "matches, selected:",
        res["formula_comparison"]["selected_model"],
    )
