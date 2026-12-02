"""Phase 8 — Reproducible, privacy-sanitized Kaggle calibration workflow.

SECURITY:
- Reads `KAGGLE_USERNAME` and `KAGGLE_API_TOKEN` strictly from environment variables.
- Never prints, logs, commits, or embeds credentials in any file or notebook output.
- Keeps all uploaded Kaggle datasets and kernels PRIVATE (`is_private=True`).
- Uploads only the minimal headless engine, sanitized template-only SQLite DB,
  and `tools/balance/` scripts (zero player accounts/worlds/sessions/credentials).

Usage:
    python tools/balance/kaggle_workflow.py --stage upload
    python tools/balance/kaggle_workflow.py --stage pilot
    python tools/balance/kaggle_workflow.py --stage calibrate
    python tools/balance/kaggle_workflow.py --stage download --kernel-slug <slug>
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
from typing import Any

TOOL_DIR = Path(__file__).resolve().parent
REPO_ROOT = TOOL_DIR.parents[1]
if str(TOOL_DIR) not in sys.path:
    sys.path.insert(0, str(TOOL_DIR))

from kaggle_bundle import build_kaggle_dataset_dir

DATASET_SLUG_NAME = "bangbang-m10a-balance-bundle"
PILOT_KERNEL_SLUG_NAME = "bangbang-m10a-cpu-pilot"
CALIBRATE_KERNEL_SLUG_NAME = "bangbang-m10a-bsp-calibration"


def _require_kaggle_username() -> str:
    user = os.environ.get("KAGGLE_USERNAME", "").strip()
    token = os.environ.get("KAGGLE_API_TOKEN", "").strip() or os.environ.get("KAGGLE_KEY", "").strip()
    if not user or not token:
        raise RuntimeError(
            "Missing Kaggle environment credentials. Set KAGGLE_USERNAME and KAGGLE_API_TOKEN in process env."
        )
    return user


def _get_api():
    _require_kaggle_username()
    from kaggle.api.kaggle_api_extended import KaggleApi

    api = KaggleApi()
    api.authenticate()
    return api


def _git_head_sha() -> str:
    try:
        out = subprocess.check_output(
            ["git", "rev-parse", "HEAD"], cwd=str(REPO_ROOT), text=True, stderr=subprocess.DEVNULL
        )
        return out.strip()
    except Exception:
        return "unknown"


def upload_private_dataset(out_manifest: Path) -> dict[str, Any]:
    """Build sanitized bundle and create/update a private Kaggle dataset."""
    user = _require_kaggle_username()
    api = _get_api()
    dataset_ref = f"{user}/{DATASET_SLUG_NAME}"

    with tempfile.TemporaryDirectory(prefix="bb_kaggle_ds_") as tmp:
        stage = Path(tmp) / "bundle"
        manifest = build_kaggle_dataset_dir(stage, include_linux_native=True)
        # Pack into a single clean archive inside dataset upload dir so directory structure
        # stays 100% intact on Kaggle (/kaggle/input/<slug>/bundle.tar.gz).
        upload_dir = Path(tmp) / "upload"
        upload_dir.mkdir(parents=True, exist_ok=True)
        archive_base = upload_dir / "bundle"
        archive_path = Path(shutil.make_archive(str(archive_base), "gztar", root_dir=str(stage)))
        archive_sha = hashlib.sha256(archive_path.read_bytes()).hexdigest()
        archive_mb = round(archive_path.stat().st_size / (1024 * 1024), 2)

        meta = {
            "title": "BangBang M10A Balance Calibration Bundle",
            "id": dataset_ref,
            "licenses": [{"name": "other"}],
            "isPrivate": True,
        }
        (upload_dir / "dataset-metadata.json").write_text(
            json.dumps(meta, indent=2) + "\n", encoding="utf-8"
        )

        # Check if dataset already exists
        existing = api.dataset_list(mine=True, search=DATASET_SLUG_NAME)
        exists = any(str(getattr(d, "ref", "")) == dataset_ref for d in existing)
        if exists:
            api.dataset_create_version(
                str(upload_dir),
                version_notes=f"M10A ruleset sync git={_git_head_sha()[:10]}",
                dir_mode="zip",
                quiet=True,
            )
            action = "updated"
        else:
            api.dataset_create_new(str(upload_dir), public=False, dir_mode="zip", quiet=True)
            action = "created"

        record = {
            "action": action,
            "private": True,
            "git_commit": _git_head_sha(),
            "archive_sha256": archive_sha,
            "archive_size_mb": archive_mb,
            "bundle_manifest": manifest,
            "timestamp_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        }
        out_manifest.parent.mkdir(parents=True, exist_ok=True)
        out_manifest.write_text(json.dumps(record, indent=2) + "\n", encoding="utf-8")
        return record


def _pilot_kernel_source() -> str:
    return '''"""Kaggle Stage 1 — CPU Pilot Benchmark for BangBang M10A Headless Engine."""
import hashlib
import json
import os
from pathlib import Path
import resource
import sys
import tarfile
import time
from concurrent.futures import ProcessPoolExecutor

WORK = Path("/kaggle/working")
EXTRACT = WORK / "bb_bundle"
RESULTS = WORK / "results"
RESULTS.mkdir(parents=True, exist_ok=True)

# Locate extracted bundle or bundle.tar.gz under /kaggle/input
manifests = list(Path("/kaggle/input").rglob("bundle_manifest.json"))
if manifests:
    EXTRACT = manifests[0].parent
else:
    archives = list(Path("/kaggle/input").rglob("bundle.tar.gz"))
    if not archives:
        raise FileNotFoundError(f"Missing bundle in /kaggle/input; found: {[str(p) for p in Path('/kaggle/input').rglob('*')][:20]}")
    if not EXTRACT.exists():
        EXTRACT.mkdir(parents=True, exist_ok=True)
        with tarfile.open(archives[0], "r:gz") as tf:
            tf.extractall(EXTRACT)

# Copy template-only SQLite DB into writable /kaggle/working (storage.py opens ?mode=rw)
import shutil
WRITABLE_DB = WORK / "headless_templates.sqlite3"
shutil.copy2(EXTRACT / "data" / "headless_templates.sqlite3", WRITABLE_DB)
DB_PATH = str(WRITABLE_DB)
SERVER_DIR = str(EXTRACT / "server")
TOOLS_DIR = str(EXTRACT / "tools" / "balance")
sys.path.insert(0, SERVER_DIR)
sys.path.insert(0, TOOLS_DIR)

os.environ["BB_DATABASE"] = DB_PATH

from bangbang.engine.headless import SimulationWorld
from sim_scenarios import BALANCE_MAP_IDS, run_match


def _run_episode(seed: int) -> dict:
    sys.path.insert(0, SERVER_DIR)
    sys.path.insert(0, TOOLS_DIR)
    os.environ["BB_DATABASE"] = DB_PATH
    from bangbang.engine.headless import SimulationWorld as SW
    from sim_scenarios import BALANCE_MAP_IDS as MAPS, run_match as rm
    SW.warmup(map_ids=MAPS, db_path=DB_PATH)
    t0 = time.perf_counter()
    res = rm(
        scenario="team_3v3",
        camp1_tanks=(10000019, 10000003, 10000039),
        camp2_tanks=(10000019, 10000003, 10000039),
        seed=seed,
        step_ms=50,
        max_steps=800,
        disable_skills=True,
        disable_passives=True,
        disable_map_buffs=True,
    )
    dt = time.perf_counter() - t0
    return {"seed": seed, "ticks": res.ticks, "winner": res.winner, "scores": res.scores, "elapsed_s": dt}


if __name__ == "__main__":
    cpu_count = os.cpu_count() or 1
    warm_info = SimulationWorld.warmup(map_ids=BALANCE_MAP_IDS, db_path=DB_PATH)

    # 1. Determinism check: 2 identical seeded runs must match bit-for-bit in summary
    r_a = _run_episode(1234)
    r_b = _run_episode(1234)
    det_a = json.dumps({"ticks": r_a["ticks"], "winner": r_a["winner"], "scores": r_a["scores"]}, sort_keys=True)
    det_b = json.dumps({"ticks": r_b["ticks"], "winner": r_b["winner"], "scores": r_b["scores"]}, sort_keys=True)
    deterministic = (det_a == det_b)

    # 2. Single-core throughput benchmark (4 episodes)
    t0 = time.perf_counter()
    seq_eps = [_run_episode(2000 + i) for i in range(4)]
    seq_s = time.perf_counter() - t0
    seq_ticks = sum(e["ticks"] for e in seq_eps)
    seq_tps = seq_ticks / max(1e-6, seq_s)

    # 3. Parallel multi-core scaling benchmark
    n_workers = min(4, cpu_count)
    t1 = time.perf_counter()
    with ProcessPoolExecutor(max_workers=n_workers) as ex:
        par_eps = list(ex.map(_run_episode, [3000 + i for i in range(8)]))
    par_s = time.perf_counter() - t1
    par_ticks = sum(e["ticks"] for e in par_eps)
    par_tps = par_ticks / max(1e-6, par_s)

    peak_rss_mb = round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024.0, 2)
    bundle_manifest = json.loads((EXTRACT / "bundle_manifest.json").read_text(encoding="utf-8"))

    # Estimate cost for full calibration (~1800 episodes)
    ms_per_ep_par = (par_s * 1000.0) / len(par_eps)
    est_full_min = round((1800 * ms_per_ep_par / 1000.0) / 60.0, 2)

    pilot = {
        "stage": "kaggle_cpu_pilot",
        "accelerator": "CPU_ONLY",
        "accelerator_rationale": "Headless combat engine is integer/Decimal Python + C++ geometry; CPU parallel processes maximize throughput without consuming GPU/TPU quota.",
        "cpu_count": cpu_count,
        "workers_tested": n_workers,
        "warmup_info": warm_info,
        "bundle_manifest": bundle_manifest,
        "deterministic_verified": deterministic,
        "determinism_hash": hashlib.sha256(det_a.encode()).hexdigest(),
        "single_core_tps": round(seq_tps, 2),
        "single_core_ms_per_episode": round((seq_s * 1000.0) / len(seq_eps), 2),
        "parallel_tps": round(par_tps, 2),
        "parallel_ms_per_episode": round(ms_per_ep_par, 2),
        "scaling_speedup": round(par_tps / max(1e-6, seq_tps), 2),
        "peak_rss_mb": peak_rss_mb,
        "estimated_full_calibration_minutes": est_full_min,
    }
    (RESULTS / "pilot_benchmark.json").write_text(json.dumps(pilot, indent=2) + "\\n", encoding="utf-8")
    print("PILOT_OK", json.dumps({k: pilot[k] for k in ("cpu_count", "deterministic_verified", "single_core_tps", "parallel_tps", "scaling_speedup", "peak_rss_mb", "estimated_full_calibration_minutes")}))
'''


def _calibration_kernel_source(
    n_b_configs: int = 44,
    b_seeds: str = "11,23",
    s_seeds: str = "101,202",
    p_matches_per_tank: int = 6,
    p_role_pairs: int = 4,
    max_steps: int = 1000,
) -> str:
    return f'''"""Kaggle Stage 2 — Full B/S/P Calibration & Diagnostics on CPU."""
import json
import os
from pathlib import Path
import resource
import sys
import tarfile
import time

WORK = Path("/kaggle/working")
EXTRACT = WORK / "bb_bundle"
RESULTS = WORK / "results"
RESULTS.mkdir(parents=True, exist_ok=True)

manifests = list(Path("/kaggle/input").rglob("bundle_manifest.json"))
if manifests:
    EXTRACT = manifests[0].parent
else:
    archives = list(Path("/kaggle/input").rglob("bundle.tar.gz"))
    if not archives:
        raise FileNotFoundError("Missing bundle in /kaggle/input")
    if not EXTRACT.exists():
        EXTRACT.mkdir(parents=True, exist_ok=True)
        with tarfile.open(archives[0], "r:gz") as tf:
            tf.extractall(EXTRACT)

import shutil
WRITABLE_DB = WORK / "headless_templates.sqlite3"
shutil.copy2(EXTRACT / "data" / "headless_templates.sqlite3", WRITABLE_DB)
DB_PATH = str(WRITABLE_DB)
SERVER_DIR = str(EXTRACT / "server")
TOOLS_DIR = str(EXTRACT / "tools" / "balance")
ROSTER_PATH = EXTRACT / "tools" / "balance" / "data" / "roster.json"
sys.path.insert(0, SERVER_DIR)
sys.path.insert(0, TOOLS_DIR)
os.environ["BB_DATABASE"] = DB_PATH

from b_calibration import run_b_calibration
from s_diagnostics import run_s_diagnostics
from p_evaluation import run_p_evaluation

if __name__ == "__main__":
    t_all = time.perf_counter()
    workers = min(4, os.cpu_count() or 1)
    print(f"Starting M10A B/S/P calibration on CPU with workers={{workers}}")

    t_b = time.perf_counter()
    b_res = run_b_calibration(
        roster_path=ROSTER_PATH,
        out_dir=RESULTS,
        n_configs={int(n_b_configs)},
        seeds=[int(x) for x in "{b_seeds}".split(",") if x.strip()],
        step_ms=50,
        micro_max_steps=600,
        team_max_steps={int(max_steps)},
        workers=workers,
        db_path=DB_PATH,
    )
    print("B_DONE", round(time.perf_counter() - t_b, 2), "s | selected:", b_res["formula_comparison"]["selected_model"])

    t_s = time.perf_counter()
    s_res = run_s_diagnostics(
        roster_path=ROSTER_PATH,
        out_dir=RESULTS,
        seeds=[int(x) for x in "{s_seeds}".split(",") if x.strip()],
        step_ms=50,
        max_steps={int(max_steps)},
        workers=workers,
        db_path=DB_PATH,
    )
    print("S_DONE", round(time.perf_counter() - t_s, 2), "s | tanks:", s_res["tanks_evaluated"])

    t_p = time.perf_counter()
    p_res = run_p_evaluation(
        roster_path=ROSTER_PATH,
        out_dir=RESULTS,
        matches_per_tank_3v3={int(p_matches_per_tank)},
        role_matrix_pairs_per_cell={int(p_role_pairs)},
        step_ms=50,
        max_steps={int(max_steps)},
        workers=workers,
        db_path=DB_PATH,
    )
    print("P_DONE", round(time.perf_counter() - t_p, 2), "s | matches:", p_res["matches_evaluated"])

    bundle_manifest = json.loads((EXTRACT / "bundle_manifest.json").read_text(encoding="utf-8"))
    exec_log = {{
        "stage": "kaggle_bsp_calibration",
        "accelerator": "CPU_ONLY",
        "workers": workers,
        "total_elapsed_s": round(time.perf_counter() - t_all, 2),
        "peak_rss_mb": round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024.0, 2),
        "bundle_manifest": bundle_manifest,
        "experiment_config": {{
            "n_b_configs": {int(n_b_configs)},
            "b_seeds": "{b_seeds}",
            "s_seeds": "{s_seeds}",
            "p_matches_per_tank": {int(p_matches_per_tank)},
            "p_role_pairs": {int(p_role_pairs)},
            "max_steps": {int(max_steps)},
        }},
        "b_summary": {{
            "configs": b_res["configs_evaluated"],
            "matches": b_res["total_matches"],
            "selected_model": b_res["formula_comparison"]["selected_model"],
        }},
        "s_summary": {{
            "tanks": s_res["tanks_evaluated"],
            "deep_ablations": s_res["deep_ablation_count"],
        }},
        "p_summary": {{
            "matches": p_res["matches_evaluated"],
            "dominant_count": len(p_res["dominant_tanks"]),
            "weak_count": len(p_res["weak_tanks"]),
        }},
    }}
    (RESULTS / "kaggle_calibration_log.json").write_text(json.dumps(exec_log, indent=2) + "\\n", encoding="utf-8")
    if WRITABLE_DB.exists():
        WRITABLE_DB.unlink()
    print("ALL_BSP_DONE", json.dumps(exec_log["b_summary"]), json.dumps(exec_log["s_summary"]), json.dumps(exec_log["p_summary"]))
'''


def push_and_wait_kernel(
    *,
    slug_name: str,
    title: str,
    code_source: str,
    out_dir: Path,
    poll_interval_s: int = 15,
    timeout_s: int = 3600,
) -> dict[str, Any]:
    """Push a private CPU-only Kaggle script kernel, wait for completion, and download outputs."""
    user = _require_kaggle_username()
    api = _get_api()
    kernel_ref = f"{user}/{slug_name}"
    dataset_ref = f"{user}/{DATASET_SLUG_NAME}"

    with tempfile.TemporaryDirectory(prefix="bb_kaggle_kern_") as tmp:
        kdir = Path(tmp)
        script_file = kdir / "run.py"
        script_file.write_text(code_source, encoding="utf-8")
        meta = {
            "id": kernel_ref,
            "title": title,
            "code_file": "run.py",
            "language": "python",
            "kernel_type": "script",
            "is_private": True,
            "enable_gpu": False,
            "enable_tpu": False,
            "enable_internet": False,
            "dataset_sources": [dataset_ref],
            "competition_sources": [],
            "kernel_sources": [],
            "model_sources": [],
        }
        (kdir / "kernel-metadata.json").write_text(
            json.dumps(meta, indent=2) + "\n", encoding="utf-8"
        )
        t0 = time.perf_counter()
        push_resp = api.kernels_push(str(kdir))
        push_err = getattr(push_resp, "error", None)
        push_ref = getattr(push_resp, "ref", None) or kernel_ref
        print(f"  [kaggle] push response: ref={push_ref} version={getattr(push_resp, 'versionNumber', None)} error={push_err}", flush=True)
        if push_err:
            raise RuntimeError(f"Kaggle kernels_push failed: {push_err}")
        kernel_ref = str(push_ref).removeprefix("/code/").lstrip("/")

    # Poll kernel status until complete/error/timeout
    status_str = "unknown"
    failure_msg = ""
    while time.perf_counter() - t0 < timeout_s:
        time.sleep(poll_interval_s)
        st = api.kernels_status(kernel_ref)
        status_str = str(getattr(st, "status", st)).lower()
        failure_msg = str(getattr(st, "failure_message", "") or "")
        print(f"  [kaggle] {slug_name}: status={status_str} elapsed={round(time.perf_counter() - t0, 1)}s", flush=True)
        if "complete" in status_str:
            break
        if "error" in status_str or "cancel" in status_str:
            break

    elapsed_s = round(time.perf_counter() - t0, 2)
    out_dir.mkdir(parents=True, exist_ok=True)
    downloaded_files: list[str] = []
    if "complete" in status_str:
        api.kernels_output(kernel_ref, path=str(out_dir), quiet=True)
        downloaded_files = sorted(str(p.relative_to(out_dir)).replace("\\", "/") for p in out_dir.rglob("*") if p.is_file())

    return {
        "kernel_slug": slug_name,
        "private": True,
        "accelerator": "CPU_ONLY",
        "status": status_str,
        "failure_message": failure_msg,
        "elapsed_s": elapsed_s,
        "downloaded_files": downloaded_files,
    }


def poll_and_download_kernel(
    *,
    slug_name: str,
    out_dir: Path,
    poll_interval_s: int = 15,
    timeout_s: int = 3600,
) -> dict[str, Any]:
    """Poll an already-pushed private Kaggle kernel and download outputs on completion."""
    user = _require_kaggle_username()
    api = _get_api()
    kernel_ref = f"{user}/{slug_name}"
    t0 = time.perf_counter()
    status_str = "unknown"
    failure_msg = ""
    while time.perf_counter() - t0 < timeout_s:
        try:
            st = api.kernels_status(kernel_ref)
            status_str = str(getattr(st, "status", st)).lower()
            failure_msg = str(getattr(st, "failure_message", "") or "")
            print(f"  [kaggle] {slug_name}: status={status_str} elapsed={round(time.perf_counter() - t0, 1)}s", flush=True)
            if "complete" in status_str or "error" in status_str or "cancel" in status_str:
                break
        except Exception as exc:
            print(f"  [kaggle] transient poll error ({type(exc).__name__}): retrying...", flush=True)
        time.sleep(poll_interval_s)
    elapsed_s = round(time.perf_counter() - t0, 2)
    out_dir.mkdir(parents=True, exist_ok=True)
    downloaded_files: list[str] = []
    if "complete" in status_str:
        api.kernels_output(kernel_ref, path=str(out_dir), quiet=True)
        downloaded_files = sorted(str(p.relative_to(out_dir)).replace("\\", "/") for p in out_dir.rglob("*") if p.is_file())
    return {
        "kernel_slug": slug_name,
        "private": True,
        "accelerator": "CPU_ONLY",
        "status": status_str,
        "failure_message": failure_msg,
        "elapsed_s": elapsed_s,
        "downloaded_files": downloaded_files,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Run Phase 8 Kaggle calibration workflow")
    parser.add_argument("--stage", choices=("upload", "pilot", "calibrate", "poll"), required=True)
    parser.add_argument("--kernel-slug", type=str, default=PILOT_KERNEL_SLUG_NAME)
    parser.add_argument("--out", type=Path, default=TOOL_DIR / "results")
    parser.add_argument("--n-b-configs", type=int, default=44)
    parser.add_argument("--b-seeds", type=str, default="11,23")
    parser.add_argument("--s-seeds", type=str, default="101,202")
    parser.add_argument("--p-matches-per-tank", type=int, default=6)
    parser.add_argument("--p-role-pairs", type=int, default=4)
    parser.add_argument("--max-steps", type=int, default=1000)
    parser.add_argument("--timeout", type=int, default=3600)
    args = parser.parse_args()

    if args.stage == "upload":
        rec = upload_private_dataset(args.out / "kaggle_dataset_manifest.json")
        print("UPLOAD_OK", json.dumps({k: rec[k] for k in ("action", "private", "archive_size_mb", "archive_sha256")}))
    elif args.stage == "pilot":
        res = push_and_wait_kernel(
            slug_name=PILOT_KERNEL_SLUG_NAME,
            title="BangBang M10A CPU Pilot",
            code_source=_pilot_kernel_source(),
            out_dir=args.out / "kaggle_pilot",
            timeout_s=args.timeout,
        )
        print("PILOT_KERNEL_RESULT", json.dumps(res))
    elif args.stage == "poll":
        sub = "kaggle_pilot" if args.kernel_slug == PILOT_KERNEL_SLUG_NAME else "kaggle_calibration"
        res = poll_and_download_kernel(
            slug_name=args.kernel_slug,
            out_dir=args.out / sub,
            timeout_s=args.timeout,
        )
        print("POLL_KERNEL_RESULT", json.dumps(res))
    elif args.stage == "calibrate":
        res = push_and_wait_kernel(
            slug_name=CALIBRATE_KERNEL_SLUG_NAME,
            title="BangBang M10A BSP Calibration",
            code_source=_calibration_kernel_source(
                n_b_configs=args.n_b_configs,
                b_seeds=args.b_seeds,
                s_seeds=args.s_seeds,
                p_matches_per_tank=args.p_matches_per_tank,
                p_role_pairs=args.p_role_pairs,
                max_steps=args.max_steps,
            ),
            out_dir=args.out / "kaggle_calibration",
            timeout_s=args.timeout,
        )
        print("CALIBRATE_KERNEL_RESULT", json.dumps(res))
