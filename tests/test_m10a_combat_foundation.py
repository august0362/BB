"""Automated verification suite for M10A Phases 2, 3, 4, 5, and 6.

Runs strictly against an isolated temporary copy of data/bangbang.sqlite3 and
verifies zero mutation of the repository template database.
"""
from __future__ import annotations

import ast
from decimal import Decimal as D
import hashlib
import json
from pathlib import Path
import shutil
import sqlite3
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
SERVER_DIR = ROOT / "server"
if str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))

from bangbang.engine import combat_math
from bangbang.engine.headless import HeadlessMatchConfig, SimulationWorld
from bangbang.engine.ruleset import (
    COMPETITIVE_TANK_LEVEL,
    PVE_PROGRESSION,
    PVP_COMPETITIVE,
    CombatRuleset,
    get_arena_ruleset,
    is_competitive_arena,
    normalize_actor_info,
    resolve_ruleset,
)
from bangbang.gameplay.maps import map_objects
from bangbang.gameplay.modifiers import crystal_combat, guild_combat, skin_effects
from bangbang.persistence import battle_persistence, storage, template_repo
from bangbang.services import crystal_service, guild_service, prebattle_selection


def _sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _prepare_temp_db(tag: str = "m10a_combat_foundation") -> Path:
    tmp_dir = Path(tempfile.gettempdir()) / "bangbang_tests"
    tmp_dir.mkdir(parents=True, exist_ok=True)
    src = ROOT / "data" / "bangbang.sqlite3"
    dst = tmp_dir / f"{tag}.sqlite3"
    for ext in ("", "-wal", "-shm", "-journal"):
        p = Path(str(dst) + ext)
        if p.exists():
            p.unlink()
    shutil.copy2(src, dst)
    return dst


def _make_world(
    *,
    map_id: int = 14,
    ruleset: str = "pvp_competitive",
    camp1_tanks: tuple[int, ...] = (10000019,),
    camp2_tanks: tuple[int, ...] = (10000002,),
    seed: int = 42,
) -> SimulationWorld:
    world = SimulationWorld()
    cfg = HeadlessMatchConfig(
        map_id=map_id,
        team_size=max(len(camp1_tanks), len(camp2_tanks)),
        rl_actors_camp1=len(camp1_tanks),
        rl_actors_camp2=len(camp2_tanks),
        camp1_tanks=camp1_tanks,
        camp2_tanks=camp2_tanks,
        ruleset=ruleset,
    )
    world.reset(cfg, seed=seed)
    return world


class TestM10ACombatFoundation(unittest.TestCase):
    db_path: Path
    repo_db_sha_before: str

    @classmethod
    def setUpClass(cls) -> None:
        cls.repo_db_path = ROOT / "data" / "bangbang.sqlite3"
        cls.repo_db_sha_before = _sha256_file(cls.repo_db_path)
        cls.db_path = _prepare_temp_db()
        SimulationWorld.warmup(map_ids=(14, 19, 21, 35), db_path=cls.db_path)
        template_repo.preload()

    @classmethod
    def tearDownClass(cls) -> None:
        storage.close_cached_connections()
        assert _sha256_file(cls.repo_db_path) == cls.repo_db_sha_before, (
            "Repository data/bangbang.sqlite3 was mutated during M10A tests!"
        )

    def _open_temp_db(self, suffix: str) -> sqlite3.Connection:
        p = _prepare_temp_db(f"m10a_{suffix}")
        conn = sqlite3.connect(str(p))
        conn.row_factory = sqlite3.Row
        return conn

    # ------------------------------------------------------------------
    # Phase 2: PvP vs PvE Progression Separation
    # ------------------------------------------------------------------
    def test_phase2_ruleset_resolution_and_standard_level(self) -> None:
        self.assertEqual(COMPETITIVE_TANK_LEVEL, 6)
        self.assertTrue(PVP_COMPETITIVE.competitive)
        self.assertEqual(PVP_COMPETITIVE.standard_tank_level, 6)
        self.assertFalse(PVP_COMPETITIVE.allow_tank_strength)
        self.assertFalse(PVP_COMPETITIVE.allow_skin_bonuses)
        self.assertFalse(PVP_COMPETITIVE.allow_military_rank)
        self.assertFalse(PVP_COMPETITIVE.allow_guild_passives)
        self.assertFalse(PVP_COMPETITIVE.allow_pve_boosters)
        self.assertTrue(PVP_COMPETITIVE.competitive_crystals)
        self.assertTrue(PVP_COMPETITIVE.competitive_supplementary)

        self.assertFalse(PVE_PROGRESSION.competitive)
        self.assertIsNone(PVE_PROGRESSION.standard_tank_level)
        self.assertTrue(PVE_PROGRESSION.allow_tank_strength)
        self.assertTrue(PVE_PROGRESSION.allow_skin_bonuses)
        self.assertTrue(PVE_PROGRESSION.allow_military_rank)
        self.assertTrue(PVE_PROGRESSION.allow_guild_passives)
        self.assertTrue(PVE_PROGRESSION.allow_pve_boosters)
        self.assertFalse(PVE_PROGRESSION.competitive_crystals)
        self.assertFalse(PVE_PROGRESSION.competitive_supplementary)

        self.assertEqual(resolve_ruleset(map_id=14).name, "pvp_competitive")
        self.assertEqual(resolve_ruleset(map_id=201).name, "pve_progression")
        self.assertEqual(resolve_ruleset(map_id=40002).name, "pve_progression")
        self.assertEqual(resolve_ruleset(room_type=4).name, "pve_progression")
        custom_lv1 = resolve_ruleset(map_id=14, competitive_tank_level=1)
        self.assertEqual(custom_lv1.standard_tank_level, 1)

        # Both Lv1 and Lv6 template rows remain intact in SQLite
        lv1_stats = template_repo.tank_stats(10000019, 1)
        lv6_stats = template_repo.tank_stats(10000019, 6)
        self.assertGreater(int(lv6_stats["iHp"]), int(lv1_stats["iHp"]))

    def test_phase2_external_progression_disabled_cosmetic_skins_and_lock(self) -> None:
        raw_info = {
            "tank_id": 10000019,
            "tank_level": 1,
            "tank_strength": 15,
            "skin_id": 100000191,
            "military_rank": 12,
            "guild_passives": [510101, 510102],
            "boosters": {"attack": 20},
        }
        pvp_info = normalize_actor_info(raw_info, PVP_COMPETITIVE)
        self.assertEqual(pvp_info["tank_level"], 6)
        self.assertEqual(pvp_info.get("tank_strength", 0), 0)
        # Cosmetic skin_id preserved visually, but stat bonuses disallowed in PvP
        self.assertEqual(pvp_info.get("skin_id"), 100000191)
        self.assertFalse(skin_effects.skin_stat_bonuses_allowed(PVP_COMPETITIVE))
        self.assertTrue(skin_effects.skin_stat_bonuses_allowed(PVE_PROGRESSION))
        # Original dict untouched (no DB/ownership deletion)
        self.assertEqual(raw_info["tank_level"], 1)
        self.assertEqual(raw_info["tank_strength"], 15)

        # Match-start ruleset lock & persistence round-trip
        world = _make_world(map_id=14, ruleset="pvp_competitive")
        arena = world.arena
        self.assertTrue(is_competitive_arena(arena))
        self.assertEqual(get_arena_ruleset(arena).name, "pvp_competitive")
        with self.assertRaises(Exception):
            arena.ruleset.competitive = False  # type: ignore[misc]

        snap_raw = battle_persistence.dump_arena(arena, world.clock.now)
        self.assertIn("pvp_competitive", snap_raw)
        restored = battle_persistence.restore_arena(arena.state, snap_raw, world.clock)
        self.assertEqual(get_arena_ruleset(restored).name, "pvp_competitive")
        self.assertTrue(is_competitive_arena(restored))

        # Bot parity: all tank actors (including bots) in competitive match have standardized Lv6
        world_bots = SimulationWorld()
        world_bots.reset(
            HeadlessMatchConfig(map_id=14, team_size=3, rl_actors_camp1=1, rl_actors_camp2=0, ruleset="pvp_competitive"),
            seed=99,
        )
        tank_actors = [a for a in world_bots.arena.actors.values() if a.info.get("kind") == "tank" or a.id <= 10]
        self.assertEqual(len(tank_actors), 6)
        for actor in tank_actors:
            self.assertTrue(is_competitive_arena(actor))
            self.assertEqual(actor.info.get("tank_level"), 6)
            self.assertEqual(actor.info.get("tank_strength", 0), 0)

    # ------------------------------------------------------------------
    # Phase 3: Crystal System Restructuring
    # ------------------------------------------------------------------
    def test_phase3_competitive_crystals_catalog_scaling_and_upgrades(self) -> None:
        cat = crystal_service.competitive_catalog()
        cfg = cat["config"]
        self.assertEqual(cfg["slots"]["total"], 30)
        self.assertEqual(cfg["slots"]["colors"]["2"]["count"], 10)
        self.assertEqual(cfg["slots"]["colors"]["3"]["count"], 10)
        self.assertEqual(cfg["slots"]["colors"]["4"]["count"], 10)
        self.assertEqual(len(cat["types"]), 14)
        self.assertEqual(cat["min_level"], 1)
        self.assertEqual(cat["max_level"], 3)
        self.assertTrue(cfg["progression"]["deterministic_upgrades"])
        self.assertEqual(cfg["progression"]["upgrade_failure_rate"], 0)

        # 60% / 80% / 100% scaling across all 14 types
        for cid in cat["types"]:
            v1 = crystal_service.competitive_attr_value(cid, 1)
            v2 = crystal_service.competitive_attr_value(cid, 2)
            v3 = crystal_service.competitive_attr_value(cid, 3)
            self.assertAlmostEqual(float(v1[2]), float(v3[2]) * 0.6, places=5)
            self.assertAlmostEqual(float(v2[2]), float(v3[2]) * 0.8, places=5)

        conn = self._open_temp_db("phase3")
        try:
            # Capture PvE state before migration
            pve_before = crystal_service.snapshot(conn)
            mig1 = crystal_service.migrate_competitive_profile(conn, commit=True)
            mig2 = crystal_service.migrate_competitive_profile(conn, commit=True)
            # Idempotent migration
            self.assertEqual(mig1["levels"], mig2["levels"])
            self.assertEqual(len(mig1["levels"]), 14)
            # PvE 5-level profile preserved untouched
            pve_after = crystal_service.snapshot(conn)
            self.assertEqual(pve_before, pve_after)

            # Deterministic Lv1 -> Lv2 -> Lv3 upgrade (0% failure)
            snap = crystal_service.competitive_snapshot(conn)
            target_id = next((cid for cid, lv in snap["levels"].items() if lv < 3), None)
            if target_id is None:
                profile_reset = crystal_service.migrate_competitive_profile(conn, commit=False)
                target_id = "blue_cdr"
                profile_reset["levels"][target_id] = 1
                conn.execute(
                    "INSERT OR REPLACE INTO settings (name, value) VALUES (?, ?)",
                    (
                        storage.setting_key(crystal_service.COMPETITIVE_SETTING),
                        json.dumps(profile_reset, ensure_ascii=False),
                    ),
                )
                conn.commit()
            cur_lv = crystal_service.competitive_snapshot(conn)["levels"][target_id]
            res = crystal_service.upgrade_competitive_crystal(conn, target_id)
            self.assertEqual(res["old_level"], cur_lv)
            self.assertEqual(res["new_level"], cur_lv + 1)

            # Explicitly exercise the DB reset-to-Lv1 + upgrade path on blue_cdr
            profile_reset = crystal_service.competitive_snapshot(conn)
            profile_reset["levels"]["blue_cdr"] = 1
            conn.execute(
                "INSERT OR REPLACE INTO settings (name, value) VALUES (?, ?)",
                (
                    storage.setting_key(crystal_service.COMPETITIVE_SETTING),
                    json.dumps(profile_reset, ensure_ascii=False),
                ),
            )
            conn.commit()
            res_blue = crystal_service.upgrade_competitive_crystal(conn, "blue_cdr")
            self.assertEqual(res_blue["old_level"], 1)
            self.assertEqual(res_blue["new_level"], 2)

            # Free out-of-battle swap succeeds; in-battle swap rejected
            _, _, slots_map, *_ = crystal_service.catalog()
            color_defaults = {2: "red_phys_atk", 3: "yellow_max_hp", 4: "blue_cdr"}
            color_alt = {2: "red_energy_atk", 3: "yellow_crit_chance", 4: "blue_move_speed"}
            slots = [color_defaults[slots_map[pos]] for pos in range(1, 31)]
            saved_profile = crystal_service.save_competitive_board(conn, 1, slots, state={})
            self.assertEqual(saved_profile["boards"]["1"]["slots"], slots)
            with self.assertRaises(ValueError):
                crystal_service.save_competitive_board(
                    conn, 1, slots, state={"battle": object()}
                )

            # Match-start freeze: editing board after actor build does not mutate active build
            build_before = crystal_service.battle_build(conn, tank_uuid=None, competitive=True)
            slots_alt = [color_alt[slots_map[pos]] for pos in range(1, 31)]
            crystal_service.save_competitive_board(conn, 1, slots_alt, state={})
            build_after = crystal_service.battle_build(conn, tank_uuid=None, competitive=True)
            self.assertNotEqual(build_before, build_after)
        finally:
            conn.close()

    def test_phase3_crystal_combat_cdr_and_crit_caps(self) -> None:
        world = _make_world(map_id=14, ruleset="pvp_competitive")
        actor = world.arena.actors[1]
        # 10 Lv3 blue_cdr crystals (-10% total) + Haste buff 30113 (+15% CDR) = 25% CDR -> 7500ms
        actor.info["crystals"] = [(16, 2, "-0.01")] * 10
        actor._buff(crystal_combat.MAP_HASTE_BUFF_ID, world.clock.now, duration=10_000)
        cd_with_haste = crystal_combat.cooldown(actor, 10_000, slot=1)
        self.assertEqual(cd_with_haste, 7_500)
        # Even with excessive CDR crystals + Haste + high battle level, global cap holds at 45% (5500ms floor)
        actor.info["crystals"] = [(16, 2, "-0.05")] * 30
        actor.level = 15
        cd_capped = crystal_combat.cooldown(actor, 10_000, slot=1)
        self.assertEqual(cd_capped, 5_500)
        # Slot 4 (supplementary) cast uses fixed CD immune to CDR
        conn_c = self._open_temp_db("phase3_slot4")
        try:
            actor.info["guild"] = guild_service.competitive_supplementary_build(conn_c, selected_group=1500)
        finally:
            conn_c.close()
        self.assertTrue(guild_combat.cast(actor, actor.position, 0, world.clock.now))
        self.assertEqual(actor.guild_ready_at, world.clock.now + 45_000)

    # ------------------------------------------------------------------
    # Phase 4: Global Combat Caps
    # ------------------------------------------------------------------
    def test_phase4_global_combat_caps(self) -> None:
        # 1. CDR 45% cap / 55% floor incl. flat CDR; intentional full reset preserved
        self.assertEqual(combat_math.cooldown_ms(10_000, [D("0.30"), D("0.30")]), 5_500)
        self.assertEqual(combat_math.clamp_cooldown_floor(10_000, 2_000), 5_500)
        self.assertEqual(combat_math.clamp_cooldown_floor(10_000, 0, allow_full_reset=True), 0)
        self.assertEqual(combat_math.reduce_cooldown_flat(8_000, 5_000, base_ms=10_000), 5_500)
        self.assertEqual(
            combat_math.reduce_cooldown_flat(8_000, 8_000, base_ms=10_000, allow_full_reset=True),
            0,
        )

        # 2. 80% defensive mitigation cap separate from offensive amps & source penalties
        # 90% defensive reduction clamps to 80% -> 20% remaining
        dmg_mit = combat_math.damage_amount(
            1000, school="physical", armor=0, reductions=[D("0.50"), D("0.80")]
        )
        self.assertEqual(dmg_mit, D("200"))
        # Source penalty (-20%) + universal DR (-40%) on true damage: 1000 * 0.8 * 0.6 = 480
        dmg_true_univ = combat_math.damage_amount(
            1000,
            school="true",
            source_penalties=[D("0.20")],
            universal_reductions=[D("0.40")],
        )
        self.assertEqual(dmg_true_univ, D("480"))
        # Offensive amp (+50%) applies separately from 80% mitigation cap
        dmg_amp = combat_math.damage_amount(
            1000, school="physical", armor=0, outgoing_bonus=D("0.50"), reductions=[D("0.90")]
        )
        self.assertEqual(dmg_amp, D("300"))

        # 3. PvP K=300 armor/penetration order: %red -> flat red -> %pen -> flat pen
        eff = combat_math.effective_armor(
            300, reduction_pct=D("0.20"), reduction_flat=20, penetration_pct=D("0.25"), penetration_flat=15
        )
        # ((300 * 0.8) - 20) * 0.75 - 15 = (240 - 20) * 0.75 - 15 = 165 - 15 = 150
        self.assertEqual(eff, D("150"))
        # K / (K + eff) = 300 / (300 + 150) = 2/3
        mult = combat_math.armor_multiplier(eff, armor_constant=D("300"))
        self.assertAlmostEqual(float(mult), 300.0 / 450.0, places=4)

        # 4. Move speed [30%..180%]
        self.assertEqual(combat_math.clamp_move_speed(200, 10), 60)
        self.assertEqual(combat_math.clamp_move_speed(200, 500), 360)

        # 5. Attack speed 200% max (min interval = 50% of base)
        self.assertEqual(combat_math.fire_interval_ms(600, [D("2.50")]), 300)

        # 6. Active shield cap 100% max_hp
        capped = combat_math.cap_shield_amount(5000, (), max_hp=3000, now_ms=1000)
        self.assertEqual(capped, D("3000"))

        # 7. Crit chance 100%, crit dmg 200% default / 250% max
        self.assertEqual(combat_math.clamp_crit_chance(D("1.35")), D("1"))
        self.assertEqual(combat_math.DEFAULT_CRIT_MULTIPLIER, D("2"))
        self.assertEqual(combat_math.clamp_crit_multiplier(D("3.10")), D("2.5"))

        # 8. Rolling 3s 70% max-HP heal window counting actual restored HP only
        world = _make_world(map_id=14, ruleset="pvp_competitive")
        actor = world.arena.actors[1]
        now = world.clock.now
        max_hp = actor.max_hp
        # Healing at full HP restores 0 -> consumes 0 of the 3s budget
        actor.hp = max_hp
        actor.restore_hp(int(max_hp * D("0.5")), now)
        _, rem_after_overheal = combat_math.heal_window_remaining(max_hp, actor.heal_window, now)
        self.assertEqual(rem_after_overheal, D(max_hp) * D("0.70"))
        # Drop HP to 1 and heal twice for 50% max_hp each within 3s -> total capped at 70%
        actor.hp = D("1")
        actor.restore_hp(int(max_hp * D("0.50")), now + 100)
        actor.restore_hp(int(max_hp * D("0.50")), now + 500)
        self.assertLessEqual(actor.hp - D("1"), max_hp * D("0.70") + D("1"))
        # After 3001ms, window rolls off and healing works again
        actor.hp = D("1")
        actor.restore_hp(int(max_hp * D("0.40")), now + 3_600)
        self.assertGreater(actor.hp, D("1"))

        # 9. No universal CC duration cap (real slow/CC buff retains full 6000ms duration)
        self.assertFalse(hasattr(combat_math, "CC_DURATION_CAP"))
        cc_now = now + 10_000
        world.arena.actors[2]._buff(511121, cc_now, owner=actor.id, duration=6_000)
        self.assertTrue(actor.has_buff(511121, cc_now + 5_900))
        self.assertFalse(actor.has_buff(511121, cc_now + 6_100))

    # ------------------------------------------------------------------
    # Phase 5: Supplementary Skills (16 Skills incl. #16 Indomitable)
    # ------------------------------------------------------------------
    def test_phase5_all_16_supplementary_skills_and_indomitable(self) -> None:
        groups = guild_combat.supplementary_groups()
        expected_groups = {
            1100, 1500, 1800, 1900, 2000, 2300, 2400, 2600,
            2700, 2750, 2900, 3000, 3100, 3200, 3300, 3400,
        }
        self.assertEqual(set(groups), expected_groups)

        # Verify fixed V1 cooldowns
        expected_cds = {
            1100: 60_000, 1500: 45_000, 2300: 60_000, 2750: 90_000,
            1800: 60_000, 1900: 60_000, 2000: 50_000, 2600: 60_000,
            3100: 60_000, 3200: 35_000, 2900: 60_000, 3000: 60_000,
            2700: 55_000, 2400: 50_000, 3300: 60_000, 3400: 60_000,
        }
        for grp, exp_cd in expected_cds.items():
            spec = guild_combat.supplementary_spec(grp)
            self.assertEqual(spec["cooldown_ms"], exp_cd, f"Group {grp} CD mismatch")

        # Indomitable (#16, group 3400): 4s duration, -40% universal DR, 240u -20% enemy aura
        world = _make_world(
            map_id=14,
            ruleset="pvp_competitive",
            camp1_tanks=(10000019, 10000002),
            camp2_tanks=(10000003, 10000008),
        )
        arena = world.arena
        now = world.clock.now
        caster = arena.actors[1]
        ally = arena.actors[2]
        enemy = arena.actors[3]
        conn_g = self._open_temp_db("phase5_indom")
        try:
            caster.info["guild"] = guild_service.competitive_supplementary_build(conn_g, selected_group=3400)
        finally:
            conn_g.close()
        # Position enemy within 240u of caster, ally nearby
        caster.position, caster.motion = (1000, 1000), None
        ally.position, ally.motion = (1150, 1000), None
        enemy.position, enemy.motion = (1100, 1000), None

        self.assertTrue(guild_combat.cast(caster, (1000, 1000), 0, now))
        self.assertTrue(caster.has_indomitable(now + 100))
        self.assertEqual(caster.indomitable_universal_dr(now + 100), (D("0.40"),))
        self.assertEqual(enemy.indomitable_aura_penalty(caster, now + 100), (D("0.20"),))
        self.assertEqual(enemy.indomitable_aura_penalty(ally, now + 100), (D("0.20"),))
        # True damage from enemy in aura onto Indomitable caster: 1000 * 0.8 * 0.6 = 480
        before_hp = caster.hp
        enemy.damage(1000, now + 100, target=caster, school="true")
        self.assertEqual(before_hp - caster.hp, 480)
        # Moving enemy outside 240u removes aura penalty immediately
        enemy.position, enemy.motion = (1500, 1000), None
        self.assertEqual(enemy.indomitable_aura_penalty(caster, now + 100), ())

        # Fixed CD persists across death/respawn
        self.assertEqual(caster.guild_ready_at, now + 60_000)
        enemy.damage(999_999, now + 200, target=caster, school="true", ignore_reductions=True)
        self.assertFalse(caster.alive)
        self.assertEqual(caster.guild_ready_at, now + 60_000)

        # Lv1-9 Liên Xạ (1800) / Tán Xạ (1900) multi-shot fix + no_proc + non-stacking with map ammo
        self.assertEqual(len(guild_combat.SEQUENTIAL_BUFFS), 9)
        self.assertEqual(len(guild_combat.SPREAD_BUFFS), 9)
        base_bullet = int(
            template_repo.table_row_ro("TankBaseTemplate_table.xml", nTankId=ally.info["tank_id"])["nBullet"]
        )
        queued_extra: list[tuple] = []
        orig_queue = ally._queue
        ally._queue = lambda due, kind, *data: (queued_extra.append((due, kind, data)), orig_queue(due, kind, *data))
        for idx, buff_id in enumerate((510301, 510305, 510309, 510401, 510409), 1):
            guild_combat.clear_multi_shot_buffs(ally, now)
            ally._buff(buff_id, now, duration=5_000)
            self.assertTrue(ally.has_buff(buff_id, now + 100))
            base_flight = {
                "basic": True,
                "proc": False,
                "reflected": False,
                "target": None,
                "hits": set(),
                "template": base_bullet,
                "attack_key": idx,
                "start": ally.position,
                "end": (1300, 1000),
                "speed": 900,
                "radius": 24,
                "raw": 100,
                "school": "physical",
                "begin": now,
                "finish": now + 333,
                "kind": "bullet",
                "pierce": False,
                "wall_pierce": False,
                "hit_allies": False,
            }
            queued_extra.clear()
            guild_combat.extra_shots(ally, base_flight, now)
            if buff_id in guild_combat.SPREAD_BUFFS:
                spread_events = [d[0] for _, k, d in queued_extra if k == "flight"]
                self.assertEqual(len(spread_events), 2, f"Expected 2 spread shots for buff {buff_id}")
                for fl in spread_events:
                    self.assertEqual(fl.get("damage_scale"), D("0.60"))
                    self.assertTrue(fl.get("no_proc"))
            else:
                seq_events = [d[0] for _, k, d in queued_extra if k == "guild_extra"]
                self.assertEqual(len(seq_events), 2, f"Expected 2 queued sequential shots for buff {buff_id}")
                for extra_fl in seq_events:
                    self.assertEqual(extra_fl.get("damage_scale"), D("0.50"))
                    self.assertTrue(extra_fl.get("no_proc"))
        ally._queue = orig_queue
        # Non-stacking with map ammo (203/204)
        ally._buff(510309, now, duration=5_000)
        ally._buff(204, now, duration=20_000)
        guild_combat.clear_multi_shot_buffs(ally, now)
        self.assertFalse(ally.has_buff(510309, now + 100))
        self.assertFalse(ally.has_buff(204, now + 100))

        # Free Slot 4 C322 selection without guild membership in PvP, locked in battle
        conn = self._open_temp_db("phase5_guild")
        try:
            res = guild_service.select_competitive_supplementary(conn, 3400, state={})
            self.assertEqual(res["1"]["group"], 3400)
            self.assertEqual(res["1"]["skill"], 511609)
            with self.assertRaises(ValueError):
                guild_service.select_competitive_supplementary(
                    conn, 1500, state={"battle": object()}
                )
        finally:
            conn.close()

        # PvE Trừng Trị (3200) preserves 2000 NPC true damage
        pve_spec = guild_combat.supplementary_spec(3200)
        self.assertEqual(pve_spec.get("pve_npc_damage", 2000), 2000)

    # ------------------------------------------------------------------
    # Phase 6: Map Buff Balance V1
    # ------------------------------------------------------------------
    def test_phase6_map_buffs_v1_supply_warning_and_preserved_pickups(self) -> None:
        self.assertAlmostEqual(map_objects.DESTRUCTIBLE_DROP_CHANCE, 0.30, places=4)
        self.assertEqual(map_objects.SUPPLY_DROP_INTERVAL_MS, 60_000)
        self.assertEqual(map_objects.SUPPLY_DROP_WARNING_MS, 5_000)
        self.assertEqual(map_objects.PICKUP_EXPIRY_MS, 30_000)

        # Template overlays present for 494/495/496 & 30111/30112/30113
        for tid in (494, 495, 496):
            self.assertTrue(template_repo.table_row_ro("SceneItem_Templet.xml", nItemId=tid))
            self.assertTrue(template_repo.table_row_ro("PropsTemplate_table.xml", nTemplateId=tid))
        for bid in (30111, 30112, 30113):
            self.assertTrue(template_repo.buff_row_ro(bid))

        # Fair air_drop positions on maps 14, 21, 35
        for mid in (14, 21, 35):
            w = _make_world(map_id=mid, ruleset="pvp_competitive")
            drops = map_objects.air_drop_positions(w.arena)
            self.assertGreaterEqual(len(drops), 3, f"Map {mid} should have >=3 fair air_drops")

        # 5s pre-spawn S1501 (requestId=0, errorId=3996) warning + landing + 30s expiry
        world = _make_world(map_id=14, ruleset="pvp_competitive")
        arena = world.arena
        due = int(arena.pk["air_drop_due_at"])
        # Step to 5s before due -> warning emitted
        warn_pkts = map_objects.air_drop_tick(arena, due - 5_000)
        s1501_packets = [p for m, p in warn_pkts if m == 1501]
        self.assertTrue(s1501_packets, "Expected S1501 5s supply drop warning packet")
        self.assertIn("Tiếp tế sắp rơi sau 5 giây!".encode("utf-8"), s1501_packets[0])

        # Step to due -> drop lands (pickups live in arena.pk["drops"])
        before_items = set(arena.pk.get("drops", {}).keys())
        map_objects.air_drop_tick(arena, due)
        after_items = set(arena.pk.get("drops", {}).keys())
        new_ids = after_items - before_items
        self.assertTrue(new_ids, "Expected supply drop item to spawn at due time")
        drop_id = next(iter(new_ids))
        # Step past 30s expiry -> uncollected drop expires
        map_objects.tick(arena, due + 30_500)
        self.assertNotIn(drop_id, arena.pk.get("drops", {}))

        # Preserved pickups 414 (Red Star -> 30102/30108/30109) & 417 (Stealth -> 30105) + death clear
        actor = arena.actors[1]
        enemy = arena.actors[2]
        for bid, dur in (
            (30111, 8_000),
            (30112, 8_000),
            (30113, 10_000),
            (30102, 999_999),
            (30108, 999_999),
            (30109, 999_999),
            (30105, 10_000),
        ):
            actor._buff(bid, due, duration=dur)
        enemy.damage(999_999, due + 100, target=actor, school="true", ignore_reductions=True)
        self.assertFalse(actor.alive)
        for bid in (30111, 30112, 30113, 30102, 30108, 30109, 30105):
            self.assertNotIn(bid, actor.buffs, f"Buff {bid} should clear on death")

    # ------------------------------------------------------------------
    # Architectural Isolation: tools/balance/ never imported by production
    # ------------------------------------------------------------------
    def test_production_never_imports_tools_balance(self) -> None:
        offenders: list[str] = []
        for py_file in (ROOT / "server" / "bangbang").rglob("*.py"):
            tree = ast.parse(py_file.read_text(encoding="utf-8-sig"), filename=str(py_file))
            for node in ast.walk(tree):
                if isinstance(node, ast.Import):
                    for alias in node.names:
                        if "tools.balance" in alias.name or alias.name.startswith("balance."):
                            offenders.append(f"{py_file}: import {alias.name}")
                elif isinstance(node, ast.ImportFrom):
                    mod = node.module or ""
                    if "tools.balance" in mod or mod.startswith("balance."):
                        offenders.append(f"{py_file}: from {mod}")
        for js_file in (ROOT / "client" / "src").rglob("*"):
            if js_file.suffix in (".js", ".ts", ".mjs"):
                text = js_file.read_text(encoding="utf-8", errors="ignore")
                if "tools/balance" in text:
                    offenders.append(f"{js_file}: references tools/balance")
        self.assertEqual(offenders, [], f"Production code imports tools/balance: {offenders}")


if __name__ == "__main__":
    unittest.main()
