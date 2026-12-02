"""Phase 7.4 — P (Overall Performance) & Matchup Matrix Evaluation.

Evaluates full competitive combat kits under realistic PvP competitive rules
(competitive crystals + supplementary skills + map buffs enabled) across multiple
maps and controller policies (`legacy` and `elite_v1`), producing:
- Per-tank expected match score, win/draw/loss rates, damage dealt/taken,
  healing, shielding, survival ratio, objective participation, and policy divergence.
- Role x Role matchup matrix (6 x 6).
- Representative & full-roster Tank x Tank matchup diagnostics.
- Flagged dominant tanks, weak tanks, and potentially unhealthy interactions
  (while preserving legitimate counter relationships!).
"""
from __future__ import annotations

import argparse
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor, as_completed
import json
import math
from pathlib import Path
import random
import sys
import time
from typing import Any, Mapping, Sequence

TOOL_DIR = Path(__file__).resolve().parent
if str(TOOL_DIR) not in sys.path:
    sys.path.insert(0, str(TOOL_DIR))

from sim_scenarios import BALANCE_MAP_IDS, REFERENCE_TEAMMATES_2, run_match

ROLES = ("Defender", "Fighter", "Assassin", "Marksman", "Mage", "Support")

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


def _run_p_batch(
    batch: Sequence[dict[str, Any]],
    step_ms: int,
    max_steps: int,
    db_path: str | None,
) -> list[dict[str, Any]]:
    _ensure_worker_warm(db_path)
    out: list[dict[str, Any]] = []
    for item in batch:
        res = run_match(
            scenario=item["scenario"],
            camp1_tanks=item["camp1"],
            camp2_tanks=item["camp2"],
            test_camp=1,
            seed=item["seed"],
            bot_ai=item["policy"],
            step_ms=step_ms,
            max_steps=max_steps,
            disable_skills=False,
            disable_passives=False,
            disable_map_buffs=False,
            enable_crystals=True,
            enable_supplementary=True,
            map_id_override=item.get("map_id"),
        )
        out.append({
            "match_id": item["match_id"],
            "kind": item["kind"],
            "scenario": item["scenario"],
            "map_id": item.get("map_id"),
            "policy": item["policy"],
            "seed": item["seed"],
            "camp1": list(item["camp1"]),
            "camp2": list(item["camp2"]),
            "winner": res.winner,
            "camp1_score": res.match_score,
            "camp2_score": round(1.0 - res.match_score, 4),
            "scores": res.scores,
            "ticks": res.ticks,
            "actor_metrics": res.actor_metrics,
        })
    return out


def _worker_p(args: tuple[list[dict[str, Any]], int, int, str | None]) -> list[dict[str, Any]]:
    return _run_p_batch(*args)


def run_p_evaluation(
    *,
    roster_path: Path,
    out_dir: Path,
    matches_per_tank_3v3: int = 6,
    role_matrix_pairs_per_cell: int = 4,
    step_ms: int = 50,
    max_steps: int = 1200,
    workers: int = 1,
    seed: int = 777,
    db_path: str | None = None,
) -> dict[str, Any]:
    """Run full-kit competitive P evaluation + role & tank matchup matrices."""
    out_dir.mkdir(parents=True, exist_ok=True)
    jsonl_path = out_dir / "p_matches.jsonl"

    roster = json.loads(roster_path.read_text(encoding="utf-8"))
    tanks = roster["tanks"]
    tank_by_id = {int(t["tank_id"]): t for t in tanks}
    tanks_by_role: dict[str, list[int]] = defaultdict(list)
    for t in tanks:
        tanks_by_role[t["primary_role"]].append(int(t["tank_id"]))

    rng = random.Random(seed)
    schedule: list[dict[str, Any]] = []
    mid = 0

    # 1. Roster 3v3 & 5v5 competitive matches across maps (19, 20, 7) and policies (legacy, elite_v1)
    all_ids = [int(t["tank_id"]) for t in tanks]
    maps_cycle = (19, 20, 7)
    for tid in all_ids:
        for k in range(matches_per_tank_3v3):
            policy = "legacy" if (k % 2 == 0) else "elite_v1"
            map_id = maps_cycle[k % len(maps_cycle)]
            sc = "objective_3v3" if map_id == 7 else "team_3v3"
            # Sample balanced opponents & teammates (holding side swaps across k)
            pool = [x for x in all_ids if x != tid]
            opp_main = rng.choice(pool)
            teammates = REFERENCE_TEAMMATES_2
            t_team = (tid,) + tuple(x for x in teammates if x != tid)[:2]
            if len(t_team) < 3:
                t_team = t_team + (rng.choice(pool),)
            o_team = (opp_main,) + tuple(x for x in teammates if x != opp_main)[:2]
            if len(o_team) < 3:
                o_team = o_team + (rng.choice(pool),)

            if k % 2 == 0:
                c1, c2 = t_team, o_team
            else:
                c1, c2 = o_team, t_team

            schedule.append({
                "match_id": f"p3v3_{mid:05d}",
                "kind": "roster_3v3",
                "scenario": sc,
                "map_id": map_id,
                "policy": policy,
                "seed": seed + mid * 17,
                "camp1": list(c1),
                "camp2": list(c2),
            })
            mid += 1

    # 2. Dedicated Role x Role 1v1 & 3v3 matchup matrix (all 6x6 role pairs with side swaps)
    for i, r1 in enumerate(ROLES):
        for j, r2 in enumerate(ROLES):
            if j < i:
                continue
            for p_idx in range(role_matrix_pairs_per_cell):
                t1 = rng.choice(tanks_by_role[r1])
                t2 = rng.choice(tanks_by_role[r2])
                policy = "legacy" if (p_idx % 2 == 0) else "elite_v1"
                for swap in (False, True):
                    c1 = [t2] if swap else [t1]
                    c2 = [t1] if swap else [t2]
                    schedule.append({
                        "match_id": f"role1v1_{mid:05d}",
                        "kind": "role_matrix_1v1",
                        "scenario": "open_move_1v1",
                        "map_id": 20 if (p_idx % 2 == 0) else 19,
                        "policy": policy,
                        "seed": seed + mid * 19,
                        "camp1": c1,
                        "camp2": c2,
                    })
                    mid += 1

    # Resume existing match logs if present
    completed: dict[str, dict[str, Any]] = {}
    if jsonl_path.exists():
        for line in jsonl_path.read_text(encoding="utf-8").splitlines():
            if line.strip():
                rec = json.loads(line)
                completed[str(rec["match_id"])] = rec

    pending = [m for m in schedule if m["match_id"] not in completed]
    t0 = time.perf_counter()

    if pending:
        batch_size = max(1, min(16, (len(pending) + max(1, workers) - 1) // max(1, workers)))
        batches = [pending[i : i + batch_size] for i in range(0, len(pending), batch_size)]
        if workers <= 1:
            for b in batches:
                for rec in _run_p_batch(b, step_ms, max_steps, db_path):
                    completed[rec["match_id"]] = rec
                    with jsonl_path.open("a", encoding="utf-8") as fh:
                        fh.write(json.dumps(rec, ensure_ascii=False) + "\n")
        else:
            with ProcessPoolExecutor(max_workers=workers) as ex:
                futs = [ex.submit(_worker_p, (b, step_ms, max_steps, db_path)) for b in batches]
                for fut in as_completed(futs):
                    for rec in fut.result():
                        completed[rec["match_id"]] = rec
                        with jsonl_path.open("a", encoding="utf-8") as fh:
                            fh.write(json.dumps(rec, ensure_ascii=False) + "\n")

    records = [completed[m["match_id"]] for m in schedule if m["match_id"] in completed]

    # Aggregate tank-level P metrics, policy splits, and role/tank matchup matrices
    tank_agg: dict[int, dict[str, Any]] = {}
    role_matrix: dict[str, dict[str, list[float]]] = {
        r1: {r2: [] for r2 in ROLES} for r1 in ROLES
    }
    tank_pair_scores: dict[tuple[int, int], list[float]] = defaultdict(list)

    for rec in records:
        w = int(rec["winner"])
        policy = rec["policy"]
        c1_tanks = rec["camp1"]
        c2_tanks = rec["camp2"]

        # Record role matrix on 1v1 and head-to-head slot-0 pairs
        if len(c1_tanks) >= 1 and len(c2_tanks) >= 1:
            t1, t2 = int(c1_tanks[0]), int(c2_tanks[0])
            r1 = tank_by_id[t1]["primary_role"]
            r2 = tank_by_id[t2]["primary_role"]
            s1 = float(rec["camp1_score"])
            role_matrix[r1][r2].append(s1)
            role_matrix[r2][r1].append(1.0 - s1)
            tank_pair_scores[(t1, t2)].append(s1)
            tank_pair_scores[(t2, t1)].append(1.0 - s1)

        for aid_str, m in rec["actor_metrics"].items():
            tid = int(m["tank_id"])
            camp = int(m["camp"])
            score = float(rec["camp1_score"]) if camp == 1 else float(rec["camp2_score"])
            agg = tank_agg.setdefault(
                tid,
                {
                    "tank_id": tid,
                    "name": tank_by_id[tid]["name"],
                    "primary_role": tank_by_id[tid]["primary_role"],
                    "matches": 0,
                    "wins": 0,
                    "draws": 0,
                    "losses": 0,
                    "score_sum": 0.0,
                    "legacy_scores": [],
                    "elite_scores": [],
                    "dmg_dealt": 0.0,
                    "dmg_taken": 0.0,
                    "healing": 0.0,
                    "shielding": 0.0,
                    "survival": 0.0,
                    "kills": 0.0,
                    "deaths": 0.0,
                    "assists": 0.0,
                    "objective_score": 0.0,
                },
            )
            agg["matches"] += 1
            if score > 0.75:
                agg["wins"] += 1
            elif score < 0.25:
                agg["losses"] += 1
            else:
                agg["draws"] += 1
            agg["score_sum"] += score
            if policy == "legacy":
                agg["legacy_scores"].append(score)
            else:
                agg["elite_scores"].append(score)
            agg["dmg_dealt"] += float(m.get("damage_dealt", 0.0))
            agg["dmg_taken"] += float(m.get("damage_taken", 0.0))
            agg["healing"] += float(m.get("healing_done", 0.0))
            agg["shielding"] += float(m.get("shielding_granted", 0.0))
            agg["survival"] += float(m.get("survival_ratio", 0.0))
            agg["kills"] += float(m.get("kills", 0.0))
            agg["deaths"] += float(m.get("deaths", 0.0))
            agg["assists"] += float(m.get("assists", 0.0))
            agg["objective_score"] += float(m.get("objective_score", 0.0))

    tank_results: list[dict[str, Any]] = []
    for tid in sorted(tank_agg):
        a = tank_agg[tid]
        n = max(1, a["matches"])
        exp_score = a["score_sum"] / n
        p_score = round(200.0 * exp_score, 2)
        se = math.sqrt(max(0.0, exp_score * (1.0 - exp_score)) / n)
        leg = sum(a["legacy_scores"]) / len(a["legacy_scores"]) if a["legacy_scores"] else None
        eli = sum(a["elite_scores"]) / len(a["elite_scores"]) if a["elite_scores"] else None
        pol_gap = round(abs(leg - eli), 4) if (leg is not None and eli is not None) else 0.0
        flag = "dominant" if exp_score >= 0.62 else ("weak" if exp_score <= 0.38 else "balanced_band")
        tank_results.append({
            "tank_id": tid,
            "name": a["name"],
            "primary_role": a["primary_role"],
            "matches": n,
            "expected_score": round(exp_score, 4),
            "p_score": p_score,
            "std_error": round(se, 4),
            "win_rate": round(a["wins"] / n, 4),
            "draw_rate": round(a["draws"] / n, 4),
            "loss_rate": round(a["losses"] / n, 4),
            "legacy_expected_score": round(leg, 4) if leg is not None else None,
            "elite_expected_score": round(eli, 4) if eli is not None else None,
            "policy_divergence": pol_gap,
            "avg_damage_dealt": round(a["dmg_dealt"] / n, 1),
            "avg_damage_taken": round(a["dmg_taken"] / n, 1),
            "avg_healing": round(a["healing"] / n, 1),
            "avg_shielding": round(a["shielding"] / n, 1),
            "avg_survival_ratio": round(a["survival"] / n, 4),
            "avg_kda": [round(a["kills"] / n, 2), round(a["deaths"] / n, 2), round(a["assists"] / n, 2)],
            "avg_objective_score": round(a["objective_score"] / n, 2),
            "diagnostic_flag": flag,
        })

    role_matrix_summary = {
        r1: {
            r2: {
                "expected_score": round(sum(vals) / len(vals), 4) if vals else 0.5,
                "n": len(vals),
            }
            for r2, vals in row.items()
        }
        for r1, row in role_matrix.items()
    }

    # Summarize extreme observed tank-vs-tank matchups (n >= 2)
    notable_matchups = []
    for (t1, t2), vals in sorted(tank_pair_scores.items()):
        if t1 < t2 and len(vals) >= 2:
            mean_s = sum(vals) / len(vals)
            if mean_s >= 0.80 or mean_s <= 0.20:
                notable_matchups.append({
                    "tank_a": tank_by_id[t1]["name"],
                    "tank_a_id": t1,
                    "tank_b": tank_by_id[t2]["name"],
                    "tank_b_id": t2,
                    "a_expected_score": round(mean_s, 4),
                    "n": len(vals),
                })

    summary = {
        "schema_version": 1,
        "matches_evaluated": len(records),
        "total_ticks": sum(int(r["ticks"]) for r in records),
        "elapsed_s": round(time.perf_counter() - t0, 2),
        "bot_policy_limitations": (
            "Evaluated with scripted legacy and elite_v1 bot policies; human mechanical skill "
            "(skillshot prediction, complex combos such as Kakashi copy / Time Goddess rewind / "
            "Zoro reflection timing) may diverge from bot-estimated P scores."
        ),
        "dominant_tanks": [t for t in sorted(tank_results, key=lambda x: -x["expected_score"]) if t["diagnostic_flag"] == "dominant"][:15],
        "weak_tanks": [t for t in sorted(tank_results, key=lambda x: x["expected_score"]) if t["diagnostic_flag"] == "weak"][:15],
        "high_policy_divergence_tanks": [t for t in sorted(tank_results, key=lambda x: -x["policy_divergence"]) if t["policy_divergence"] >= 0.25][:15],
        "role_matchup_matrix": role_matrix_summary,
        "notable_tank_matchups": notable_matchups[:40],
        "tanks": tank_results,
    }
    (out_dir / "p_evaluation_summary.json").write_text(
        json.dumps(summary, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
    )
    return summary


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Run Phase 7.4 P overall performance evaluation")
    parser.add_argument("--roster", type=Path, default=TOOL_DIR / "data" / "roster.json")
    parser.add_argument("--out", type=Path, default=TOOL_DIR / "results")
    parser.add_argument("--matches-per-tank", type=int, default=6)
    parser.add_argument("--role-pairs", type=int, default=4)
    parser.add_argument("--step-ms", type=int, default=50)
    parser.add_argument("--max-steps", type=int, default=1200)
    parser.add_argument("--workers", type=int, default=1)
    parser.add_argument("--db", type=str, default=None)
    args = parser.parse_args()
    res = run_p_evaluation(
        roster_path=args.roster,
        out_dir=args.out,
        matches_per_tank_3v3=args.matches_per_tank,
        role_matrix_pairs_per_cell=args.role_pairs,
        step_ms=args.step_ms,
        max_steps=args.max_steps,
        workers=args.workers,
        db_path=args.db,
    )
    print("P evaluation done:", res["matches_evaluated"], "matches evaluated.")
