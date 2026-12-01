# BangBang HTML5 Offline — Target Architecture

## 1. Design Philosophy

The target architecture preserves every gameplay rule, binary protocol message, SQLite save, and SHA-256 asset verification guarantee while resolving the coupling, inheritance, and I/O bottlenecks discovered in M0:

- **Modular Monolith Backend (`server/bangbang/`)**: Single deployable Python process with strict internal package boundaries — zero microservices, zero unnecessary message brokers.
- **Layered & Hexagonal Simulation Core (`engine/`)**: Pure deterministic simulation isolated from `sqlite3`, `socket`, `threading`, and filesystem I/O via injected `Protocol` ports. Enables **5v5 headless simulation** and **multi-agent RL** out of the box.
- **Composition over Deep Inheritance**: Replace the 9-level frontend `Connection` chain with a lightweight `ConnectionClient` + composable feature plugins; replace deep `Actor` mutations with explicit component/hook interfaces where appropriate.
- **Independent Presentation & Simulation**: Client `rendering/` consumes immutable `CombatState` views and never mutates gameplay state or DOM controls inside `requestAnimationFrame`.

---

## 2. Proposed Server Architecture (`server/bangbang/`)

### 2.1 Folder Structure

```text
server/
├── portable_launcher.py          # Thin compatibility entrypoint (delegates to bangbang.application)
├── app.py                        # Thin compatibility entrypoint
└── bangbang/
    ├── application/              # Boot, CLI args, DI container (composition root), lifecycle
    ├── engine/                   # PURE headless simulation core (zero infra imports)
    │   ├── world.py              # SimulationWorld (formerly BattleArena core)
    │   ├── actor.py              # ActorBase + component hooks
    │   ├── scheduler.py          # Deterministic min-heap event queue
    │   ├── combat_math.py        # Decimal exact arithmetic & Shield
    │   ├── geometry.py           # Pure MapGeometry + CollisionPort
    │   ├── clock.py              # SimulationClock interface
    │   └── snapshot.py           # Pure graph encode/decode (delegates to native if available)
    ├── gameplay/                 # Rules, tanks, modes, maps (depends ONLY on engine/)
    │   ├── tanks/                # Explicit TankRegistry + 91 tank handlers by archetype
    │   ├── modes/                # pvp/ (pk, base, escort, death, occupy), pve/, world_boss/
    │   ├── maps/                 # Map scripts (fastfood, lightning, maya, quicksand, death_city)
    │   └── modifiers/            # crystals, guild_combat, boosters, skin_effects, tank_levels
    ├── ai/                       # Bot AI & future Multi-Agent RL adapters
    │   ├── navigation.py         # NavigationGrid + A* + cached seeds
    │   ├── policy.py             # BotPolicy Protocol (step(obs, rng) -> actions)
    │   ├── legacy/               # bot_ai.py + bot_ai01..20.py
    │   ├── elite/                # ProV3 (bot_elite, teamwork, hazards, engagement)
    │   └── rl_adapter/           # Multi-agent RL Env wrapper (reset, step, observe)
    ├── services/                 # Application use cases (orchestrate engine + persistence)
    │   ├── auth_service.py       # Login, session tokens, account lifecycle
    │   ├── character_service.py  # Profile creation, rename, starter appearance
    │   ├── garage_service.py     # Tank upgrades, skins, halos, selection
    │   ├── economy_service.py    # Inventory, normal_shop, cosmetic_shop, crystals, boosters
    │   ├── guild_service.py      # Guilds, teams, applications, invites
    │   ├── mail_service.py       # Offline mail & rewards
    │   ├── ranked_service.py     # Seasons, ELO, match history
    │   ├── pve_service.py        # PvE progression & stamina
    │   ├── world_boss_service.py # World boss rounds & reward delivery
    │   ├── room_service.py       # RoomHub (seats, codes, ranked queue)
    │   └── match_coordinator.py  # Unified solo + shared multiplayer match loop & persistence
    ├── network/                  # Delivery mechanisms (HTTP, WS, Sixcube TCP, Admin)
    │   ├── http_server.py        # Handler (HTTP/1.1, gzip, ETag, routes)
    │   ├── ws_bridge.py          # RFC 6455 WebSocket relay + NativeGuard + SessionLease
    │   ├── sixcube_transport.py  # Sixcube TCP server + framing
    │   ├── codecs.py             # Binary & JSON-over-Sixcube serializers
    │   ├── capi_routes.py        # Legacy /capi + character_info + guild HTTP views
    │   └── admin_routes.py       # Loopback-only /api/admin/*
    ├── persistence/              # Infrastructure adapters (SQLite WAL + connection pool)
    │   ├── database.py           # Pooled SQLite WAL connections + schema check
    │   ├── repositories.py       # WorldRepo, AccountRepo, TemplateRepo, MatchRepo, MailRepo
    │   ├── checkpoint_writer.py  # Periodic / async snapshot writer (decoupled from 20ms fanout)
    │   └── legacy_import.py      # One-time XML/capture importer
    └── native/                   # C++ acceleration boundary + sources & manifest
        ├── geometry_adapter.py
        ├── checkpoint_adapter.py
        └── (bb_geometry.dll, _bb_checkpoint.pyd, *.cpp, build_manifest.json)
```

### 2.2 Backend Dependency Diagram & Rules

```mermaid
flowchart TD
  App["application/ (Composition Root)"]
  Net["network/ (HTTP, WS, Sixcube TCP)"]
  Svc["services/ (Use Cases & MatchCoordinator)"]
  AI["ai/ (Navigation, Legacy, ProV3, RL Adapter)"]
  GP["gameplay/ (91 Tanks, PvP/PvE/Boss Modes)"]
  Eng["engine/ (Pure Headless Simulation Core)"]
  Pers["persistence/ (SQLite Pool & Repositories)"]
  Nat["native/ (C++ Geometry & Checkpoint)"]

  App --> Net
  App --> Svc
  App --> Pers
  App --> Nat
  Net --> Svc
  Svc --> Eng
  Svc --> GP
  Svc --> AI
  Svc --> Pers
  AI --> Eng
  GP --> Eng
  Eng -->|"via CollisionPort / SnapshotPort"| Nat
```

#### Explicit Backend Public Interfaces
- `TemplateProvider` (`engine/` port): `get_row(table: str, **keys) -> Mapping[str, str]` — injected from `persistence/TemplateRepo` in production or an in-memory dict in headless/RL tests.
- `CollisionPort` (`engine/` port): `rect_contact(start, end, padding) -> float | None` — fulfilled by `native/geometry_adapter.py` or pure Python fallback.
- `BotPolicy` (`ai/` port): `decide(observation: BotObservation, rng: Random) -> list[BotCommand]`.
- `WorldRepository` (`persistence/` port): `load_world(profile_id)`, `save_world(profile_id, state, arena_snapshot)`.

#### Forbidden Backend Dependencies
- `engine/` **MUST NEVER** import `persistence/`, `network/`, `services/`, `sqlite3`, `socket`, `threading`, or `pathlib`.
- `gameplay/` and `ai/` **MUST NEVER** import `storage`, `sqlite3`, `http`, or `socket`; all static templates and config tables are passed via `TemplateProvider`.
- `network/` **MUST NEVER** implement combat rules or write SQL directly; it only validates wire frames and delegates to `services/`.

---

## 3. Proposed Client Architecture (`www/html5/src/`)

### 3.1 Folder Structure

```text
www/html5/
├── index.html                    # Lean shell mounting #app-root + bundled CSS/JS entry
└── src/
    ├── application/              # App bootstrap, lifecycle, screen router, legacy #battle-panel bridge
    ├── core/                     # EventBus, reactive StateStore, Clock, GeometryMath, Config
    ├── network/                  # SixcubeStream, NativeChannel, ProtocolCodecs, Composable ConnectionClient
    ├── gameplay/                 # CombatState reducer, interpolation, BattleInput, Spectator, Keybindings
    ├── rendering/                # SpriteBatchRenderer (WebGL batched + Canvas2D), BattleRenderer, Camera,
    │                             # ColorFilters, EffectsPool, RoboWorld, RoboHud, Minimap, Overlay2D
    ├── audio/                    # BattleAudioEngine, MenuAudioEngine
    ├── resources/                # Shared AssetRegistry (single catalog load), AssetCache, Sha256Verifier,
    │                             # SwfMovieHost (Ruffle wrapper), AtlasManifest
    ├── features/                 # Independent domain slices (UI + feature controller + state slice)
    │   ├── auth/
    │   ├── lobby/
    │   ├── rooms/
    │   ├── garage/
    │   ├── crystals/
    │   ├── shop/
    │   ├── guild/
    │   ├── mail/
    │   ├── profile/
    │   ├── pve/
    │   ├── world_boss/
    │   ├── ranked/
    │   ├── settings/
    │   └── postmatch/
    └── diagnostics/              # DiagnosticsSnapshot (preserves window.bbM8), FrameMetrics, Recovery
```

### 3.2 Client Architecture Diagram

```mermaid
flowchart TD
  App["application/ (Bootstrap & Router)"]
  Feat["features/* (Lobby, Garage, Rooms, PvE, Shop, Guild, Mail)"]
  GP["gameplay/ (CombatState, BattleInput, Spectator)"]
  Ren["rendering/ (SpriteBatchRenderer, BattleRenderer, RoboHud)"]
  Aud["audio/ (BattleAudio, MenuAudio)"]
  Res["resources/ (Unified AssetRegistry, Sha256Verifier, RuffleHost)"]
  Net["network/ (ConnectionClient + Feature Plugins)"]
  Core["core/ (EventBus, Store, Clock, Math)"]
  Diag["diagnostics/ (window.bbM8, Recovery)"]

  App --> Feat
  App --> Ren
  App --> Net
  App --> Res
  App --> Diag
  Feat --> Core
  Feat --> Net
  Feat --> Res
  GP --> Core
  GP --> Net
  Ren -->|"read-only CombatState"| GP
  Ren --> Res
  Aud -->|"read-only events"| GP
  Aud --> Res
  Net --> Core
  Diag --> GP
  Diag --> Ren
  Diag --> Net
```

#### Client Dependency Rules
- **No cross-feature circular imports**: `features/profile` and `features/leaderboard` communicate via `application/` navigation events or shared `core/` helpers, eliminating the current `m81_profile` ↔ `m84_profile` ↔ `m82_leaderboard` cycle.
- **Composable `ConnectionClient`**: Instead of 9 subclasses (`LobbyConnection` → ... → `M81337Connection`), `ConnectionClient` accepts an array of protocol handlers (`RoomHandler`, `CombatHandler`, `MetaHandler`, `PveHandler`, `MailHandler`, `WorldBossHandler`, `EconomyHandler`, `SharedRoomsHandler`) registered on a dispatch table by `packet.type` / `msgId`.
- **Unified `AssetRegistry`**: `resources/` loads `m81314_assets_catalog.json`, `m81331_locale_catalog.json`, and skin catalogs **once**, sharing parsed objects between the outside-battle UI and `BattleAssets`.

---

## 4. Headless Simulation & Multi-Agent RL Readiness

Because `server/bangbang/engine/` + `gameplay/` + `ai/` have zero dependencies on sockets, threads, or SQLite, the exact same deterministic combat engine can run in two modes:

```mermaid
flowchart LR
  subgraph Online["Live Server Mode (50 Hz Real-Time)"]
    NetIn["Network Input C501/C503/C510"] --> Coord["MatchCoordinator"]
    Coord --> World1["SimulationWorld (Real-Time Clock)"]
    World1 --> Persist["Async CheckpointWriter -> SQLite"]
    World1 --> NetOut["Mailbox -> WebSocket Fanout"]
  end

  subgraph Headless["Headless / Multi-Agent RL Mode (>1,000 Hz)"]
    Gym["RL Trainer / Eval Harness"] -->|"reset(seed, config) / step(actions, 20ms)"| RLAdapter["BangBangMultiAgentEnv (ai/rl_adapter/)"]
    RLAdapter --> World2["SimulationWorld (Stepped Virtual Clock)"]
    World2 -->|"State + Rewards + Events"| RLAdapter
  end
```

- **Determinism guarantees**: Fixed `20ms` virtual clock ticks (`SimulationClock`), `Decimal` combat math, explicit `random.Random(seed)` passed into `SimulationWorld`, and no hidden global `storage.profile_id()` or `time.time()` calls inside `engine/`.
- **Multi-Agent 5v5**: Each of the 10 tank slots maps to an `agent_id`; human and bot inputs use the exact same `Actor.handle_command(cmd)` entrypoint so RL policies can play against `legacy`, `elite_v1`, or self-play checkpoints identically to live matches.
