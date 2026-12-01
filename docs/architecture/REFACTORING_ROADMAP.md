# BangBang HTML5 Offline — Incremental Refactoring Roadmap

This roadmap migrates BangBang Offline to the target architecture in **small, reversible phases**, strictly separating structural, architectural, performance, asset-pipeline, RL-preparation, and technology-migration work.

```mermaid
flowchart LR
  P0["Phase 0: Golden Regression Safety Net"]
  P1["Phase 1: Structural Refactoring (Packages + Shims)"]
  P2["Phase 2: Architectural Refactoring (DI, Registry, Composition)"]
  P3["Phase 3: Performance Optimization (Async Checkpoints, WebGL Batch)"]
  P4["Phase 4: Asset Pipeline Optimization (Pre-gzip, WebP, Chunking)"]
  P5["Phase 5: Headless Simulation & Multi-Agent RL"]
  P6["Phase 6: Technology Migration (Asyncio Unified / LAN HTTPS)"]

  P0 --> P1 --> P2 --> P3 --> P5
  P2 --> P4
  P3 --> P6
```

---

## Global Compatibility Invariants (Apply to Every Phase)

1. **Sixcube Binary Wire Parity**: Exact frame layout (`<HHI`), message IDs, and `C60000..C60008` JSON extension envelopes remain unchanged.
2. **Public URLs & Entrypoints**: `Choi_Ngay.bat`, `server/portable_launcher.py`, `/html5/`, `/admin/buff/`, `/api/*`, `/capi/*`, `/health`, and `/html5/ws` continue to function identically.
3. **Resource Integrity & Security**: Client-side SHA-256 verification, `admin_buff.key` loopback isolation, CSRF protection, and `bb_web_session` HttpOnly/SameSite rules remain intact.
4. **Database Schema & Save Safety**: Existing `data/bangbang.sqlite3` (`user_version = 1`) loads without destructive migrations; all `Vua36` and user profiles/inventories/tanks remain intact.

---

## Phase 0 — Pre-Migration Safety Net (Golden Test Harness)

### Scope
Establish automated verification before moving or refactoring any production code.

### Deliverables
- `tests/` harness (running against copied scratch DBs via `BB_DATABASE`):
  - **Protocol & Auth Suite**: Login (`POST /api/login`), WS `AUTH` → `GATE` → `CHAT` handshake, `admin_buff` CSRF/key checks.
  - **Deterministic Simulation Golden Tests**: Seeded 1v1, 3v3, 5v5, PvE, and World Boss replays recording exact packet byte checksums and `dump_arena` / `restore_arena` round-trip equivalence.
  - **Multiplayer Coordination Tests**: 2-client `RoomHub` create/join/select/start/disconnect/reconnect within `120s` grace.
  - **Browser Smoke Harness**: Playwright/DevTools check asserting zero console errors and recording `window.bbM8.snapshot()` baseline metrics.

### Acceptance Criteria
- `portable_launcher.py --check` passes (`database=ok`, `active=cpp`, `checkpoint=cpp`).
- 100% of golden combat replays produce identical byte-for-byte packets across repeated runs.

### Rollback Strategy
- Additive test files only; zero production impact.

---

## Phase 1 — Structural Refactoring (Folders, Packages, Shims)

### Scope
Organize flat files into `server/bangbang/` and `www/html5/src/` per [MODULE_MIGRATION_MAP.md](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/BangBang_Offline-main/docs/architecture/MODULE_MIGRATION_MAP.md) **without changing runtime logic**.

### Deliverables
1. Create `server/bangbang/` subpackages (`application/`, `engine/`, `gameplay/`, `ai/`, `services/`, `network/`, `persistence/`, `native/`) and move modules incrementally while leaving thin re-export shims at `server/<old_name>.py`.
2. Organize `www/html5/src/` by domain (`application/`, `core/`, `network/`, `gameplay/`, `rendering/`, `audio/`, `features/`, `resources/`, `diagnostics/`), updating `www/html5/index.html` importmap entries.
3. Break the verified 3-file JS circular import (`m81_profile.js` ↔ `m84_profile.js` ↔ `m82_leaderboard.js`) by extracting shared navigation callbacks into `src/application/` or `src/core/`.

### Regression Tests & Acceptance Criteria
- All Phase 0 golden tests + `py_compile` + JS import graph cycle check (`0` JS circular SCCs).
- `Choi_Ngay.bat` boots cleanly and reaches `SẴN SÀNG`.

### Compatibility & Rollback
- Re-export shims ensure external scripts/tests importing `import battle_runtime` keep working. Rollback via `git revert` per batch.

---

## Phase 2 — Architectural Refactoring (Boundaries, DI, Composition)

### Scope
Break the 159-module Python lazy-import SCC, eliminate infrastructure coupling in `engine/`/`gameplay/`/`ai/`, replace 9-level JS `Connection` inheritance, and unify solo + shared battle loops.

### Deliverables
1. **Break Python 159-Module SCC**:
   - Introduce `TankRegistry` in `gameplay/tanks/registry.py`; `engine/world.py` (`SimulationWorld`) accepts a `tank_factory` / `TankRegistry` interface instead of importing 91 `*_actions.py` inside `tank_action_classes()`.
   - Inject `TemplateProvider`, `CollisionPort`, and `SnapshotPort` into `SimulationWorld` and `BattleMap`; remove direct `import storage` and `pathlib` config reads from `battle_map.py`, `combat_data.py`, `battle_levels.py`, `bot_loadouts.py`, `bot_setup.py`, `display_locale.py`.
2. **Unify Solo & Shared Battle Loop**:
   - Extract `MatchCoordinator` (`services/match_coordinator.py`) so solo PvP/PvE/WorldBoss and shared multiplayer rooms share one simulation orchestration, packet fanout, and settlement path.
3. **Replace 9-Level Frontend `Connection` Inheritance**:
   - Refactor `LobbyConnection`..`M81337Connection` into a single `ConnectionClient` (`src/network/connection_client.js`) composing modular `PacketHandler` plugins (`RoomHandler`, `CombatHandler`, `MetaHandler`, `PveHandler`, `MailHandler`, `WorldBossHandler`, `EconomyHandler`, `SharedRoomsHandler`).
4. **Unify `AssetRegistry` & Decouple `BattleRenderer`**:
   - Merge `M8UIAssets` and `M6Assets` catalog loading so `m81314_assets_catalog.json` (60.44 MB) and `m81331_locale_catalog.json` (5.97 MB) are fetched and parsed once.
   - Split `BattleView` (`1,263 LOC`) into pure `BattleRenderer` (reads immutable `CombatState`) and `BattleLoopController` (coordinates input, audio, HUD).

### Regression Tests & Acceptance Criteria
- AST check confirms `engine/` has **0 imports** of `persistence/`, `network/`, `sqlite3`, `socket`, `threading`, or `storage`.
- `ConnectionClient` passes all Phase 0 protocol and UI state-transition tests with identical `window.bbM8.snapshot()` schema.

### Rollback Strategy
- Keep legacy `M81337Connection` adapter wrapper behind a feature flag during switchover; revert single subsystem commits if any packet handler diverges.

---

## Phase 3 — Performance Optimization

### Scope
Eliminate the measured server and client frame-time bottlenecks from [PERFORMANCE_BASELINE.md](file:///c:/Users/admin/Desktop/File%20All/Demo%20project/Project/Bang%20Bang/BangBang_Offline-main/docs/architecture/PERFORMANCE_BASELINE.md).

### Deliverables
1. **Decouple Checkpoints from 20ms Multiplayer Fanout (`multiplayer_battle.py`)**:
   - Fan out simulation packets immediately after `arena.tick()` + `handle_for()`, and offload SQLite checkpoint persistence to a background `CheckpointWriter` thread on a `0.5s–1.0s` cadence (plus synchronous durability barriers on match start, finish/settlement, forfeit, and exit).
   - *Expected impact*: Drops `BattleService._run()` 5v5 p95 tick cost from **33.54 ms** (over 20ms budget) down to **~14.9 ms**, enabling **2–3+ concurrent 5v5 rooms** on a single worker.
2. **Thread-Local SQLite Connection Pooling (`persistence/database.py`)**:
   - Reuse open SQLite connections per worker/HTTP thread instead of paying **8.95 ms p50** open/PRAGMA/close overhead per query.
3. **Navigation Spike Mitigation (`ai/navigation.py`)**:
   - Cache recent `(start_cell, goal_cell)` A* paths across ticks and cap per-tick path searches so `Navigation.path` max spikes (**75.9 ms** measured in `5v5_elite`) never stall the 20ms simulation frame.
4. **WebGL Sprite Batching & Zero-Alloc Frame Loop (`src/rendering/`)**:
   - Batch consecutive quads sharing the same texture & blend mode into a single dynamic VBO upload + `gl.drawArrays()` call in `SpriteSurface`.
   - Preallocate sort keys, buff-key scratch sets, and actor position records in `BattleRenderer` to eliminate per-frame GC churn.

### Regression Tests & Acceptance Criteria
- Re-run Phase 0 golden tests + 5v5 `elite_v1` benchmark: server 5v5 tick+fanout p95 **< 16 ms**; `storage` pooled read p50 **< 0.5 ms**.
- Browser capture via `window.bbM8.snapshot()`: WebGL `drawCalls` reduced by **>= 60%**; 5v5 `drawMs` p95 **< 8 ms**.

### Rollback Strategy
- Toggle synchronous checkpointing (`BB_SYNC_CHECKPOINT=1`) or immediate-mode WebGL (`forceImmediate=true`) via runtime flags if regressions appear.

---

## Phase 4 — Asset Pipeline Optimization

### Scope
Shrink client cold-start latency, disk footprint, and decoded GPU/RAM usage without breaking SHA-256 verification.

### Deliverables
1. **Pre-Compressed Catalogs**: Ship `.json.gz` (or `.br`) alongside catalogs and serve pre-compressed bytes directly in `http_server.py`, eliminating the **486 ms** per-file server gzip CPU cost while preserving **90% wire reduction** (`60.44 MB → 4.18 MB`).
2. **Chunk & Cache Catalogs**: Split `m81314_assets_catalog.json` and `m6_asset_catalog.json` into lightweight index + per-map/per-tank chunks; replace `{cache: 'no-store'}` with content-addressed Cache API / `?v=<sha256>` caching.
3. **Deduplicate & Convert PNG Atlases to WebP**: Deduplicate the 90 SHA-256 PNG groups (**43.10 MB**) and convert the 4,667 PNGs (**1.57 GB**) in `www/html5/` to lossless/near-lossless WebP (updating catalog URLs & SHA-256 hashes via build script).
4. **Bundle Frontend JS & CSS**: Bundle the 175 JS ES modules and 34 CSS files via an offline build step (esbuild/rollup) so cold start drops from **200+ HTTP requests** to **< 10 requests**.

### Regression Tests & Acceptance Criteria
- Every tank/map/skin/UI screen passes `crypto.subtle.digest('SHA-256')` integrity checks with `integrityFailures === 0`.
- Total `www/` disk footprint and cold-start load time reduced by **>= 50%**.

### Rollback Strategy
- Keep original build generator scripts; revert catalog + bundle directory atomically as one release artifact.

---

## Phase 5 — Headless Simulation & Multi-Agent RL Preparation

### Scope
Expose `bangbang.engine` + `bangbang.gameplay` + `bangbang.ai` as a pure, zero-I/O headless simulation library capable of >1,000 ticks/sec for automated balance testing and multi-agent RL.

### Deliverables
- `SimulationWorld.reset(seed, match_config)` and `SimulationWorld.step(commands, dt_ms=20)` with zero SQLite/network/clock side effects.
- `BangBangMultiAgentEnv` (`server/bangbang/ai/rl_adapter/`) exposing per-agent observations (self vitals, cooldowns, visible actors, projectiles, map occupancy, objectives) and discrete/continuous actions (`move_dir`, `aim_x`, `aim_y`, `cast_slot`).
- Deterministic self-play benchmark harness comparing `legacy` vs `elite_v1` vs RL policy checkpoints.

### Acceptance Criteria
- Headless 5v5 runs at **>= 1,000 ticks/sec** (single-core) with zero disk/socket I/O and 100% reproducible results from the same seed.
- At least 4 parallel `SimulationWorld` instances run simultaneously in one process without state cross-talk.

---

## Phase 6 — Selective Technology Migration *(Requires Explicit User Approval)*

> **Guardrail**: Per M0 constraints, do **not** replace the renderer, backend language, database, or networking protocol without explicit user approval.

Candidate future upgrades once Phases 1–5 are stable:
1. **Unified `asyncio` HTTP + WebSocket + Simulation Process**: Eliminate the `html5_bridge.py` → loopback TCP `:49119` hop and thread-per-socket overhead (`~9 threads/player`) using a single `asyncio` server (`aiohttp` or stdlib `asyncio` + `websockets`).
2. **True HTTP/HTTPS LAN Deployment**: Add bundled self-signed local CA / cert wizard or an audited pure-JS/WASM SHA-256 verifier fallback when `window.crypto.subtle` is unavailable on `http://192.168.x.x` LAN origins (addressing the limitation documented in `README.md` Section 9).
