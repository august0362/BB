"""Automated verification suite for M8: AI-Ready Headless Simulation & Multi-Agent RL Engine.

Runs strictly against an isolated temporary copy of data/bangbang.sqlite3.
"""
from __future__ import annotations

import copy
import math
from pathlib import Path
import random
import shutil
import socket
import sqlite3
import struct
import sys
import tempfile
import time
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
SERVER_DIR = ROOT / "server"
if str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))

from bangbang.ai.rl_adapter import (
    AgentAction,
    BangBangMultiAgentEnv,
    OBS_DIM,
    RL_SKILL_TO_WIRE_SLOT,
    RandomPolicy,
    RewardConfig,
    ScriptedBaselinePolicy,
    action_to_commands,
    build_observation,
    build_observations_batch,
)
from bangbang.engine.headless import (
    HeadlessMatchConfig,
    INTRO_LOCK_MAPS,
    SimulationWorld,
    VirtualClock,
)


def _prepare_temp_db(tag: str = "m8_headless_rl") -> Path:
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


class TestM8HeadlessRL(unittest.TestCase):
    db_path: Path
    warmup_info: dict

    @classmethod
    def setUpClass(cls) -> None:
        cls.db_path = _prepare_temp_db()
        cls.warmup_info = SimulationWorld.warmup(map_ids=(19, 12, 18), db_path=cls.db_path)

    def test_01_virtual_clock_and_wire_codecs(self) -> None:
        clk = VirtualClock(10_000)
        self.assertEqual(clk(), 10_000)
        self.assertEqual(clk.advance(20), 10_020)
        self.assertEqual(clk.now, 10_020)
        self.assertEqual(clk.set(15_000), 15_000)
        with self.assertRaises(ValueError):
            clk.advance(-1)

        world = SimulationWorld()
        world.reset(HeadlessMatchConfig(map_id=19, team_size=1, rl_actors_camp1=1, rl_actors_camp2=1), seed=7)
        arena = world.arena
        scene_id = arena.scene_id
        px, py = arena.actors[1].position_at(world.clock.now)

        # Verify 501 Move (<HHBI), 510 Attack (<Ihhhh), and 503 Skill (<IIBhh) slot mapping.
        for rl_skill, expected_slot in ((1, 1), (2, 2), (3, 10), (4, 4)):
            self.assertEqual(RL_SKILL_TO_WIRE_SLOT[rl_skill], expected_slot)
            act = AgentAction(
                move_dir=3,
                attack=True,
                skill=rl_skill,
                aim_dx=1.0,
                aim_dy=0.0,
                target_id=2,
            )
            cmds = action_to_commands(arena, 1, act)
            self.assertEqual([m for m, _ in cmds], [501, 510, 503])

            x, y, direction, sid = struct.unpack("<HHBI", cmds[0][1])
            self.assertEqual((x, y, direction, sid), (px, py, 3, scene_id))

            sid_a, sx, sy, ax, ay = struct.unpack("<Ihhhh", cmds[1][1])
            self.assertEqual((sid_a, sx, sy), (scene_id, px, py))
            self.assertGreater(ax, sx)
            self.assertEqual(ay, sy)

            sid_s, tid, slot, sax, say = struct.unpack("<IIBhh", cmds[2][1])
            self.assertEqual((sid_s, tid, slot, sax, say), (scene_id, 2, expected_slot, ax, ay))

        # Stop command (direction=8)
        stop_cmds = action_to_commands(arena, 1, AgentAction(move_dir=8, attack=False, skill=0))
        self.assertEqual(len(stop_cmds), 1)
        self.assertEqual(stop_cmds[0][0], 501)
        self.assertEqual(struct.unpack("<HHBI", stop_cmds[0][1])[2], 8)

    def test_02_strict_zero_io_after_warmup(self) -> None:
        from bangbang.persistence import storage
        storage.close_cached_connections()

        def _forbid_sqlite(*args, **kwargs):
            raise RuntimeError(f"Forbidden sqlite3.connect during headless simulation: {args}")

        def _forbid_socket(*args, **kwargs):
            raise RuntimeError(f"Forbidden socket.socket during headless simulation: {args}")

        with mock.patch.object(sqlite3, "connect", side_effect=_forbid_sqlite), \
             mock.patch.object(socket, "socket", side_effect=_forbid_socket):
            # 1) Pure 5v5 RL on map 19 with RL loadouts enabled.
            env = BangBangMultiAgentEnv(
                HeadlessMatchConfig(
                    map_id=19,
                    team_size=5,
                    rl_actors_camp1=5,
                    rl_actors_camp2=5,
                    rl_guild=True,
                    rl_crystals=True,
                    rl_military=True,
                )
            )
            obs, _ = env.reset(seed=101)
            p1 = ScriptedBaselinePolicy()
            p2 = RandomPolicy(seed=202)
            for _ in range(100):
                actions = {
                    aid: (p1.act(obs[aid], actor_id=aid) if env.world.actor_camps[aid] == 1 else p2.act(obs[aid], actor_id=aid))
                    for aid in env.agents
                }
                obs, rewards, _, _, _ = env.step(actions)
                self.assertEqual(len(rewards), 10)

            # Snapshot + restore must also perform zero I/O.
            snap = env.snapshot()
            env.restore_snapshot(snap)
            env.step({aid: AgentAction(move_dir=8) for aid in env.agents})

            # 2) Intro-locked map 12 (base mode) + hybrid legacy bots with full bot loadouts.
            env_base = BangBangMultiAgentEnv(
                HeadlessMatchConfig(
                    map_id=12,
                    team_size=3,
                    rl_actors_camp1=3,
                    rl_actors_camp2=0,
                    bot_ai="legacy",
                    bot_guild=True,
                    bot_crystals=True,
                    bot_military=True,
                )
            )
            obs_b, _ = env_base.reset(seed=303)
            self.assertTrue(env_base.arena.input_open(env_base.world.clock.now))
            for _ in range(40):
                obs_b, _, _, _, _ = env_base.step({aid: p1.act(obs_b[aid], actor_id=aid) for aid in env_base.agents})

            # 3) Hybrid elite_v1 bots on map 19.
            env_elite = BangBangMultiAgentEnv(
                HeadlessMatchConfig(
                    map_id=19,
                    team_size=3,
                    rl_actors_camp1=3,
                    rl_actors_camp2=0,
                    bot_ai="elite_v1",
                )
            )
            obs_e, _ = env_elite.reset(seed=404)
            for _ in range(40):
                obs_e, _, _, _, _ = env_elite.step({aid: p1.act(obs_e[aid], actor_id=aid) for aid in env_elite.agents})

    def test_03_intro_lock_cleared_on_reset(self) -> None:
        self.assertIn(12, INTRO_LOCK_MAPS)
        world = SimulationWorld()
        cfg = HeadlessMatchConfig(map_id=12, team_size=2, rl_actors_camp1=2, rl_actors_camp2=2, step_ms=20)
        res = world.reset(cfg, seed=11)
        intro_until = world.arena.pk.get("intro_until", 0)
        self.assertGreater(intro_until, cfg.start_time_ms)
        self.assertGreaterEqual(world.clock.now, intro_until + cfg.step_ms)
        self.assertEqual(res.time_ms, world.clock.now)
        self.assertTrue(world.arena.input_open(world.clock.now))
        self.assertEqual(world.arena.pk.get("intro_buffs", []), [])

        # Confirm movement command takes effect immediately on step 1.
        before_pos = world.arena.actors[1].position_at(world.clock.now)
        cmds = {1: action_to_commands(world.arena, 1, AgentAction(move_dir=3))}
        world.step(cmds)
        world.step()
        world.step()
        after_pos = world.arena.actors[1].position_at(world.clock.now)
        self.assertNotEqual(before_pos, after_pos)

    def test_04_seed_determinism(self) -> None:
        def run_trace(seed: int) -> dict:
            cfg = HeadlessMatchConfig(
                map_id=19,
                team_size=5,
                rl_actors_camp1=5,
                rl_actors_camp2=5,
                step_ms=20,
            )
            env = BangBangMultiAgentEnv(cfg)
            obs, _ = env.reset(seed=seed)
            p1 = ScriptedBaselinePolicy()
            p2 = RandomPolicy(seed=seed + 555)
            reward_trace = []
            obs_trace = []
            for _ in range(250):
                actions = {
                    aid: (p1.act(obs[aid], actor_id=aid) if env.world.actor_camps[aid] == 1 else p2.act(obs[aid], actor_id=aid))
                    for aid in env.agents
                }
                obs, rewards, _, _, info = env.step(actions)
                reward_trace.append(tuple(rewards[aid] for aid in env.agents))
                obs_trace.append(tuple(obs[1]))
            actor_state = {
                aid: (
                    env.arena.actors[aid].position_at(env.world.clock.now),
                    str(env.arena.actors[aid].hp),
                    dict(env.arena.actors[aid].cooldowns),
                )
                for aid in env.agents
            }
            return {
                "reward_trace": reward_trace,
                "obs_trace": obs_trace,
                "stats": copy.deepcopy(env.arena.pk["stats"]),
                "scores": dict(env.arena.pk["scores"]),
                "actor_state": actor_state,
                "rng_state": env.arena.rng.getstate(),
            }

        run_a = run_trace(1234)
        run_b = run_trace(1234)
        run_c = run_trace(9876)

        self.assertEqual(run_a["reward_trace"], run_b["reward_trace"])
        self.assertEqual(run_a["obs_trace"], run_b["obs_trace"])
        self.assertEqual(run_a["stats"], run_b["stats"])
        self.assertEqual(run_a["scores"], run_b["scores"])
        self.assertEqual(run_a["actor_state"], run_b["actor_state"])
        self.assertEqual(run_a["rng_state"], run_b["rng_state"])

        # Different seed must diverge.
        self.assertNotEqual(run_a["actor_state"], run_c["actor_state"])

    def test_05_four_parallel_envs_zero_crosstalk(self) -> None:
        seeds = (10, 20, 30, 40)
        configs = [
            HeadlessMatchConfig(map_id=19, team_size=3, rl_actors_camp1=3, rl_actors_camp2=3),
            HeadlessMatchConfig(map_id=19, team_size=2, rl_actors_camp1=2, rl_actors_camp2=0, bot_ai="legacy"),
            HeadlessMatchConfig(map_id=12, team_size=2, rl_actors_camp1=2, rl_actors_camp2=2),
            HeadlessMatchConfig(map_id=18, team_size=3, rl_actors_camp1=3, rl_actors_camp2=3),
        ]

        # Run 4 envs simultaneously (interleaved step-by-step).
        envs = [BangBangMultiAgentEnv(cfg) for cfg in configs]
        policies = [RandomPolicy(seed=s + 99) for s in seeds]
        obs_list = [env.reset(seed=s)[0] for env, s in zip(envs, seeds)]

        # Verify distinct object identities across all 4 envs.
        self.assertEqual(len({id(e.arena) for e in envs}), 4)
        self.assertEqual(len({id(e.world.clock) for e in envs}), 4)
        self.assertEqual(len({id(e.arena.rng) for e in envs}), 4)

        interleaved_rewards = [[] for _ in range(4)]
        for _ in range(120):
            for idx, env in enumerate(envs):
                actions = {aid: policies[idx].act(obs_list[idx][aid], actor_id=aid) for aid in env.agents}
                obs_list[idx], rewards, _, _, _ = env.step(actions)
                interleaved_rewards[idx].append(tuple(rewards[aid] for aid in env.agents))

        # Run each env independently and assert 100% identical outputs (zero cross-talk).
        for idx, (cfg, seed) in enumerate(zip(configs, seeds)):
            solo_env = BangBangMultiAgentEnv(cfg)
            solo_policy = RandomPolicy(seed=seed + 99)
            solo_obs, _ = solo_env.reset(seed=seed)
            solo_rewards = []
            for _ in range(120):
                actions = {aid: solo_policy.act(solo_obs[aid], actor_id=aid) for aid in solo_env.agents}
                solo_obs, rewards, _, _, _ = solo_env.step(actions)
                solo_rewards.append(tuple(rewards[aid] for aid in solo_env.agents))

            self.assertEqual(interleaved_rewards[idx], solo_rewards)
            self.assertEqual(obs_list[idx], solo_obs)
            self.assertEqual(envs[idx].arena.pk["stats"], solo_env.arena.pk["stats"])
            self.assertEqual(envs[idx].arena.rng.getstate(), solo_env.arena.rng.getstate())

    def test_06_observation_finiteness_readonly_and_zero_rng_drift(self) -> None:
        env = BangBangMultiAgentEnv(
            HeadlessMatchConfig(map_id=19, team_size=5, rl_actors_camp1=5, rl_actors_camp2=5)
        )
        obs, _ = env.reset(seed=77)
        arena = env.arena

        for aid in env.agents:
            self.assertEqual(len(obs[aid]), OBS_DIM)
            self.assertTrue(all(isinstance(v, float) and math.isfinite(v) for v in obs[aid]))

        # Capture full actor & arena state before calling build_observation repeatedly.
        rng_before = arena.rng.getstate()
        global_rng_before = random.getstate()
        buff_rev_before = arena._buff_rev
        pending_len_before = len(arena.pending)
        actor_keys_before = {aid: set(vars(arena.actors[aid]).keys()) for aid in env.agents}
        actor_pos_before = {aid: arena.actors[aid].position for aid in env.agents}
        actor_hp_before = {aid: arena.actors[aid].hp for aid in env.agents}

        batch = build_observations_batch(arena, env.agents)
        for aid in env.agents:
            single = build_observation(arena, aid)
            self.assertEqual(single, batch[aid])
            self.assertEqual(len(single), OBS_DIM)
            self.assertTrue(all(math.isfinite(v) for v in single))

        # Strictly zero RNG drift and zero state/cache mutation.
        self.assertEqual(arena.rng.getstate(), rng_before)
        self.assertEqual(random.getstate(), global_rng_before)
        self.assertEqual(arena._buff_rev, buff_rev_before)
        self.assertEqual(len(arena.pending), pending_len_before)
        for aid in env.agents:
            self.assertEqual(set(vars(arena.actors[aid]).keys()), actor_keys_before[aid])
            self.assertEqual(arena.actors[aid].position, actor_pos_before[aid])
            self.assertEqual(arena.actors[aid].hp, actor_hp_before[aid])

        # Non-finite action aims must sanitize safely without raising or producing NaN obs.
        weird_action = AgentAction(move_dir=2, attack=True, skill=1, aim_dx=float("nan"), aim_dy=float("inf"))
        obs2, rewards2, _, _, _ = env.step({1: weird_action})
        self.assertTrue(all(math.isfinite(v) for v in obs2[1]))
        self.assertTrue(math.isfinite(rewards2[1]))

    def test_07_hybrid_rl_vs_legacy_and_elite_v1(self) -> None:
        for ai_name in ("legacy", "elite_v1"):
            with self.subTest(bot_ai=ai_name):
                cfg = HeadlessMatchConfig(
                    map_id=19,
                    team_size=5,
                    rl_actors_camp1=2,
                    rl_actors_camp2=0,
                    bot_ai=ai_name,
                    bot_guild=True,
                    bot_crystals=True,
                    bot_military=True,
                )
                env = BangBangMultiAgentEnv(cfg)
                obs, info = env.reset(seed=500)
                self.assertEqual(env.agents, [1, 2])
                self.assertEqual(len(env.world.bot_actor_ids), 8)
                self.assertTrue(env.arena.bot_attacks)

                policy = ScriptedBaselinePolicy()
                total_packets = 0
                for _ in range(150):
                    actions = {aid: policy.act(obs[aid], actor_id=aid) for aid in env.agents}
                    obs, rewards, _, _, info = env.step(actions)
                    total_packets += info["packet_count"]
                    for aid in env.agents:
                        self.assertTrue(all(math.isfinite(v) for v in obs[aid]))
                        self.assertTrue(math.isfinite(rewards[aid]))

                self.assertGreater(total_packets, 0)
                # Confirm built-in bot brains were actually created and driven.
                self.assertGreater(len(env.arena.bot_brains), 0)

    def test_08_snapshot_restore_parity(self) -> None:
        cfg = HeadlessMatchConfig(
            map_id=19,
            team_size=5,
            rl_actors_camp1=5,
            rl_actors_camp2=5,
            step_ms=20,
        )
        env = BangBangMultiAgentEnv(cfg)
        obs, _ = env.reset(seed=2026)

        warmup_p1 = ScriptedBaselinePolicy()
        warmup_p2 = RandomPolicy(seed=3030)
        for _ in range(80):
            actions = {
                aid: (warmup_p1.act(obs[aid], actor_id=aid) if env.world.actor_camps[aid] == 1 else warmup_p2.act(obs[aid], actor_id=aid))
                for aid in env.agents
            }
            obs, _, _, _, _ = env.step(actions)

        snap = env.snapshot()
        snap_obs = copy.deepcopy(obs)

        # Pre-generate a deterministic action sequence for the next 150 ticks.
        act_rng = random.Random(4040)
        future_actions = [
            {
                aid: AgentAction(
                    move_dir=act_rng.randint(0, 8),
                    attack=act_rng.random() < 0.6,
                    skill=act_rng.randint(1, 4) if act_rng.random() < 0.2 else 0,
                    aim_dx=act_rng.uniform(-1.0, 1.0),
                    aim_dy=act_rng.uniform(-1.0, 1.0),
                )
                for aid in env.agents
            }
            for _ in range(150)
        ]

        # Branch A: run directly from snapshot point.
        trace_a = []
        for step_actions in future_actions:
            obs_a, rew_a, term_a, trunc_a, info_a = env.step(step_actions)
            trace_a.append((obs_a, rew_a, term_a, trunc_a, info_a["time_ms"], info_a["scores"]))
        final_stats_a = copy.deepcopy(env.arena.pk["stats"])
        final_rng_a = env.arena.rng.getstate()

        # Restore snapshot and replay exact same 150 ticks (Branch B).
        env.restore_snapshot(snap)
        restored_obs = build_observations_batch(env.arena, env.agents)
        self.assertEqual(restored_obs, snap_obs)

        trace_b = []
        for step_actions in future_actions:
            obs_b, rew_b, term_b, trunc_b, info_b = env.step(step_actions)
            trace_b.append((obs_b, rew_b, term_b, trunc_b, info_b["time_ms"], info_b["scores"]))
        final_stats_b = copy.deepcopy(env.arena.pk["stats"])
        final_rng_b = env.arena.rng.getstate()

        self.assertEqual(trace_a, trace_b)
        self.assertEqual(final_stats_a, final_stats_b)
        self.assertEqual(final_rng_a, final_rng_b)

    def test_09_dense_and_terminal_reward_accounting(self) -> None:
        rc = RewardConfig(
            kill=2.0,
            death=-1.5,
            assist=0.5,
            hero_damage_scale=0.01,
            structure_damage_scale=0.02,
            damage_taken_scale=-0.005,
            win=10.0,
            loss=-10.0,
        )
        env = BangBangMultiAgentEnv(
            HeadlessMatchConfig(map_id=19, team_size=1, rl_actors_camp1=1, rl_actors_camp2=1),
            reward_config=rc,
        )
        env.reset(seed=77)

        # Mutate pk['stats'] directly to verify exact delta mapping for all 6 indices.
        stats = env.arena.pk["stats"]
        stats[1][1] += 2     # +2 kills -> +4.0
        stats[1][3] += 1     # +1 assist -> +0.5
        stats[1][6] += 100   # +100 hero dmg -> +1.0
        stats[1][7] += 50    # +50 structure dmg -> +1.0
        stats[1][13] += 40   # +40 dmg taken -> -0.2
        stats[2][0] += 2     # +2 deaths -> -3.0

        _, rewards, terminateds, truncateds, _ = env.step({})
        self.assertAlmostEqual(rewards[1], 4.0 + 0.5 + 1.0 + 1.0 - 0.2, places=6)
        self.assertAlmostEqual(rewards[2], -3.0, places=6)
        self.assertFalse(terminateds[1])
        self.assertFalse(truncateds[1])

        # Trigger terminal win for camp 1 and verify terminal bonus is awarded once.
        env.arena.pk["scores"][1] = 25
        from bangbang.gameplay.modes.pvp.pk_rules import finish
        finish(env.arena, env.world.clock.now)
        _, term_rewards, terminateds2, _, _ = env.step({})
        self.assertTrue(terminateds2[1])
        self.assertAlmostEqual(term_rewards[1], 10.0, places=6)
        self.assertAlmostEqual(term_rewards[2], -10.0, places=6)

        # Subsequent step after termination must not double-award terminal reward.
        _, post_rewards, _, _, _ = env.step({})
        self.assertAlmostEqual(post_rewards[1], 0.0, places=6)
        self.assertAlmostEqual(post_rewards[2], 0.0, places=6)

    def test_10_throughput_gate_5v5_headless_rl(self) -> None:
        world = SimulationWorld()
        cfg = HeadlessMatchConfig(
            map_id=19,
            team_size=5,
            rl_actors_camp1=5,
            rl_actors_camp2=5,
            camp1_tanks=(10000002, 10000019, 10000003, 10000039, 10000056),
            camp2_tanks=(10000029, 10000041, 10000042, 10000034, 10000046),
            step_ms=20,
            max_steps=2500,
        )
        world.reset(cfg, seed=42)
        rng = random.Random(42)
        action_cycle = [
            {
                aid: AgentAction(
                    move_dir=(aid + k) % 8,
                    attack=(k % 10 == 0),
                    skill=((k // 30) % 4) if (k % 30 == 0) else 0,
                    aim_dx=1.0 if aid <= 5 else -1.0,
                    aim_dy=rng.uniform(-0.3, 0.3),
                )
                for aid in world.rl_actor_ids
            }
            for k in range(64)
        ]

        # Clear dead cyclic BattleArena graphs from prior tests before timing.
        import gc
        gc.collect()

        # 50Hz simulation with 10Hz RL action cadence (every 5 ticks = 100ms, matching native 24px walk step).
        n_ticks = 2000
        action_repeat = 5
        t0 = time.perf_counter()
        done_ticks = 0
        for i in range(n_ticks):
            if i % action_repeat == 0:
                act_map = action_cycle[(i // action_repeat) & 63]
                cmds = {
                    aid: action_to_commands(world.arena, aid, act_map[aid])
                    for aid in world.rl_actor_ids
                }
            else:
                cmds = None
            res = world.step(cmds)
            done_ticks += 1
            if res.done:
                break
        elapsed = max(1e-9, time.perf_counter() - t0)
        tps = done_ticks / elapsed
        self.assertGreaterEqual(
            tps,
            1000.0,
            f"5v5 headless RL throughput {tps:.1f} ticks/sec failed >= 1000 ticks/sec gate",
        )

    def test_11_sync_speed_subclass_override_parity(self) -> None:
        # Subclasses overriding _speed(now) based on non-buff state (e.g., CaoCaoActions.ready)
        # must still emit S1560 speed changes even when _speed_cache and buff rev are unchanged.
        world = SimulationWorld()
        cfg = HeadlessMatchConfig(
            map_id=19,
            team_size=1,
            rl_actors_camp1=1,
            rl_actors_camp2=1,
            camp1_tanks=(10000091,),  # CaoCaoActions
            camp2_tanks=(10000019,),
        )
        world.reset(cfg, seed=7)
        actor = world.arena.actors[1]
        now = world.clock.now

        # Warm _speed_cache and _interval_cache via sync_speed.
        actor.sync_speed(now)
        base_speed = actor.last_speed
        self.assertGreater(base_speed, 0)
        self.assertIsNotNone(getattr(actor, "_speed_cache", None))

        # Toggle non-buff state `ready` without modifying buffs; sync_speed must emit S1560 speed=0.
        actor.ready = {"end": now + 1000}
        pkts_stop = actor.sync_speed(now)
        self.assertEqual(actor.last_speed, 0)
        expected_stop = struct.pack("<IBi", actor.info["acct_id"], 1, 0)
        self.assertIn((1560, expected_stop), pkts_stop)

        # Clear `ready`; sync_speed must restore base_speed and emit S1560.
        actor.ready = None
        pkts_resume = actor.sync_speed(now)
        self.assertEqual(actor.last_speed, base_speed)
        expected_resume = struct.pack("<IBi", actor.info["acct_id"], 1, base_speed)
        self.assertIn((1560, expected_resume), pkts_resume)


if __name__ == "__main__":
    unittest.main(verbosity=2)
