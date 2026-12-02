"""Comprehensive M11 Tank Extensibility & Architecture verification suite.

Tests default isolation (81 active / 10 retired / 0 dev fixtures), enabled
dev-only fixture tanks (aegis_vanguard & volt_striker), PvP & PvE rulesets,
1v1/3v3/5v5 simulations, MARL OBS_DIM=120 parity, Kakashi BorrowedE isolation &
expiry, checkpoint round-trips, HTTP endpoints + path traversal rejection, and
zero mutation of data/bangbang.sqlite3.
"""
from __future__ import annotations

import hashlib
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
import json
import os
from pathlib import Path
import shutil
import sys
import tempfile
import threading
import unittest

ROOT = Path(__file__).resolve().parents[1]
SERVER_DIR = ROOT / "server"
if str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))

from bangbang.ai.rl_adapter.env import BangBangMultiAgentEnv
from bangbang.ai.rl_adapter.spaces import OBS_DIM, AgentAction
from bangbang.engine import battle_runtime
from bangbang.engine.headless import HeadlessMatchConfig, SimulationWorld
from bangbang.gameplay.tanks.custom_assets import PNG_SIGNATURE
from bangbang.gameplay.tanks.registry import REGISTRY
from bangbang.network.http_server import Handler
from bangbang.persistence import battle_persistence, storage, template_repo
from bangbang.services import bot_setup_service

EXPECTED_DB_SHA256 = "69732231c72e470919d3dfa7ae16af0fe1f7f5c9a9327ec0c9f56ed86f46885d"


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def _prepare_temp_db() -> Path:
    tmp_dir = Path(tempfile.gettempdir()) / "bangbang_tests"
    tmp_dir.mkdir(parents=True, exist_ok=True)
    src = ROOT / "data" / "bangbang.sqlite3"
    dst = tmp_dir / "m11_extensibility.sqlite3"
    for ext in ("", "-wal", "-shm", "-journal"):
        p = Path(str(dst) + ext)
        if p.exists():
            p.unlink()
    shutil.copy2(src, dst)
    return dst


def _set_fixtures(enabled: bool) -> None:
    if enabled:
        os.environ["BB_ENABLE_DEV_FIXTURES"] = "1"
    else:
        os.environ.pop("BB_ENABLE_DEV_FIXTURES", None)
    os.environ.pop("BB_ENABLE_CUSTOM_TANKS", None)
    REGISTRY.reload_custom_tanks()


class TestM11TankExtensibility(unittest.TestCase):
    db_path: Path
    prev_db_env: str | None

    @classmethod
    def setUpClass(cls) -> None:
        cls.repo_db = ROOT / "data" / "bangbang.sqlite3"
        assert _sha256_file(cls.repo_db) == EXPECTED_DB_SHA256
        cls.db_path = _prepare_temp_db()
        cls.prev_db_env = os.environ.get("BB_DATABASE")
        os.environ["BB_DATABASE"] = str(cls.db_path)
        storage._resolved_database.cache_clear()
        _set_fixtures(False)
        SimulationWorld.warmup(map_ids=(14, 19), db_path=cls.db_path)
        template_repo.preload()

    @classmethod
    def tearDownClass(cls) -> None:
        _set_fixtures(False)
        storage.close_cached_connections()
        if cls.prev_db_env is None:
            os.environ.pop("BB_DATABASE", None)
        else:
            os.environ["BB_DATABASE"] = cls.prev_db_env
        storage._resolved_database.cache_clear()
        assert _sha256_file(cls.repo_db) == EXPECTED_DB_SHA256

    def tearDown(self) -> None:
        _set_fixtures(False)

    def test_01_default_roster_preserves_81_active_and_10_retired_zero_fixtures(self) -> None:
        self.assertEqual(len(REGISTRY.active_tank_ids()), 81)
        self.assertEqual(len(REGISTRY.retired_tank_ids()), 10)
        self.assertEqual(len(REGISTRY.all_tank_ids()), 91)
        self.assertEqual(len(REGISTRY.custom_definitions()), 0)
        self.assertEqual(len(battle_runtime.SUPPORTED_TANKS), 81)
        self.assertNotIn(10000991, battle_runtime.SUPPORTED_TANKS)
        self.assertNotIn(10000992, battle_runtime.SUPPORTED_TANKS)
        self.assertNotIn(10000991, bot_setup_service.AI_TANKS)
        self.assertNotIn(10000992, bot_setup_service.AI_TANKS)

        # Retired tanks remain available for legacy/PvE encounter parity via action_classes.
        classes = battle_runtime.tank_action_classes()
        self.assertEqual(len(classes), 91)
        self.assertIn(10000001, classes)

    def test_02_dev_fixtures_enable_both_custom_tanks_and_garage_exclusion_rules(self) -> None:
        _set_fixtures(True)
        self.assertEqual(len(REGISTRY.active_tank_ids()), 83)
        self.assertEqual(len(REGISTRY.retired_tank_ids()), 10)
        self.assertEqual(len(REGISTRY.custom_definitions()), 2)
        self.assertIn(10000991, battle_runtime.SUPPORTED_TANKS)
        self.assertIn(10000992, battle_runtime.SUPPORTED_TANKS)
        self.assertIn(10000991, bot_setup_service.AI_TANKS)
        self.assertIn(10000992, bot_setup_service.AI_TANKS)
        self.assertFalse(REGISTRY.get(10000991).acquirable)
        self.assertFalse(REGISTRY.get(10000992).acquirable)
        # Verify synthetic custom garage records serialize cleanly via Sixcube tank_instance_payload
        from bangbang.persistence import storage_import
        garage_rows = storage.garage()
        custom_rows = [r for r in garage_rows if r["tank_id"] in (10000991, 10000992)]
        self.assertEqual(len(custom_rows), 2)
        for rec in custom_rows:
            self.assertTrue(storage_import.tank_instance_payload(rec))

    def test_03_pvp_pve_team_sizes_1v1_3v3_5v5_and_marl_obs120(self) -> None:
        _set_fixtures(True)
        for ruleset in ("pvp_competitive", "pve_progression"):
            for team_size, c1, c2 in (
                (1, (10000991,), (10000992,)),
                (3, (10000991, 10000019, 10000003), (10000992, 10000029, 10000031)),
                (5, (10000991, 10000019, 10000003, 10000039, 10000056), (10000992, 10000029, 10000041, 10000042, 10000034)),
            ):
                world = SimulationWorld()
                world.reset(
                    HeadlessMatchConfig(
                        map_id=14,
                        team_size=team_size,
                        rl_actors_camp1=team_size,
                        rl_actors_camp2=0 if team_size in (1, 5) else team_size,
                        camp1_tanks=c1,
                        camp2_tanks=c2,
                        bot_ai="elite_v1" if team_size == 5 else "legacy",
                        ruleset=ruleset,
                    ),
                    seed=100 + team_size,
                )
                for _ in range(15):
                    world.step(None)
                player_tids = {
                    world.arena.actors[aid].info["tank_id"]
                    for aid in world.arena.actors
                    if not world.arena.actors[aid].info.get("npc_template")
                    and not world.arena.actors[aid].info.get("base_robot")
                }
                self.assertIn(10000991, player_tids)
                self.assertIn(10000992, player_tids)

        # Default competitive match rejects retired tanks, while PvE scripted encounter retains 91 legacy + custom classes
        with self.assertRaises(ValueError):
            SimulationWorld().reset(
                HeadlessMatchConfig(
                    map_id=14,
                    team_size=1,
                    camp1_tanks=(10000001,),
                    camp2_tanks=(10000991,),
                ),
                seed=77,
            )
        pve_classes = battle_runtime.tank_action_classes()
        self.assertIn(10000001, pve_classes)
        self.assertIn(10000991, pve_classes)

        # MARL MultiAgentEnv with custom tanks keeps OBS_DIM == 120
        env = BangBangMultiAgentEnv(
            HeadlessMatchConfig(
                map_id=14,
                team_size=1,
                rl_actors_camp1=1,
                rl_actors_camp2=1,
                camp1_tanks=(10000991,),
                camp2_tanks=(10000992,),
                max_steps=60,
            )
        )
        obs, _ = env.reset(seed=9)
        self.assertEqual(len(obs[1]), OBS_DIM)
        self.assertEqual(OBS_DIM, 120)
        for step_idx in range(10):
            act = AgentAction(move_dir=step_idx % 8, attack=(step_idx % 2 == 0), skill=1 if step_idx == 2 else 0, aim_dx=1.0, aim_dy=0.0)
            obs2, _, terms, truncs, _ = env.step({aid: act for aid in obs})
            self.assertEqual(len(obs2[1]), 120)
            if terms.get("__all__") or truncs.get("__all__"):
                break

    def test_04_kakashi_borrows_volt_striker_cleanly_and_expires(self) -> None:
        _set_fixtures(True)
        world = SimulationWorld()
        world.reset(
            HeadlessMatchConfig(
                map_id=14,
                team_size=1,
                rl_actors_camp1=1,
                rl_actors_camp2=1,
                camp1_tanks=(10000055,),
                camp2_tanks=(10000992,),
                ruleset="pvp_competitive",
            ),
            seed=55,
        )
        arena = world.arena
        k = arena.actors[1]
        volt = arena.actors[2]
        k.position = (500, 500)
        volt.position = (650, 500)
        k.motion = None
        volt.motion = None

        # Copy Volt Striker E (slot 1) and checkpoint while active
        copy_pkts = k.cast(1, k.position, volt.position, volt.id, arena.clock())
        self.assertTrue(copy_pkts)
        self.assertIsNotNone(k.borrowed)

        saved = battle_persistence.dump_arena(arena)
        restored = battle_persistence.restore_arena(arena.state, saved, arena.clock)
        self.assertIsNotNone(restored.actors[1].borrowed)
        self.assertTrue(battle_persistence.resume_packets(restored))

        # Cast copied E (cloned 3-pellet fan) and verify completion clears borrowed slot
        e_pkts = k.cast(1, k.position, volt.position, volt.id, arena.clock())
        self.assertTrue(e_pkts)
        for _ in range(12):
            world.step(None)
        self.assertLess(volt.hp, volt.max_hp)
        self.assertIsNone(k.borrowed)

    def test_05_http_custom_catalogs_and_asset_traversal_protection(self) -> None:
        _set_fixtures(True)
        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        port = server.server_address[1]
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            def _get(req_path: str) -> tuple[int, bytes]:
                conn = HTTPConnection("127.0.0.1", port, timeout=5.0)
                try:
                    conn.request("GET", req_path)
                    resp = conn.getresponse()
                    return resp.status, resp.read()
                finally:
                    conn.close()

            status, body = _get("/api/roster_policy")
            self.assertEqual(status, 200)
            policy = json.loads(body.decode("utf-8"))
            self.assertTrue(policy["retirementEnabled"])
            self.assertEqual(len(policy["retiredTankIds"]), 10)

            status, body = _get("/api/custom_tanks/battle_catalog.json")
            self.assertEqual(status, 200)
            battle_cat = json.loads(body.decode("utf-8"))
            self.assertIn("10000991", battle_cat["tanks"])
            self.assertIn("10000992", battle_cat["tanks"])

            status, body = _get("/api/custom_tanks/ui_catalog.json")
            self.assertEqual(status, 200)
            ui_cat = json.loads(body.decode("utf-8"))
            self.assertIn("10000991", ui_cat["tanks"])
            self.assertIn("10000992", ui_cat["tanks"])

            status, body = _get("/custom-tanks/aegis_vanguard/assets/body.png")
            self.assertEqual(status, 200)
            self.assertTrue(body.startswith(PNG_SIGNATURE))

            # Path traversal outside assets directory must return 404
            status, _ = _get("/custom-tanks/aegis_vanguard/assets/../../registry.json")
            self.assertEqual(status, 404)
        finally:
            server.shutdown()
            server.server_close()

    def test_06_reference_database_sha256_intact(self) -> None:
        self.assertEqual(_sha256_file(self.repo_db), EXPECTED_DB_SHA256)
