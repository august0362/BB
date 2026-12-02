# BangBang — Project Roadmap & Milestone Status

Branch: `m1/structural-refactoring` (pre-refactor baseline `main` at `b455d55`).  
Architecture & dev guide: [`DEVELOPMENT.md`](DEVELOPMENT.md) | Provenance & commercial audit: [`docs/ip/IP_AUDIT.md`](docs/ip/IP_AUDIT.md)

---

## 1. Completed & Active Milestones (M0–M10)

*(Full historical M0–M5 writeups and M0 architecture docs were consolidated after M10 and remain preserved in Git history at commit `7c61ec4` and `b455d55`; current telemetry lives in `benchmarks/results/*.json`.)*

| Milestone | Scope | Status | Git Checkpoint | Key Verified Evidence / Metrics |
|---|---|---|---|---|
| **M0** | Architecture Discovery & Golden Parity Setup | Completed | `b455d55` | Audited flat legacy codebase, 98 XML tables, 91 tanks; established golden baseline. |
| **M1** | Structural Refactoring (`server/bangbang/`, domain JS) | Completed | `8aee4db` | `0` top-level Python cycles; 100% golden combat & checkpoint SHA-256 parity; 238 asset URLs OK. |
| **M2** | Remote Linux / Incus / Tailscale Deployment | **Blocked (Infra)** | — | Target Linux hosts (`100.86.86.83`, `100.91.2.29`) offline; local `.so`/`.abi3.so` ABI 1 hashes match `build_manifest.json` and [`deployment/incus/DEPLOY.md`](deployment/incus/DEPLOY.md) is ready. |
| **M3** | Backend Performance (50 Hz 5v5) | Completed | `d47082a` | Thread-local SQLite WAL pool (`0.003–0.005 ms` check), `AsyncCheckpointWriter` (`0.049 ms` enqueue), A* `_route_cache`; `5v5_elite` 50 Hz `p50 3.40 ms / p95 17.87 ms`. |
| **M4** | Frontend Performance (60/30 FPS) | Completed | `c0758e5` | WebGL 512-quad sprite batching, per-frame Set reuse & frustum culling, Auto/60/30 FPS modes (mock WebGL verified; live browser GPU profiling pending). |
| **M5** | Asset Optimization | Completed | `118efea` | 11 precompressed `.json.gz` sidecars (`146.24 -> 10.49 MB`, `-92.8%`), `ETag 304`, `catalog_cache` dedupe; `/html5/m6_asset_catalog.json` latency `745.5 -> 161.6 ms`. |
| **M6** | Root Layout Modernization & Vite/TS Client | Completed | `232cde7` | Eliminated nested root, added Vite + TypeScript client build (`client/dist/`), `run.bat` auto-login playtest & `stop.bat` flush. |
| **M7** | Hot-Loop Optimization & Bundle Split | Completed | `34170fe` | C++ ABI 1 `5v5_elite` `p50 0.46 ms / p95 5.20 ms / p99 10.78 ms`; `py_top_cycles = 0`, `client_cycles = 0`. |
| **M8** | Headless RL Engine (`headless.py`) & WAL RO Fix | Completed | `d14bdea` | Zero-I/O `SimulationWorld` + `BangBangMultiAgentEnv` (`OBS_DIM = 120`); `raw_5v5_headless_rl` = **1,973.23 tps** (`p50 0.43 ms`, `gate_1000_tps_passed: true`); `sync_speed` subclass parity; immutable WAL read fix. |
| **M9** | Playable Maps, Live Settings, Portraits & UI Polish | Completed (Local) | `8966684` | M9.1: `116` maps enabled (22 PvP, 49+44 PvE, 1 Boss); M9.2: live graphics/audio/HUD/WASD/bot difficulty; M9.3: 14 Shop Tab 2 `200×200` portraits, `thumbnail_cache.ts`, `/bangbang/` subpath helper. |
| **M10A** | Combat Rulesets (`pvp_competitive` vs `pve_progression`), Caps & Overlays | Code Committed | `7fd8cc1` | Ruleset separation (`ruleset.py`), global caps (`combat_math.py`), competitive crystals overlay, Guild active #16 Indomitable (`3400`), pickups `494–496` + 5s warning, Lv2–9 Liên Xạ/Tán Xạ fix, cosmetic PvP skins. |
| **M10 Task 1** | Centralized Reversible 10-Tank Roster Retirement | Completed | `508fe6b` | `91 -> 81` active tanks via `roster_policy.py` & `roster_policy.js` (Daredevil `10000115` kept active); zero DB mutation; rollback via 2 boolean flags. See [`docs/ROSTER_RETIREMENT.md`](docs/ROSTER_RETIREMENT.md). |
| **M10 Task 2 & Final** | IP/Copyright Audit, Doc Consolidation & Graphify | Completed | `abf8670`+ | Scenario C (Original Successor) identified as viable commercial path; docs consolidated; `graphify-out/` refreshed against committed tree. |

---

## 2. Active Unresolved Items & Blockers

1. **Kaggle Stage 2 B/S/P Calibration (`tools/balance/`):**
   - Stage 1 CPU pilot (`kaggle_pilot/results/pilot_benchmark.json`) **passed** on 4-core Kaggle Linux (`803.38 tps` parallel, C++ ABI 1, deterministic).
   - **Stage 2 (`kaggle_workflow.py --stage calibrate`) has NOT run** (`results/kaggle_calibration/` absent; all 91 tank `B | S | P` columns in [`docs/TANK_ROLE_INVENTORY.md`](docs/TANK_ROLE_INVENTORY.md) remain `Pending Phase 7-8`).
   - Also note: `tools/balance/b_calibration.py:45` still sets `PHYSICAL_CARRIER_ID = 10000001` (Iron Man, retired in M10), which `SimulationWorld.reset()` now rejects when retirement is enabled.
2. **Untracked M10A Verification Scripts:**
   - `tests/test_m10a_combat_foundation.py` passes 8/8 currently, **but** contains a latent dead-branch bug at line `236` (`storage.set_setting` does not exist in `storage.py`).
   - `tests/test_m10a_frontend.mjs` **fails** at line `196`/`201–205`: feeds `{ id: 1501 }` without `type: 'systemError'`, and calls `nativeControlFlags(array, battleCat)` without actor `{ buffs, hp }` or finite `now` (`combat_state.js:1122`).
3. **`tests/regression_suite.py` Golden-Hash Gap:** `--skip-golden-hash` (`line 870`) is a no-op CLI flag, and `run_golden_combat_suite()` prints packet/checkpoint hashes without comparing them against a stored baseline digest.
4. **Map `14 / 21 / 35` Air-Drop Asymmetry:** Documented in [`docs/M10A_COMBAT_AUDIT.md`](docs/M10A_COMBAT_AUDIT.md) §2.8; unadjusted.
5. **M10B Rework Batch 01 (Unimplemented Design):** Approved Songoku (`10000042`) & Luffy (`10000046`) rework specs live in [`docs/REWORK_BATCH_01.md`](docs/REWORK_BATCH_01.md) pending B/S/P calibration and explicit implementation approval.
6. **Remote Linux Deploy (M2):** Deferred until staging hosts come back online.
7. **Server/Client Retirement Policy Drift Risk:** `roster_policy.py` and `roster_policy.js` are separately maintained with no server-to-client sync endpoint yet.

---

## 3. Forward Roadmap

### M11 — Clean-Room Foundation, Authorship Verification & Minimal Extensibility Prep *(Recommended Next Minimum Scope)*
1. **IP & Build Provenance Closure:** Verify/assign authorship of `BangBang_BanGiao_CongThuc_V1/reference/core_math.py` (`combat_math.py:3`) and rebuild `server/native/{geometry,checkpoint}.cpp` in local project CI without external `/opt/codex/runtimes/...` manifest paths.
2. **Clean-Room Successor Seed (Per [`docs/ip/IP_AUDIT.md`](docs/ip/IP_AUDIT.md) Phases 1–2):** Split out verified reusable systems (`ruleset.py`, verified `combat_math.py`, `headless.py`, `ai/rl_adapter/`, `tools/balance/`, `sprite_surface.js`, `catalog_cache.ts`, `thumbnail_cache.ts`, `graphics_quality.ts`, `runtime_paths.ts`) into a clean Original Successor workspace free of `data/bangbang.sqlite3`, `assets/rez/`, `assets/html5/`, Ruffle, and Sixcube protocol codecs — keeping the current M10 repo strictly for private local research/calibration.
3. **Minimal Technical Cleanups (Before Further Balance/Tank Work):**
   - Fix `tools/balance/b_calibration.py:45` (`PHYSICAL_CARRIER_ID`) to use an active physical carrier, resolve or remove the untracked M10A tests, and add real golden-hash comparison / server->client `roster_policy` sync if continuing local M10A/M10B experiments.
   - Defer heavy framework rewrites (`TankActions` rewrite, full custom-tank SDK, Stage 10.4 fixture `10000999`) unless explicitly scoped for the Original Successor clean engine.

### Long-Term Original Successor Milestones *(Deferred Beyond M11)*
- Clean-room WebSocket protocol, normalized character/ability DB, original 16–24 tank roster + original 2D sprite/UI/audio/maps, and Vietnamese Decree 147/2024/ND-CP & Law 91/2025/QH15 compliance ([`docs/ip/IP_AUDIT.md`](docs/ip/IP_AUDIT.md) §6–7).
