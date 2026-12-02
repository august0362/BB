"""Phase 7.3 — S (Skill Balance Score) ablation & perturbation diagnostics.

Measures incremental skill contribution while holding base config & reference
conditions constant:
    S = 200 * (P_full - P_off)

Also runs:
- Per-slot ablations (E / Space / R / Passives) demonstrating non-additivity.
- Controlled +/-10% parameter perturbation sensitivity (damage, cooldown, heal, shield, duration).
"""
from __future__ import annotations

import argparse
from concurrent.futures import ProcessPoolExecutor, as_completed
import json
from pathlib import Path
import sys
import time
from typing import Any, Mapping, Sequence

TOOL_DIR = Path(__file__).resolve().parent
if str(TOOL_DIR) not in sys.path:
    sys.path.insert(0, str(TOOL_DIR))

from sim_scenarios import (
    BALANCE_MAP_IDS,
    REFERENCE_TANK_ID,
    REFERENCE_TEAMMATES_2,
    run_match,
)

# Representative signature tanks across all 6 primary roles for deep ablation & perturbation
DEEP_ABLATION_TANKS: tuple[int, ...] = (
    10000085,  # Athena (Defender - shields/survival)
    10000056,  # Quan Cong (Fighter - execute/resets)
    10000064,  # Ichigo (Assassin - accumulation/mobility)
    10000101,  # Sniper (Marksman - sustained DPS/range)
    10000113,  # Time Goddess (Mage - temporal mechanics)
    10000029,  # Chopper (Support - healing/utility)
    10000055,  # Kakashi (Mage/Copy)
    10000077,  # Zoro (Fighter/Reflect)
    10000070,  # Deadpool (Fighter/Resurrection)
    10000063,  # Thach Sanh (Marksman/Pen-Crit)
    10000114,  # Night Wing (Assassin/Stealth-Grievous)
    10000003,  # Panda (Defender/CC)
)

PERTURBATION_AXES: tuple[tuple[str, dict[str, float], dict[str, float]], ...] = (
    ("skill_damage", {"skill_damage_mult": 1.10}, {"skill_damage_mult": 0.90}),
    ("skill_cooldown", {"skill_cooldown_mult": 1.10}, {"skill_cooldown_mult": 0.90}),
    ("healing", {"heal_mult": 1.10}, {"heal_mult": 0.90}),
    ("shield_strength", {"shield_mult": 1.10}, {"shield_mult": 0.90}),
    ("buff_duration", {"buff_duration_mult": 1.10}, {"buff_duration_mult": 0.90}),
)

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


def _eval_expected_score(
    tank_id: int,
    *,
    seeds: Sequence[int],
    step_ms: int,
    max_steps: int,
    disable_skills: bool = False,
    disabled_slots: tuple[int, ...] = (),
    disable_passives: bool = False,
    perturbation: Mapping[str, float] | None = None,
) -> tuple[float, int]:
    """Compute expected match score (0..1) across 1v1 + 3v3 + objective 3v3 with side swaps."""
    scores: list[float] = []
    ticks = 0
    for idx, seed in enumerate(seeds):
        policy = "legacy" if (idx % 2 == 0) else "elite_v1"
        for test_camp in (1, 2):
            # 1v1 open duel vs reference opponent
            c1 = (tank_id,) if test_camp == 1 else (REFERENCE_TANK_ID,)
            c2 = (REFERENCE_TANK_ID,) if test_camp == 1 else (tank_id,)
            r1 = run_match(
                scenario="open_move_1v1",
                camp1_tanks=c1,
                camp2_tanks=c2,
                test_camp=test_camp,
                seed=seed * 53 + test_camp,
                bot_ai=policy,
                step_ms=step_ms,
                max_steps=max_steps,
                disable_skills=disable_skills,
                disabled_slots=disabled_slots,
                disable_passives=disable_passives,
                disable_map_buffs=True,
                target_perturbation=perturbation,
                perturb_camp=test_camp if perturbation else None,
            )
            scores.append(r1.match_score)
            ticks += r1.ticks

            # 3v3 team & objective control (captures support/defender team utility!)
            team_test = (tank_id,) + REFERENCE_TEAMMATES_2
            team_ref = (REFERENCE_TANK_ID,) + REFERENCE_TEAMMATES_2
            c1_3 = team_test if test_camp == 1 else team_ref
            c2_3 = team_ref if test_camp == 1 else team_test
            for sc in ("team_3v3", "objective_3v3"):
                r3 = run_match(
                    scenario=sc,
                    camp1_tanks=c1_3,
                    camp2_tanks=c2_3,
                    test_camp=test_camp,
                    seed=seed * 59 + test_camp,
                    bot_ai=policy,
                    step_ms=step_ms,
                    max_steps=max_steps,
                    disable_skills=disable_skills,
                    disabled_slots=disabled_slots,
                    disable_passives=disable_passives,
                    disable_map_buffs=True,
                    target_perturbation=perturbation,
                    perturb_camp=test_camp if perturbation else None,
                )
                scores.append(r3.match_score)
                ticks += r3.ticks

    return sum(scores) / max(1, len(scores)), ticks


def evaluate_tank_s(
    tank_meta: Mapping[str, Any],
    *,
    seeds: Sequence[int] = (101, 202),
    step_ms: int = 50,
    max_steps: int = 1200,
    deep_ablation: bool = False,
    db_path: str | None = None,
) -> dict[str, Any]:
    """Compute S = 200 * (P_full - P_off) and optional per-slot ablations + +/-10% perturbations."""
    _ensure_worker_warm(db_path)
    tid = int(tank_meta["tank_id"])
    t0 = time.perf_counter()

    p_full, t_full = _eval_expected_score(tid, seeds=seeds, step_ms=step_ms, max_steps=max_steps)
    p_off, t_off = _eval_expected_score(
        tid,
        seeds=seeds,
        step_ms=step_ms,
        max_steps=max_steps,
        disable_skills=True,
        disable_passives=True,
    )
    total_ticks = t_full + t_off
    s_score = round(200.0 * (p_full - p_off), 2)

    rec: dict[str, Any] = {
        "tank_id": tid,
        "name": tank_meta["name"],
        "primary_role": tank_meta["primary_role"],
        "p_full": round(p_full, 4),
        "p_off": round(p_off, 4),
        "s_score": s_score,
        "ticks": total_ticks,
    }

    if deep_ablation:
        ablations: dict[str, float] = {}
        for label, d_slots, d_pass in (
            ("without_E", (1,), False),
            ("without_Space", (2,), False),
            ("without_R", (10,), False),
            ("without_passive", (), True),
        ):
            p_abl, tk = _eval_expected_score(
                tid,
                seeds=seeds,
                step_ms=step_ms,
                max_steps=max_steps,
                disabled_slots=d_slots,
                disable_passives=d_pass,
            )
            total_ticks += tk
            ablations[label] = round(200.0 * (p_full - p_abl), 2)

        sum_parts = round(sum(ablations.values()), 2)
        rec["slot_ablations_s"] = ablations
        rec["ablation_sum_vs_joint_s"] = {
            "sum_of_individual_ablations": sum_parts,
            "joint_s": s_score,
            "non_additivity_gap": round(s_score - sum_parts, 2),
        }

        perturb_sens: dict[str, dict[str, float]] = {}
        # Use single seed for rapid perturbation gradient estimation
        p_seeds = seeds[:1]
        for axis, plus10, minus10 in PERTURBATION_AXES:
            p_plus, tk1 = _eval_expected_score(
                tid, seeds=p_seeds, step_ms=step_ms, max_steps=max_steps, perturbation=plus10
            )
            p_minus, tk2 = _eval_expected_score(
                tid, seeds=p_seeds, step_ms=step_ms, max_steps=max_steps, perturbation=minus10
            )
            total_ticks += tk1 + tk2
            perturb_sens[axis] = {
                "p_plus10pct": round(p_plus, 4),
                "p_minus10pct": round(p_minus, 4),
                "delta_s_per_plus10pct": round(200.0 * (p_plus - p_minus) / 2.0, 2),
            }
        rec["perturbation_sensitivity_10pct"] = perturb_sens
        rec["ticks"] = total_ticks

    rec["elapsed_s"] = round(time.perf_counter() - t0, 2)
    return rec


def _worker_s(args: tuple[dict[str, Any], tuple[int, ...], int, int, bool, str | None]) -> dict[str, Any]:
    meta, seeds, step_ms, max_steps, deep, db_path = args
    return evaluate_tank_s(
        meta,
        seeds=seeds,
        step_ms=step_ms,
        max_steps=max_steps,
        deep_ablation=deep,
        db_path=db_path,
    )


def run_s_diagnostics(
    *,
    roster_path: Path,
    out_dir: Path,
    tank_ids: Sequence[int] | None = None,
    deep_ids: Sequence[int] = DEEP_ABLATION_TANKS,
    seeds: Sequence[int] = (101, 202),
    step_ms: int = 50,
    max_steps: int = 1200,
    workers: int = 1,
    db_path: str | None = None,
) -> dict[str, Any]:
    """Run resumable Phase 7.3 S diagnostics across the roster."""
    out_dir.mkdir(parents=True, exist_ok=True)
    jsonl_path = out_dir / "s_diagnostics.jsonl"
    roster = json.loads(roster_path.read_text(encoding="utf-8"))
    deep_set = set(int(x) for x in deep_ids)

    targets = [
        t for t in roster["tanks"]
        if tank_ids is None or int(t["tank_id"]) in set(tank_ids)
    ]

    completed: dict[int, dict[str, Any]] = {}
    if jsonl_path.exists():
        for line in jsonl_path.read_text(encoding="utf-8").splitlines():
            if line.strip():
                r = json.loads(line)
                completed[int(r["tank_id"])] = r

    pending = [t for t in targets if int(t["tank_id"]) not in completed]
    t0 = time.perf_counter()

    if pending:
        seed_tuple = tuple(int(s) for s in seeds)
        if workers <= 1:
            for meta in pending:
                rec = evaluate_tank_s(
                    meta,
                    seeds=seed_tuple,
                    step_ms=step_ms,
                    max_steps=max_steps,
                    deep_ablation=int(meta["tank_id"]) in deep_set,
                    db_path=db_path,
                )
                completed[rec["tank_id"]] = rec
                with jsonl_path.open("a", encoding="utf-8") as fh:
                    fh.write(json.dumps(rec, ensure_ascii=False) + "\n")
        else:
            args_list = [
                (meta, seed_tuple, step_ms, max_steps, int(meta["tank_id"]) in deep_set, db_path)
                for meta in pending
            ]
            with ProcessPoolExecutor(max_workers=workers) as ex:
                futs = [ex.submit(_worker_s, a) for a in args_list]
                for fut in as_completed(futs):
                    rec = fut.result()
                    completed[rec["tank_id"]] = rec
                    with jsonl_path.open("a", encoding="utf-8") as fh:
                        fh.write(json.dumps(rec, ensure_ascii=False) + "\n")

    ordered = [completed[int(t["tank_id"])] for t in targets if int(t["tank_id"]) in completed]
    by_role: dict[str, list[float]] = {}
    for r in ordered:
        by_role.setdefault(r["primary_role"], []).append(float(r["s_score"]))

    role_summary = {
        role: {
            "count": len(vals),
            "mean_s": round(sum(vals) / len(vals), 2),
            "min_s": round(min(vals), 2),
            "max_s": round(max(vals), 2),
        }
        for role, vals in sorted(by_role.items())
    }

    summary = {
        "schema_version": 1,
        "tanks_evaluated": len(ordered),
        "deep_ablation_count": sum(1 for r in ordered if "slot_ablations_s" in r),
        "total_ticks": sum(int(r["ticks"]) for r in ordered),
        "elapsed_s": round(time.perf_counter() - t0, 2),
        "role_s_summary": role_summary,
        "note": "Do NOT directly add B and S; roles intentionally carry different skill budgets.",
        "tanks": ordered,
    }
    (out_dir / "s_diagnostics_summary.json").write_text(
        json.dumps(summary, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    return summary


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Run Phase 7.3 S-score diagnostics")
    parser.add_argument("--roster", type=Path, default=TOOL_DIR / "data" / "roster.json")
    parser.add_argument("--out", type=Path, default=TOOL_DIR / "results")
    parser.add_argument("--seeds", type=str, default="101,202")
    parser.add_argument("--step-ms", type=int, default=50)
    parser.add_argument("--max-steps", type=int, default=1200)
    parser.add_argument("--workers", type=int, default=1)
    parser.add_argument("--db", type=str, default=None)
    args = parser.parse_args()
    seeds_list = [int(s.strip()) for s in args.seeds.split(",") if s.strip()]
    res = run_s_diagnostics(
        roster_path=args.roster,
        out_dir=args.out,
        seeds=seeds_list,
        step_ms=args.step_ms,
        max_steps=args.max_steps,
        workers=args.workers,
        db_path=args.db,
    )
    print("S diagnostics done:", res["tanks_evaluated"], "tanks evaluated.")
