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
| **M10A Stage 2 & Reconcile** | Kaggle B/S/P Calibration, Golden Digests & Roster Sync | Completed | `9aa83bb` | Stage 2 `2,902,441` ticks (`62.4 min`) across 91 tanks + `B/S/P` columns; `PHYSICAL_CARRIER_ID = 10000019`; `tests/golden_combat_baseline.json` enforced; `GET /api/roster_policy` synced. |
| **M11** | Tank Extensibility, Ability Composition & Asset/CLI SDK | Completed | `df16291`–`90a58b5` | Unified `REGISTRY` (`registry.py`), extended in-memory overlays, `ComposableTankActions` + 5 ability primitives + `ChargePool`/`ResourcePool`/`CastPreparation`, non-SWF post-chain custom asset pipeline, `tools/tank_sdk` CLI, dev-only fixtures `aegis_vanguard` (`10000991`) & `volt_striker` (`10000992`); `81` active / `10` retired preserved. |
| **M11.5** | Semantic Asset Organization, Runtime Mapping & Tank Studio | Completed | `13b078a`–HEAD | Organized all `91` legacy tanks (`assets/tanks/<slug>/` + deduplicated `assets/shared/`, `105` shared assets saving `774.7 MB` across `5,403` duplicate refs) via `asset_organizer.py`, post-chain overrides (`semantic_assets.py`, `/api/organized_assets/overrides.json`), and developer-only Tank Studio (`/dev/tank-studio/`) with isolated Map 7 `tank_test` practice. |

---

## 2. Resolved M10 Items & Remaining Blockers

1. **Kaggle Stage 2 B/S/P Calibration (`tools/balance/`) — Resolved:**
   - Stage 2 calibration artifacts are committed under `tools/balance/results/kaggle_calibration/` (`b_calibration_*`, `s_diagnostics_*`, `p_evaluation_summary.json`, `p_matches.jsonl`) and populated into [`docs/TANK_ROLE_INVENTORY.md`](docs/TANK_ROLE_INVENTORY.md).
   - `tools/balance/b_calibration.py` uses active `PHYSICAL_CARRIER_ID = 10000019` (Gundam).
2. **M10A Verification Scripts, Golden Hash & Roster Policy Sync — Resolved:**
   - `tests/test_m10a_combat_foundation.py` & `tests/test_m10a_frontend.mjs` pass cleanly.
   - `tests/regression_suite.py --mode verify` compares `1v1_legacy`, `5v5_legacy`, and `5v5_elite` against `tests/golden_combat_baseline.json` (`golden_hash_status: "matched"`).
   - `GET /api/roster_policy` synchronizes client [`roster_policy.js`](client/src/gameplay/roster_policy.js) from server [`roster_policy.py`](server/bangbang/persistence/roster_policy.py).
3. **Map `14 / 21 / 35` Air-Drops — Implemented V1 Symmetry:**
   - `fair_air_drops` coordinates for maps `14`, `21`, and `35` are active in [`map_buffs_v1.json`](server/bangbang/gameplay/data/map_buffs_v1.json) and `map_objects.py`.
4. **M10B Rework Batch 01 (Unimplemented Design):** Approved Songoku (`10000042`) & Luffy (`10000046`) rework specs live in [`docs/REWORK_BATCH_01.md`](docs/REWORK_BATCH_01.md) pending explicit balance-tuning authorization.
5. **Remote Linux Deploy (M2):** Deferred until staging hosts (`100.86.86.83`, `100.91.2.29`) come back online.

---

## 3. Forward Roadmap

### Commercial Decoupling & Authorship Verification *(Next Scope — Not Started)*
1. **IP & Build Provenance Closure:** Verify/assign authorship of `BangBang_BanGiao_CongThuc_V1/reference/core_math.py` (`combat_math.py:3`) and rebuild `server/native/{geometry,checkpoint}.cpp` in local project CI without external `/opt/codex/runtimes/...` manifest paths.
2. **Clean-Room Successor Seed (Per [`docs/ip/IP_AUDIT.md`](docs/ip/IP_AUDIT.md) Phases 1–2):** Split verified reusable systems (`ruleset.py`, verified `combat_math.py`, `headless.py`, `ai/rl_adapter/`, `tools/balance/`, `abilities/`, `custom_assets.py`, `tools/tank_sdk/`, `sprite_surface.js`, `catalog_cache.ts`, `thumbnail_cache.ts`, `graphics_quality.ts`, `runtime_paths.ts`) into an independent Original Successor workspace free of `data/bangbang.sqlite3`, `assets/rez/`, `assets/html5/`, Ruffle, and Sixcube protocol codecs — keeping this M11 repo strictly as a local research & extensibility workspace.

### Long-Term Original Successor Milestones *(Deferred)*
- Clean-room WebSocket protocol, normalized character/ability DB, original 16–24 tank roster + original 2D sprite/UI/audio/maps, and Vietnamese Decree 147/2024/ND-CP & Law 91/2025/QH15 compliance ([`docs/ip/IP_AUDIT.md`](docs/ip/IP_AUDIT.md) §6–7).
