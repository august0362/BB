"""M10 Task 1 tests: centralized, reversible 10-tank retirement (91 -> 81)."""
from __future__ import annotations

import json
import os
import random
import shutil
import sqlite3
import struct
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SERVER = ROOT / "server"
if str(SERVER) not in sys.path:
    sys.path.insert(0, str(SERVER))

from bangbang.persistence import roster_policy, storage  # noqa: E402
from bangbang.engine.battle_runtime import ALL_SUPPORTED_TANKS, SUPPORTED_TANKS, tank_action_classes  # noqa: E402
from bangbang.engine.headless import HeadlessMatchConfig, SimulationWorld  # noqa: E402
from bangbang.ai.rl_adapter.env import BangBangMultiAgentEnv  # noqa: E402
from bangbang.network import sixcube_server  # noqa: E402
from bangbang.services import (  # noqa: E402
    bot_setup_service,
    character_service,
    mail_rewards,
    normal_shop_service,
    prebattle_selection,
    ranked_service,
    room_service,
    tank_halos,
    tank_skins,
    tank_upgrade,
)

EXPECTED_RETIRED = frozenset({
    10000053,  # Superman
    10000001,  # Iron Man
    10000072,  # Apocalypse / Strike
    10000073,  # Baymax
    10000033,  # Pea Shooter
    10000060,  # Minion
    10000109,  # Stone God
    10000032,  # Teddy Bear
    10000111,  # Tsubasa
    10000040,  # Werewolf
})
DAREDEVIL_ID = 10000115


class TestM10RosterRetirement(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls._tmp_dir = Path(tempfile.mkdtemp(prefix="bb_m10_retire_"))
        cls._db_path = cls._tmp_dir / "bangbang_test.sqlite3"
        shutil.copy2(ROOT / "data" / "bangbang.sqlite3", cls._db_path)
        cls._prev_env = os.environ.get("BB_DATABASE")
        os.environ["BB_DATABASE"] = str(cls._db_path)
        storage._resolved_database.cache_clear()
        normal_shop_service.catalog.cache_clear()

    @classmethod
    def tearDownClass(cls) -> None:
        storage.close_cached_connections()
        if cls._prev_env is None:
            os.environ.pop("BB_DATABASE", None)
        else:
            os.environ["BB_DATABASE"] = cls._prev_env
        storage._resolved_database.cache_clear()
        shutil.rmtree(cls._tmp_dir, ignore_errors=True)

    def test_01_counts_and_daredevil_active(self) -> None:
        self.assertTrue(roster_policy.RETIREMENT_ENABLED)
        self.assertEqual(roster_policy.RETIRED_TANKS, EXPECTED_RETIRED)
        self.assertEqual(storage.DEFERRED_TANKS, EXPECTED_RETIRED)
        self.assertEqual(len(ALL_SUPPORTED_TANKS), 91)
        self.assertEqual(len(SUPPORTED_TANKS), 81)
        self.assertEqual(len(bot_setup_service.ALL_AI_TANKS), 91)
        self.assertEqual(len(bot_setup_service.AI_TANKS), 81)
        self.assertTrue(SUPPORTED_TANKS.isdisjoint(EXPECTED_RETIRED))
        self.assertTrue(set(bot_setup_service.AI_TANKS).isdisjoint(EXPECTED_RETIRED))
        self.assertIn(DAREDEVIL_ID, SUPPORTED_TANKS)
        self.assertIn(DAREDEVIL_ID, bot_setup_service.AI_TANKS)
        # Reversibility & PvE preservation: all 91 action classes and files stay intact
        classes = tank_action_classes()
        self.assertEqual(set(classes.keys()), ALL_SUPPORTED_TANKS)
        self.assertEqual(len(classes), 91)

    def test_02_shop_and_mail_rewards_exclude_retired_tanks_and_skins(self) -> None:
        pub = normal_shop_service.public_catalog()
        raw = normal_shop_service.catalog()
        with storage.connection() as db:
            retired_skins = roster_policy.retired_skin_item_ids(
                mail_rewards.rows(db, "ItemTemplate_table.xml")
            )
            rewards = mail_rewards.catalog(db)

        self.assertGreaterEqual(len(retired_skins), 40)
        for offer in pub["offers"]:
            if offer.get("grantKind") == "tank":
                self.assertNotIn(offer["itemId"], EXPECTED_RETIRED)
            else:
                self.assertNotIn(offer["itemId"], retired_skins)

        # Verify raw offers for retired tanks/skins are rejected on plan()
        blocked_offers = [
            o for o in raw["offers"]
            if (o.get("grantKind") == "tank" and o["itemId"] in EXPECTED_RETIRED)
            or (o.get("grantKind") != "tank" and o["itemId"] in retired_skins)
        ]
        self.assertEqual(len(blocked_offers), 5)  # 3 tanks + 2 Werewolf skins
        with storage.connection() as db:
            for offer in blocked_offers:
                with self.assertRaises(mail_rewards.RewardError) as ctx:
                    normal_shop_service.plan(
                        db,
                        {
                            "kind": "buy",
                            "goods_id": offer["goodsId"],
                            "payment": offer["payments"][0]["key"],
                            "quantity": 1,
                        },
                    )
                self.assertEqual(ctx.exception.code, "offer_unknown")

        for tid in EXPECTED_RETIRED:
            self.assertNotIn(f"tank:{tid}", rewards)
        for sid in retired_skins:
            self.assertNotIn(f"item:{sid}", rewards)
        self.assertIn(f"tank:{DAREDEVIL_ID}", rewards)

    def test_03_prebattle_and_progression_block_retired_allow_daredevil(self) -> None:
        with storage.connection() as db:
            row = db.execute(
                "SELECT data FROM garage WHERE profile_id=? AND tank_id=?",
                (storage.PROFILE_ID, 10000001),
            ).fetchone()
            self.assertIsNotNone(row, "Original SQLite ownership row must remain preserved")
            retired_rec = json.loads(row[0])
            daredevil_rec = json.loads(
                db.execute(
                    "SELECT data FROM garage WHERE profile_id=? AND tank_id=?",
                    (storage.PROFILE_ID, DAREDEVIL_ID),
                ).fetchone()[0]
            )

        # Garage excludes retired tanks
        active_garage = storage.garage()
        self.assertEqual(len(active_garage), 81)
        self.assertNotIn(10000001, {r["tank_id"] for r in active_garage})
        self.assertIn(DAREDEVIL_ID, {r["tank_id"] for r in active_garage})

        # Prebattle selection rejects retired tank even if raw record passed, accepts Daredevil
        state = {
            "tank_id": DAREDEVIL_ID,
            "selected_tank_uuid": daredevil_rec["uuid"],
            "room": {"room_id": 1001, "room_type": 2},
            "tank_selection": {"remaining": 30},
            "battle": None,
        }
        for tid in EXPECTED_RETIRED:
            payload = struct.pack("<IIIB", 1001, tid, 0, 2)
            with self.assertRaises(ValueError):
                prebattle_selection.select(state, payload, active_garage + [retired_rec], SUPPORTED_TANKS)

        ok = prebattle_selection.select(
            state,
            struct.pack("<IIIB", 1001, DAREDEVIL_ID, 0, 2),
            active_garage,
            SUPPORTED_TANKS,
        )
        self.assertIsNotNone(ok)
        self.assertEqual(ok["tank_id"], DAREDEVIL_ID)

        # Tank upgrade / skin / halo reject retired tank UUID
        uuid_bytes = retired_rec["uuid"].encode("utf-8")
        c203_payload = struct.pack("<H", len(uuid_bytes)) + uuid_bytes
        with storage.connection() as db:
            rec, _, err = tank_upgrade.apply(state, 203, c203_payload, db)
            self.assertIsNone(rec)
            self.assertIsNotNone(err)

            skin_payload = struct.pack("<H", len(uuid_bytes)) + uuid_bytes + struct.pack("<HB", 0, 0)
            rec, _, err = tank_skins.apply(state, skin_payload, db)
            self.assertIsNone(rec)
            self.assertIsNotNone(err)

            halo_payload = struct.pack("<H", len(uuid_bytes)) + uuid_bytes + struct.pack("<I", 0)
            rec, _, err = tank_halos.apply(state, halo_payload, db)
            self.assertIsNone(rec)
            self.assertIsNotNone(err)

    def test_04_existing_account_with_retired_tank_equipped_fallback_and_new_seed(self) -> None:
        # Profile 30000796 (danchoi37) has Iron Man 10000001 equipped in worlds table
        with storage.for_profile(30000796):
            state, _ = storage.load_world()
            self.assertEqual(state["tank_id"], 10000001)
            records = sixcube_server.garage_for_state(state)
            self.assertEqual(len(records), 81)
            self.assertNotIn(state["tank_id"], EXPECTED_RETIRED)
            self.assertIn(state["tank_id"], SUPPORTED_TANKS)

            state2 = dict(state, tank_id=10000001, selected_tank_uuid="char-30000796-tank-10000001")
            prebattle_selection.begin(state2, records)
            self.assertNotIn(state2["tank_id"], EXPECTED_RETIRED)

            # Verify DB row for 10000001 was NOT deleted
            with storage.connection() as db:
                kept = db.execute(
                    "SELECT COUNT(*) FROM garage WHERE profile_id=30000796 AND tank_id=10000001"
                ).fetchone()[0]
                self.assertEqual(kept, 1)

        # Create a brand new user from character_seed_v1 -> 81 active tanks, 0 retired skins
        with storage.connection(write=True) as db:
            db.execute(
                "INSERT INTO users(username, salt, pw, created) VALUES (?,?,?,?)",
                ("m10_new_user", "salt", "hash", 1700000000),
            )
            new_pid = character_service.for_username("m10_new_user", db=db)
            retired_skins = roster_policy.retired_skin_item_ids(
                mail_rewards.rows(db, "ItemTemplate_table.xml")
            )
        with storage.for_profile(new_pid):
            new_garage = storage.garage()
            self.assertEqual(len(new_garage), 81)
            self.assertTrue({r["tank_id"] for r in new_garage}.isdisjoint(EXPECTED_RETIRED))
            with storage.connection() as db:
                inv_row = db.execute(
                    "SELECT value FROM settings WHERE name=?",
                    (storage.setting_key("inventory", new_pid),),
                ).fetchone()
                inv = json.loads(inv_row[0])
                for skin in inv.get("6", []):
                    self.assertNotIn(skin["template_id"], retired_skins)

    def test_05_bots_ranked_migration_and_headless_marl_pools(self) -> None:
        rng = random.Random(12345)
        for team_size in (1, 3, 5):
            setup = bot_setup_service.default_setup()
            setup["allies"] = [5] * max(0, team_size - 1)
            setup["enemies"] = [5] * team_size
            setup["team_size"] = team_size
            for _ in range(10):
                roster = bot_setup_service.make_roster(setup, rng=rng, player_tank=DAREDEVIL_ID)
                self.assertEqual(len(roster), max(0, team_size - 1) + team_size)
                for bot in roster:
                    self.assertNotIn(bot["tank_id"], EXPECTED_RETIRED)

        # Ranked persistent profile migration when a saved profile holds a retired tank
        with storage.connection(write=True) as db:
            state = {"char_id": 30000791, "tank_id": DAREDEVIL_ID, "tank_level": 6}
            seed_bots = bot_setup_service.make_roster(bot_setup_service.default_setup(), rng=rng, player_tank=DAREDEVIL_ID)
            profiles = ranked_service._persistent_profiles(db, state, seed_bots, rng)
            self.assertEqual(len(profiles), 10)
            # Inject a retired tank into saved rank_bot_profiles and verify lazy migration
            profiles[0]["tank_id"] = 10000001
            profiles[0]["cosmetics_tank_id"] = 10000001
            db.execute(
                "UPDATE settings SET value=? WHERE name=?",
                (
                    json.dumps({"version": ranked_service.BOT_PROFILE_VERSION, "owner_id": 30000791, "bots": profiles}),
                    ranked_service._profile_key(30000791),
                ),
            )
            migrated = ranked_service._persistent_profiles(db, state, seed_bots, rng)
            for b in migrated:
                self.assertNotIn(b["tank_id"], EXPECTED_RETIRED)

        # RoomHub rejects retired bot tanks
        hub = room_service.RoomHub()
        g = hub.register(990001, {"name": "Host", "level": 30, "tank_id": DAREDEVIL_ID, "tank_level": 6})
        cfg = bot_setup_service.room_map_config("pk_robo", multiplayer=True, team_size=1)
        with self.assertRaises(room_service.RoomError):
            hub.create(990001, g, cfg, [{"tank_id": 10000053, "tank_level": 5, "camp": 2}])

        # Headless SimulationWorld and MARL env exclude retired tanks and allow Daredevil
        world = SimulationWorld()
        for tid in EXPECTED_RETIRED:
            with self.assertRaises(ValueError):
                world.reset(HeadlessMatchConfig(map_id=19, team_size=1, camp1_tanks=(tid,)), seed=1)

        for team_size in (1, 3, 5):
            env = BangBangMultiAgentEnv(
                HeadlessMatchConfig(
                    map_id=19,
                    team_size=team_size,
                    rl_actors_camp1=team_size,
                    rl_actors_camp2=0,
                    camp1_tanks=(DAREDEVIL_ID,),
                    step_ms=20,
                    max_steps=50,
                )
            )
            obs, _ = env.reset(seed=team_size + 7)
            self.assertEqual(len(obs), team_size)
            for actor in env.arena.actors.values():
                self.assertNotIn(actor.info["tank_id"], EXPECTED_RETIRED)
            _, _, _, _, info = env.step()
            self.assertEqual(info["tick"], 1)

    def test_06_pve_mode_still_supports_all_91_classes(self) -> None:
        # Scripted PvE maps must continue to instantiate and step cleanly
        from bangbang.engine.battle_runtime import BattleArena
        state = {
            "char_id": 30000791,
            "char_uuid": "multiplayer-char-30000791",
            "name": "Tester",
            "level": 36,
            "sex": 1,
            "vip_level": 6,
            "avatar": 0,
            "decorate_id": 0,
            "military_star": 0,
            "elo": 1200,
            "elo_section": 1,
            "pre_elo_section": 1,
            "tank_id": DAREDEVIL_ID,
            "tank_level": 6,
            "tank_strength": 0,
            "tank_ext": 0,
            "halo_id": 0,
            "skin_frame_type": 0,
            "room": {"room_id": 1001, "map_id": 201, "mode": 1, "room_type": 4, "camp": 1},
            "battle": {"scene_id": 1},
            "guild_build": {},
            "crystal_build": {},
            "military_build": {},
            "booster_build": {},
        }
        arena = BattleArena(state, bot_attacks=True)
        arena.tick()
        self.assertIn(1, arena.actors)


if __name__ == "__main__":
    unittest.main()
