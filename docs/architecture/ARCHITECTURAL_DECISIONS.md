# BangBang HTML5 Offline — Architectural Decision Records (ADRs)

These ADRs explain **why** specific architectural choices are proposed for reconstructing BangBang Offline, what simpler or heavier alternatives were rejected, and what concrete trade-offs each decision introduces.

---

## ADR-001: Modular Monolith Backend over Microservices
- **Status**: Proposed
- **Context**: `server/` contains 236 flat `.py` files (56,168 LOC) handling HTTP, WebSocket relay, Sixcube TCP, combat simulation, 91 tanks, AI, guild, mail, shop, and SQLite. It runs as a single portable Windows executable (`Choi_Ngay.bat` + Python 3.13.15).
- **Decision**: Organize the backend into a **Modular Monolith** (`server/bangbang/{application,engine,gameplay,ai,services,network,persistence,native}`) inside one Python process, enforcing module boundaries via interfaces and AST lint tests.
- **Alternatives Considered**: Splitting into separate microservices (Auth service, Combat worker process, Lobby service, Redis).
- **Trade-offs**:
  - *Pros*: Zero network serialization latency between lobby, ranked, and combat; preserves one-click portable deployment (`Choi_Ngay.bat`); trivial debugging and atomic SQLite transactions across inventory + mail + match history.
  - *Cons*: Vertical scaling is bounded by one Python process (and CPython GIL across threads) unless multiple match-worker processes are explicitly added later.
- **Consequences**: Developers must respect package import boundaries (`engine/` cannot import `persistence/` or `network/`) even though all code lives in one repository.

---

## ADR-002: Composition & Plugin Handlers over 9-Level Connection Inheritance
- **Status**: Proposed
- **Context**: The frontend connection layer currently chains 9 subclasses (`LobbyConnection` in `net.js` → `M3Connection` → `M4Connection` → `M8Connection` → `M81314Connection` → `M81329Connection` → `M81330Connection` → `M81332Connection` → `M81337Connection`). Every milestone subclass overrides `receive()`, `emptyState()`, and `snapshot()`, mutating one giant `this.state` object.
- **Decision**: Replace the 9-level inheritance hierarchy with a single `ConnectionClient` that dispatches decoded packets to **composed feature handler plugins** (`RoomHandler`, `CombatHandler`, `MailHandler`, `WorldBossHandler`, `EconomyHandler`, `SharedRoomsHandler`).
- **Alternatives Considered**: Keeping the 9-class chain as-is or rewriting the entire client in a React/Redux framework.
- **Trade-offs**:
  - *Pros*: New features plug in without editing or subclassing an 8-parent chain; handlers can be unit-tested independently; zero framework rewrite risk.
  - *Cons*: Requires careful migration of shared fields on `this.state` and maintaining `window.bbM8.snapshot()` diagnostic parity.

---

## ADR-003: Preserve Existing Sixcube Binary Protocol & JSON Extension Channels
- **Status**: Accepted (Constraint)
- **Context**: Both the HTML5 client (`www/html5/protocol*.js`, `sixcube.js`) and backend (`server/sixcube_server.py`, `html5_bridge.py`) communicate via `[u16 len][u16 msg_id][u32 seq][payload]` binary frames plus `C60000..C60008` JSON-over-Sixcube extension channels.
- **Decision**: Keep the exact Sixcube binary wire format, message IDs, and `C60000..C60008` envelopes intact across all refactoring phases.
- **Alternatives Considered**: Replacing Sixcube with REST + JSON WebSockets or gRPC/Protobuf.
- **Trade-offs**:
  - *Pros*: Preserves 100% compatibility with existing protocol guards (`NativeGuard`), golden packet captures, and incremental strangler-fig migration of client/server halves independently.
  - *Cons*: Binary struct packing (`<HHI`) requires maintaining explicit codecs in both Python and JS (`protocol_m8.js`, `sixcube_server.py`).

---

## ADR-004: Decouple Checkpoint Persistence from 20ms Real-Time Simulation Fanout
- **Status**: Proposed
- **Context**: Benchmarks show `BattleService._persist_many()` takes **10.93 ms (p50) / 18.68 ms (p95)** for a single 5v5 room (`dump_arena` + `BEGIN IMMEDIATE` + SQLite commit). Because `multiplayer_battle.py:229-233` persists synchronously *before* fanning out packets, a single `5v5_elite` room hits **33.54 ms at p95** (exceeding the **20 ms** 50 Hz budget).
- **Decision**: Fan out committed simulation packets immediately after `arena.tick()`, and persist periodic snapshots asynchronously via a `CheckpointWriter` every `0.5s–1.0s` (keeping synchronous commits only at **match start, settlement/finish, forfeit, and exit**).
- **Alternatives Considered**: Writing a custom binary C++ WAL log for every 20ms tick, or moving arena state to Redis.
- **Trade-offs**:
  - *Pros*: Frees ~11–19 ms per tick immediately on the simulation worker, allowing multiple concurrent 5v5 rooms at stable 50 Hz; keeps SQLite as the single persistence store.
  - *Cons*: In an abrupt OS power loss mid-match, a live solo/shared match resumes from the last `0.5s` checkpoint rather than the exact last 20ms frame (an acceptable trade-off for real-time action matches, while match settlement/currency/rewards remain 100% atomic).

---

## ADR-005: Pure Deterministic Simulation Core for Headless Execution & Multi-Agent RL
- **Status**: Proposed
- **Context**: `battle_runtime.py` (`BattleArena`) currently lazy-imports `storage`-dependent modules (`battle_map`, `combat_data`, `pve_rules`, `world_boss_mode`) and calls `time.time_ns()` by default, coupling simulation to disk and wall-clock time.
- **Decision**: Isolate `server/bangbang/engine/` as a **pure, zero-I/O deterministic simulation core** driven by injected `SimulationClock`, `TemplateProvider`, `CollisionPort`, and explicit `random.Random(seed)` RNG.
- **Alternatives Considered**: Building a separate C++ or simplified Python simulator for RL training.
- **Trade-offs**:
  - *Pros*: **Zero sim-to-real gap** — RL agents train against the exact `Decimal` damage math, 91 tank action handlers, and 24px grid rules used by live players; enables running multiple parallel headless environments in one process at >1,000 ticks/sec.
  - *Cons*: Slightly slower per-step speed than a raw NumPy/C++ rewrite because Python `Decimal` and `Actor` objects remain; mitigated by native `bb_geometry.dll` acceleration and `20ms` fixed step ticks.

---

## ADR-006: Retain SQLite WAL with Repository Pattern & Pooled Connections
- **Status**: Accepted
- **Context**: `data/bangbang.sqlite3` (13.15 MB) holds 98 static `client_*` tables and 27 runtime tables in WAL mode. Benchmarks measured `storage.connection()` open/PRAGMA/close at **8.95 ms p50**, compared to **0.26 ms p50** on a reused connection (**35× faster**).
- **Decision**: Keep SQLite WAL (portable single-file database with zero external DB server), wrap SQL behind domain Repositories (`persistence/repositories.py`), and use thread-local pooled connections (`persistence/database.py`).
- **Alternatives Considered**: Migrating to PostgreSQL or MySQL.
- **Trade-offs**:
  - *Pros*: Preserves zero-install portability (`Choi_Ngay.bat` needs no DB daemon) and atomic `backup()` semantics; eliminates 9 ms connection churn overhead.
  - *Cons*: SQLite allows only one writer at a time (`BEGIN IMMEDIATE`); sufficient for single-host and small LAN 5v5 servers once per-tick synchronous checkpoints are removed (ADR-004).

---

## ADR-007: Evolve Custom WebGL `SpriteSurface` with Sprite Batching over Full Engine Rewrite
- **Status**: Proposed
- **Context**: `www/html5/sprite_surface.js` (311 LOC) implements a clean WebGL 1 textured-quad renderer with Canvas2D fallback and Flash-exact `NativeColorFilterRenderer`, but calls `gl.bindTexture` + `gl.bufferSubData` + `gl.drawArrays(TRIANGLES, 0, 6)` separately for every single sprite.
- **Decision**: Keep `SpriteSurface` and add an internal **quad batcher** (flushing accumulated vertices only when texture, blend mode, or color-filter group changes) rather than replacing the renderer with PixiJS or Phaser.
- **Alternatives Considered**: Rewriting the renderer in PixiJS / Three.js / Canvas2D-only.
- **Trade-offs**:
  - *Pros*: Preserves pixel-exact Flash placement matrices (`preserveMatrix`, `sourceFillType` nearest filtering, `NativeColorFilterRenderer`) and `Canvas2D` fallback with minimal code churn (~150–250 LOC added).
  - *Cons*: Does not gain higher-level scene-graph tooling from third-party engines, which is unnecessary given `BattleView` already owns its layer order.

---

## ADR-008: Retain Native C++ Accelerators (`bb_geometry`, `_bb_checkpoint`) Behind Strict ABI Boundary
- **Status**: Accepted
- **Context**: `server/native/` provides `bb_geometry.dll` (**2.86× faster** `wall_contact` in benchmark: `28.58 ms` vs `81.70 ms`) and `_bb_checkpoint.pyd` (**~27% faster** `dump_arena`: `9.59 ms` vs `13.16 ms`), verified by SHA-256 startup self-tests in `cpp_backend.py`.
- **Decision**: Retain both C++ accelerators behind explicit `CollisionPort` and `SnapshotPort` interfaces in `engine/`, keeping pure-Python implementations as verified fallbacks.
- **Alternatives Considered**: Removing C++ binaries (pure Python) or porting all of `BattleArena` to C++.
- **Trade-offs**:
  - *Pros*: Keeps immediate performance gains and deterministic IEEE-754 parity (`/fp:strict`, `-ffp-contract=off`) without locking out pure-Python debugging (`BB_ACCELERATION=python`).
  - *Cons*: Any change to `geometry.cpp` or `checkpoint.cpp` requires cross-compiling both `.dll`/`.pyd` and `.so`/`.abi3.so` and updating `build_manifest.json`.

---

## ADR-009: Pre-Compressed & Chunked Asset Catalogs While Preserving SHA-256 Integrity
- **Status**: Proposed
- **Context**: `www/html5/` holds **153.36 MB** of top-level JSON catalogs (`m81314_assets_catalog.json` 60.44 MB, `m6_asset_catalog.json` 43.53 MB) parsed twice with `{cache: 'no-store'}` and **4,667 PNGs (1.57 GB)**. On-the-fly gzip compresses `m6_asset_catalog.json` to **4.18 MB**, but burns **370 ms** of Python CPU (`486 ms` for 60.44 MB).
- **Decision**: Move toward (1) sharing one parsed `AssetRegistry` between UI and Battle, (2) serving **pre-compressed** `.json.gz` files, (3) splitting monolith catalogs into lazy per-map/per-tank chunks, and (4) converting PNG atlases to WebP while keeping per-asset SHA-256 verification.
- **Alternatives Considered**: Disabling SHA-256 verification or shipping uncompressed assets with HTTP cache only.
- **Trade-offs**:
  - *Pros*: Cuts cold-start network transfer by ~90%, eliminates server gzip CPU spikes, halves main-thread `JSON.parse` time, and reduces disk/VRAM footprint without sacrificing tamper/corruption detection.
  - *Cons*: Requires an offline asset build script to regenerate chunked catalogs, WebP atlases, and updated SHA-256 pins atomically.

---

## ADR-010: Strangler-Fig Incremental Migration with Compatibility Shims & Golden Tests
- **Status**: Accepted
- **Context**: BangBang Offline has 91 playable tanks, 32 PvE modules, World Boss, Guilds, Ranked, and Shop — rewriting everything at once would inevitably introduce subtle gameplay regressions.
- **Decision**: Execute migration strictly via the **Strangler-Fig pattern**: build Phase 0 golden tests first, reorganize files behind thin compatibility shims (`server/*.py` re-exports and `index.html` import maps), and migrate one boundary at a time with explicit acceptance gates and rollback switches.
- **Alternatives Considered**: Big-bang rewrite on a separate branch.
- **Trade-offs**:
  - *Pros*: Every intermediate commit remains playable via `Choi_Ngay.bat`; gameplay regressions are caught immediately by deterministic byte-level replays.
  - *Cons*: Temporary shim files exist during Phases 1–2 before final cleanup in Phase 3+.
