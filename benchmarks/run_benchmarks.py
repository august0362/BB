"""Reproducible distortion-free backend & HTTP benchmark suite.

- Tracemalloc OFF (distortion-free timings)
- Windows RSS via GetProcessMemoryInfo (WorkingSetSize / PeakWorkingSetSize)
- Runs strictly against an isolated temporary copy of data/bangbang.sqlite3
"""
from __future__ import annotations

import argparse
import ctypes
from ctypes import wintypes
import http.client
import importlib
import json
import os
from pathlib import Path
import random
import shutil
import socket
import sys
import tempfile
import threading
import time

ROOT = Path(__file__).resolve().parents[1]
SERVER_DIR = ROOT / "server"
TMP_DIR = Path(tempfile.gettempdir()) / "bangbang_benchmarks"
TMP_DIR.mkdir(parents=True, exist_ok=True)


class _PROCESS_MEMORY_COUNTERS(ctypes.Structure):
    _fields_ = [
        ("cb", wintypes.DWORD),
        ("PageFaultCount", wintypes.DWORD),
        ("PeakWorkingSetSize", ctypes.c_size_t),
        ("WorkingSetSize", ctypes.c_size_t),
        ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
        ("QuotaPagedPoolUsage", ctypes.c_size_t),
        ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
        ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
        ("PagefileUsage", ctypes.c_size_t),
        ("PeakPagefileUsage", ctypes.c_size_t),
    ]


_k32 = ctypes.windll.kernel32
_psapi = ctypes.windll.psapi
_k32.GetCurrentProcess.restype = ctypes.c_void_p
_psapi.GetProcessMemoryInfo.argtypes = [ctypes.c_void_p, ctypes.POINTER(_PROCESS_MEMORY_COUNTERS), wintypes.DWORD]
_psapi.GetProcessMemoryInfo.restype = wintypes.BOOL


def _rss_mb():
    pmc = _PROCESS_MEMORY_COUNTERS()
    pmc.cb = ctypes.sizeof(pmc)
    h = _k32.GetCurrentProcess()
    _psapi.GetProcessMemoryInfo(h, ctypes.byref(pmc), pmc.cb)
    return round(pmc.WorkingSetSize / (1024 * 1024), 2), round(pmc.PeakWorkingSetSize / (1024 * 1024), 2)


def _pct(vals, p):
    if not vals:
        return 0.0
    s = sorted(vals)
    idx = min(len(s) - 1, max(0, int(round((len(s) - 1) * p / 100.0))))
    return round(s[idx], 3)


def _import_any(*candidates):
    for name in candidates:
        try:
            return importlib.import_module(name)
        except ModuleNotFoundError:
            pass
    raise ImportError(f"Could not import any of {candidates}")


def _prep_db(tag="bb_bench"):
    src = ROOT / "data" / "bangbang.sqlite3"
    dst = TMP_DIR / f"{tag}.sqlite3"
    for ext in ("", "-wal", "-shm", "-journal"):
        p = Path(str(dst) + ext)
        if p.exists():
            p.unlink()
    shutil.copy2(src, dst)
    os.environ["BB_DATABASE"] = str(dst)
    storage = _import_any("bangbang.persistence.storage", "storage")
    storage._resolved_database.cache_clear()
    si = _import_any("bangbang.persistence.storage_import", "storage_import")
    si.initialize()
    return dst


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    parser.add_argument("--step-ms", type=int, default=20)
    args = parser.parse_args()

    if str(SERVER_DIR) not in sys.path:
        sys.path.insert(0, str(SERVER_DIR))

    rss_start, _ = _rss_mb()
    db_path = _prep_db()

    accel = _import_any("bangbang.native.accel", "cpp_backend")
    accel.initialize()

    combat_data = _import_any("bangbang.persistence.template_repo", "combat_data")
    skin_effects = _import_any("bangbang.gameplay.modifiers.skin_effects", "skin_effects")

    storage = _import_any("bangbang.persistence.storage", "storage")
    t0 = time.perf_counter()
    if hasattr(combat_data, "preload"):
        combat_data.preload()
    if hasattr(skin_effects, "preload"):
        with storage.connection() as pdb:
            skin_effects.preload(pdb)
    preload_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    rss_after_preload, _ = _rss_mb()
    bot_setup = _import_any("bangbang.services.bot_setup_service", "bot_setup")
    battle_runtime = _import_any("bangbang.engine.battle_runtime", "battle_runtime")
    bp = _import_any("bangbang.persistence.battle_persistence", "battle_persistence")
    bot_ai_mod = _import_any("bangbang.ai.legacy_policy", "bot_ai")

    sql_times = []
    for _ in range(100):
        ts = time.perf_counter()
        with storage.connection() as db:
            db.execute("SELECT 1").fetchone()
        sql_times.append((time.perf_counter() - ts) * 1000.0)

    BattleMap = _import_any("bangbang.engine.geometry", "battle_map").BattleMap
    geom = BattleMap(19)
    rng = random.Random(77)
    pairs = [((rng.randint(100, 1800), rng.randint(100, 1200)), (rng.randint(100, 1800), rng.randint(100, 1200))) for _ in range(2000)]

    geom._wall_contact_cached.cache_clear()
    ts = time.perf_counter()
    for a, b in pairs:
        geom.wall_contact(a, b, 36)
    geom_cpp_ms = round((time.perf_counter() - ts) * 1000.0, 2)

    saved_idx = geom._cpp_move_index
    geom._cpp_move_index = None
    geom._wall_contact_cached.cache_clear()
    ts = time.perf_counter()
    for a, b in pairs:
        geom.wall_contact(a, b, 36)
    geom_py_ms = round((time.perf_counter() - ts) * 1000.0, 2)
    geom._cpp_move_index = saved_idx
    geom._wall_contact_cached.cache_clear()

    scenarios_cfg = [
        ("idle_passive_1v1", 0, 1, "legacy", False),
        ("1v1_legacy", 0, 1, "legacy", True),
        ("1v1_elite", 0, 1, "elite_v1", True),
        ("3v3_legacy", 2, 3, "legacy", True),
        ("3v3_elite", 2, 3, "elite_v1", True),
        ("5v5_legacy", 4, 5, "legacy", True),
        ("5v5_elite", 4, 5, "elite_v1", True),
    ]

    scenarios_out = {}
    pro_nav_mod = _import_any("bangbang.ai.elite.pro_navigation", "bot_pro_navigation")
    orig_nav_path = bot_ai_mod.Navigation.path
    orig_pro_path = pro_nav_mod.path

    for sname, allies, enemies, ai_name, bot_attacks in scenarios_cfg:
        nav_times = []

        def timed_nav_path(self, *fargs, _orig=orig_nav_path, _buf=nav_times, **fkwargs):
            t_a = time.perf_counter()
            res = _orig(self, *fargs, **fkwargs)
            _buf.append((time.perf_counter() - t_a) * 1000.0)
            return res

        def timed_pro_path(*fargs, _orig=orig_pro_path, _buf=nav_times, **fkwargs):
            t_a = time.perf_counter()
            res = _orig(*fargs, **fkwargs)
            _buf.append((time.perf_counter() - t_a) * 1000.0)
            return res

        bot_ai_mod.Navigation.path = timed_nav_path
        pro_nav_mod.path = timed_pro_path

        try:
            with storage.for_profile(30000791):
                with storage.connection() as db:
                    state, _ = storage.load_world()
                state["game_token"] = 123
                state["room"] = {"room_id": 1001, "map_id": 19, "mode": 3, "room_type": 2, "name": sname}
                setup = {
                    "mode": "pk_robo", "allies": [5] * allies, "enemies": [5] * enemies,
                    "quanvu_execute_hint": False, "bot_ai": ai_name,
                    "bot_ai_allies": ai_name, "bot_ai_enemies": ai_name,
                    "bot_guild": True, "bot_crystals": True, "bot_military": True,
                }
                bot_setup.configure_room(state, None, setup=setup, rng=random.Random(123))
                state["battle"] = {"scene_id": 9901, "map_id": 19, "mode": 3, "room_type": 2, "entered": True, "loaded": 100, "entered_at": 1000}

                now_box = [10000]
                t_init = time.perf_counter()
                arena = battle_runtime.BattleArena(state, clock=lambda: now_box[0], rng=random.Random(456), bot_attacks=bot_attacks)
                init_ms = round((time.perf_counter() - t_init) * 1000.0, 2)

                for _ in range(25):
                    now_box[0] += args.step_ms
                    arena.tick(now_box[0])
                nav_times.clear()

                tick_times = []
                nonempty = 0
                total_pkts = 0
                for _ in range(300):
                    now_box[0] += args.step_ms
                    ts = time.perf_counter()
                    pkts = arena.tick(now_box[0])
                    tick_times.append((time.perf_counter() - ts) * 1000.0)
                    if pkts:
                        nonempty += 1
                        total_pkts += len(pkts)

                dump_times = []
                snap_text = ""
                for _ in range(15):
                    ts = time.perf_counter()
                    snap_text = bp.dump_arena(arena, now_box[0])
                    dump_times.append((time.perf_counter() - ts) * 1000.0)

                restore_times = []
                for _ in range(5):
                    ts = time.perf_counter()
                    bp.restore_arena(dict(state), snap_text, clock=lambda: now_box[0])
                    restore_times.append((time.perf_counter() - ts) * 1000.0)

                save_times = []
                state_json = json.dumps(state, separators=(",", ":"), ensure_ascii=False)
                with storage.connection() as wdb:
                    for _ in range(20):
                        ts = time.perf_counter()
                        wdb.execute("BEGIN IMMEDIATE")
                        wdb.execute("UPDATE worlds SET state=?, arena=?, updated_ms=? WHERE profile_id=30000791",
                                    (state_json, snap_text, int(time.time() * 1000)))
                        wdb.commit()
                        save_times.append((time.perf_counter() - ts) * 1000.0)

                rss_cur, rss_pk = _rss_mb()
                entry = {
                    "actors": len(arena.actors),
                    "init_ms": init_ms,
                    "tick_p50_ms": _pct(tick_times, 50),
                    "tick_p95_ms": _pct(tick_times, 95),
                    "tick_p99_ms": _pct(tick_times, 99),
                    "tick_max_ms": round(max(tick_times), 3),
                    "nonempty_ticks_of_300": nonempty,
                    "total_packets": total_pkts,
                    "nav_path_calls": len(nav_times),
                    "nav_path_p50_ms": _pct(nav_times, 50),
                    "nav_path_p95_ms": _pct(nav_times, 95),
                    "nav_path_max_ms": round(max(nav_times), 3) if nav_times else 0.0,
                    "snap_kb": round(len(snap_text.encode("utf-8")) / 1024.0, 1),
                    "dump_cpp_p50_ms": _pct(dump_times, 50),
                    "dump_cpp_p95_ms": _pct(dump_times, 95),
                    "restore_p50_ms": _pct(restore_times, 50),
                    "sqlite_save_p50_ms": _pct(save_times, 50),
                    "sqlite_save_p95_ms": _pct(save_times, 95),
                    "rss_mb": rss_cur,
                    "rss_peak_mb": rss_pk,
                }
                if sname == "5v5_elite":
                    orig_enc = bp.encode_checkpoint_graph
                    bp.encode_checkpoint_graph = lambda *a, **kw: NotImplemented
                    py_dumps = []
                    for _ in range(10):
                        ts = time.perf_counter()
                        bp.dump_arena(arena, now_box[0])
                        py_dumps.append((time.perf_counter() - ts) * 1000.0)
                    bp.encode_checkpoint_graph = orig_enc
                    entry["dump_python_p50_ms"] = _pct(py_dumps, 50)
                    entry["dump_python_p95_ms"] = _pct(py_dumps, 95)

                    mp_times = []
                    with storage.connection() as mdb:
                        for _ in range(20):
                            ts = time.perf_counter()
                            sn = bp.dump_arena(arena, now_box[0])
                            mdb.execute("BEGIN IMMEDIATE")
                            mdb.execute(
                                "INSERT INTO multiplayer_matches VALUES(?,?,?,?,?,?) "
                                "ON CONFLICT(room_id) DO UPDATE SET match_uuid=excluded.match_uuid,phase=excluded.phase,"
                                "state=excluded.state,arena=excluded.arena,updated_ms=excluded.updated_ms",
                                (7777, "bench-uuid", "battle", state_json, sn, int(time.time() * 1000)),
                            )
                            mdb.commit()
                            mp_times.append((time.perf_counter() - ts) * 1000.0)
                    mp_persist_p50 = _pct(mp_times, 50)
                    mp_persist_p95 = _pct(mp_times, 95)

                    async_cp = _import_any("bangbang.persistence.async_checkpoint", "async_checkpoint")
                    async_only_times = []
                    async_tick_times = []
                    for i in range(20):
                        ts0 = time.perf_counter()
                        sn = bp.dump_arena(arena, now_box[0])
                        ts1 = time.perf_counter()
                        async_cp.writer.submit_multiplayer(
                            db_path, 7777, f"bench-uuid-{i}", "battle", state_json, sn, []
                        )
                        ts2 = time.perf_counter()
                        async_only_times.append((ts2 - ts1) * 1000.0)
                        async_tick_times.append((ts2 - ts0) * 1000.0)
                    assert async_cp.writer.flush(("mp_match", 7777), timeout=5.0), "AsyncCheckpointWriter flush timed out"
                    async_enqueue_p50 = _pct(async_only_times, 50)
                    async_tick_persist_p50 = _pct(async_tick_times, 50)

                scenarios_out[sname] = entry
        finally:
            bot_ai_mod.Navigation.path = orig_nav_path
            pro_nav_mod.path = orig_pro_path

    app_mod = _import_any("bangbang.network.http_server", "app")
    auth_mod = _import_any("bangbang.services.auth_service", "auth_store")
    app_mod.DATA = db_path.parent
    app_mod.STORE = auth_mod.Store(db_path)
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        http_port = s.getsockname()[1]
    app_mod.Server.allow_reuse_address = True
    httpd = app_mod.Server(("127.0.0.1", http_port), app_mod.Handler)
    t_h = threading.Thread(target=httpd.serve_forever, daemon=True)
    t_h.start()
    try:
        conn = http.client.HTTPConnection("127.0.0.1", http_port, timeout=10)
        health_rtts = []
        for _ in range(50):
            ts = time.perf_counter()
            conn.request("GET", "/health")
            r = conn.getresponse()
            r.read()
            assert r.status == 200
            health_rtts.append((time.perf_counter() - ts) * 1000.0)

        ts = time.perf_counter()
        conn.request("GET", "/html5/m6_asset_catalog.json", headers={"Accept-Encoding": "gzip"})
        rgz = conn.getresponse()
        gz_bytes = rgz.read()
        gz_ms = round((time.perf_counter() - ts) * 1000.0, 1)

        ts = time.perf_counter()
        conn.request("GET", "/html5/m6_asset_catalog.json", headers={"Accept-Encoding": "identity"})
        rraw = conn.getresponse()
        raw_bytes = rraw.read()
        raw_ms = round((time.perf_counter() - ts) * 1000.0, 1)
        conn.close()
    finally:
        httpd.shutdown()
        httpd.server_close()

    res = {
        "step_ms": args.step_ms,
        "rss_start_mb": rss_start,
        "rss_after_preload_mb": rss_after_preload,
        "preload_ms": preload_ms,
        "geometry_2000_queries_cpp_ms": geom_cpp_ms,
        "geometry_2000_queries_py_ms": geom_py_ms,
        "mp_persist_5v5_p50_ms": mp_persist_p50,
        "mp_persist_5v5_p95_ms": mp_persist_p95,
        "async_enqueue_p50_ms": async_enqueue_p50,
        "async_tick_persist_p50_ms": async_tick_persist_p50,
        "sqlite_connect_query_close_p50_ms": _pct(sql_times, 50),
        "sqlite_connect_query_close_p95_ms": _pct(sql_times, 95),
        "http_loopback": {
            "health_rtt_p50_ms": _pct(health_rtts, 50),
            "health_rtt_p95_ms": _pct(health_rtts, 95),
            "m6_catalog_http_gzip_ms": gz_ms,
            "m6_catalog_http_gzip_mb": round(len(gz_bytes) / (1024 * 1024), 2),
            "m6_catalog_http_raw_ms": raw_ms,
            "m6_catalog_http_raw_mb": round(len(raw_bytes) / (1024 * 1024), 2),
        },
        "scenarios": scenarios_out,
    }
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    Path(args.out).write_text(json.dumps(res, indent=2), encoding="utf-8")
    print("Benchmark saved to", args.out)
    print("5v5_elite:", json.dumps(scenarios_out["5v5_elite"], indent=2))
    print("mp_persist_5v5:", mp_persist_p50, "p95:", mp_persist_p95)
    print("sqlite_open_close_p50:", res["sqlite_connect_query_close_p50_ms"])
    print("http_loopback:", json.dumps(res["http_loopback"], indent=2))


if __name__ == "__main__":
    main()
