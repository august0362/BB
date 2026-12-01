# BangBang HTML5 Offline — Dependency & Coupling Analysis

This report separates **Verified Problems** (directly confirmed by AST parsing, import-graph Tarjan SCC analysis, and source-code inspection) from **Suspected Problems** (hypotheses inferred from code structure that require browser/multi-room runtime profiling to confirm).

---

## Part I — Verified Architectural & Dependency Problems

### 1. Circular Dependencies

#### 1.1 Backend: 159-Module Lazy-Import SCC (`server/*.py`)
- **Top-level imports**: `0` cycles (`[]`), because developers systematically deferred imports inside functions/methods to avoid `ImportError` at startup.
- **Combined (top-level + function-local) imports**: Tarjan strongly-connected-component analysis finds **1 giant 159-module SCC** (67.4% of all 236 Python files) and **138 direct bidirectional import pairs**.
- **Hub**: `server/battle_runtime.py` has **fan-in = 112** and **fan-out = 126**.
  - `battle_runtime.py` (`tank_action_classes()`, lines 41–165) lazy-imports all 91 `*_actions.py` tank modules; almost every `*_actions.py` top-level-imports `Actor` from `battle_runtime.py`.
  - `battle_runtime.py` lazy-imports `bot_ai.py`, `pk_rules.py`, `base_mode.py`, `escort_mode.py`, `death_mode.py`, `occupy_rules.py`, `pve_rules.py`, `world_boss_mode.py`, `guild_combat.py`, `map_objects.py`, and `crystal_combat.py`, while each of those imports `battle_runtime.py` (either `BattleArena`, `Actor`, or `DIRECTIONS`).
  - `battle_persistence.py` imports `battle_runtime.BattleArena` inside `restore_arena()` (`line 149`) and `kakashi_actions`, `noel_actions`, `pve_npc`, `world_boss_mode`, `base_mode` dynamically, while `sixcube_server.py` and `multiplayer_battle.py` import both.

```mermaid
flowchart TD
  BR["battle_runtime.py (1,779 LOC, fan_in=112, fan_out=126)"]
  TA["91 Tank Action Files (*_actions.py)"]
  BOT["bot_ai.py + bot_elite.py + bot_teamwork.py"]
  MODES["pk_rules, base_mode, escort_mode, death_mode, pve_rules, world_boss_mode"]
  PERSIST["battle_persistence.py"]
  EXT["guild_combat.py, map_objects.py, crystal_combat.py"]

  BR -->|"lazy tank_action_classes()"| TA
  TA -->|"top-level Actor"| BR
  BR -->|"lazy tick()"| BOT
  BOT -->|"top-level DIRECTIONS / helpers"| BR
  BR -->|"lazy mode hooks"| MODES
  MODES -->|"top-level / lazy"| BR
  BR -->|"lazy update() / _event()"| EXT
  EXT -->|"Actor / BattleArena"| BR
  PERSIST -->|"lazy restore_arena()"| BR
  PERSIST -->|"lazy NPC classes"| TA
```

**Why this matters**: Any single-file refactor inside the 159-module SCC risks breaking indirect callers; unit testing a tank or mode in isolation is nearly impossible without booting the entire combat subsystem.

#### 1.2 Frontend: 3-Module ES Import Cycle (`www/html5/`)
Verified via static ES `import` graph analysis:
- `www/html5/m81_profile.js:1` imports `renderNativePublicProfile` from `./m84_profile.js`.
- `www/html5/m84_profile.js:3` imports `openPublicGuild, openPublicTeam` from `./m82_leaderboard.js`.
- `www/html5/m82_leaderboard.js:9` imports `renderLeaderboard` from `./m81_profile.js`.

---

### 2. Deep Inheritance Chains

#### 2.1 Frontend 9-Level Connection Hierarchy
Each milestone appended a new subclass rather than composing feature handlers onto a core transport client:

```mermaid
classDiagram
  class LobbyConnection {
    +net.js (369 LOC)
    +AUTH, GATE, CHAT channels
  }
  class M3Connection {
    +m3.js (361 LOC)
    +Rooms, selection, bot setup
  }
  class M4Connection {
    +m4.js (155 LOC)
    +CombatState + inputs
  }
  class M8Connection {
    +m8_connection.js
    +Garage, crystals, inventory
  }
  class M81314Connection {
    +m81314_connection.js
    +PvE rooms & companions
  }
  class M81329Connection {
    +m81329_connection.js
    +Offline mail C60000
  }
  class M81330Connection {
    +m81330_connection.js
    +World Boss C60002
  }
  class M81332Connection {
    +m81332_economy_connection.js
    +Economy C60004
  }
  class M81337Connection {
    +m81337_connection.js (106 LOC)
    +Shared rooms C60006
  }

  LobbyConnection <|-- M3Connection
  M3Connection <|-- M4Connection
  M4Connection <|-- M8Connection
  M8Connection <|-- M81314Connection
  M81314Connection <|-- M81329Connection
  M81329Connection <|-- M81330Connection
  M81330Connection <|-- M81332Connection
  M81332Connection <|-- M81337Connection
```

- Every subclass overrides `emptyState()`, `snapshot()` / `withOutside()`, `connect()`, and `receive()` while calling `super.*`, tightly coupling 9 milestones of protocol state into a single mutable `this.state` object.

#### 2.2 Frontend 4-Level Asset Loader Hierarchy & Backend Actor Hierarchy
- **Asset Loader**: `BattleAssets` (`battle_assets.js`) → `M6Assets` (`m6_assets.js`) → `M7Assets` (`m7_assets.js`) → `M8BattleAssets` (`m8_assets.js`).
- **Backend Actor**: `Actor` (`battle_runtime.py`) → 91 `*_actions.py` tank subclasses + `PveNpc` (`pve_npc.py`) + `WorldBossNpc` (`world_boss_mode.py`) + `BaseRobot` (`base_mode.py`) + `KakashiWood` (`kakashi_actions.py`) + `NoelBox` (`noel_actions.py`).

---

### 3. God Classes and Oversized Modules

| Module | LOC | Fan-In | Fan-Out | Mixed Responsibilities |
|---|---:|---:|---:|---|
| `server/sixcube_server.py` | 1,931 | 1 | 41 | TCP framing, AUTH/GATE/CHAT routing, solo game loop, checkpointing, PvE/WorldBoss/Room entry, wire serializers |
| `server/battle_runtime.py` | 1,779 | 112 | 126 | `BattleArena` world state, heap scheduler, `Actor` base class, projectile physics, dash/move validation, buff lifecycle, tank registry |
| `server/bot_ai.py` | 1,128 | 57 | 45 | `Navigation` (24px A* + flood-fill + obstacle invalidation), mode tactics, legacy tank decisions |
| `server/bot_elite.py` | 1,125 | 1 | 7 | ProV3 targeting, kiting, skill execution, cooldown evaluation |
| `server/bot_teamwork.py` | 1,073 | 1 | 8 | ProV3 team coordination, objective priorities |
| `server/multiplayer_rooms.py` | 1,035 | 1 | 0 | `RoomHub` seats, invites, code lookup, ranked matchmaking queue, validation |
| `server/multiplayer_battle.py` | 914 | 1 | 12 | `BattleService` worker thread, multi-room tick loop, SQLite persistence, mailbox fanout, clock rebasing, navigation seed cache |
| `www/html5/battle_view.js` | 1,263 | 1 | 35 | RAF loop, camera, input ticking, audio sampling, WebGL + 2D drawing, HUD updates, result/recovery handling, diagnostics |
| `www/html5/combat_state.js` | 1,148 | 12 | 1 | Packet reducer, interpolation, projectile prediction, buff/cooldown math, server clock sync |
| `www/html5/m7_robo_hud.js` | 964 | 2 | 8 | Robo HUD DOM layout, portraits, skill bars, announcements, tooltips |
| `www/html5/m81314_companions.js` | 897 | 1 | 7 | Companion UI, protocol state, tooltips, upgrades |
| `www/html5/m8_crystals.js` | 880 | 0 | 10 | Crystal boards, synthesis, shop, sell modals |
| `www/html5/m8_ui.js` | 538 | 1 | 23 | Global shell layout, resize scaling, screen router, audio, legacy/new flow bridge |

---

### 4. Shared Mutable State

Verified module-level mutable state and global registries:
- **`server/sixcube_server.py`**: `GATE_TEMPLATES` (`list[bytes]`), `TANKS_DB` (`dict[str, dict]`).
- **`server/characters.py`**: `_sessions`, `_locks`, `_guard` (`threading.Lock()`).
- **`server/multiplayer_rooms.py`**: global `HUB = RoomHub()` singleton (`_peers`, `_rooms`, `_membership`, `_invites`, `_queue`).
- **`server/multiplayer_battle.py`**: global `service = BattleService()` singleton (`matches`, `membership`, `_commands`, `_mailboxes`, `_statuses`) and module-level `_NAVIGATION` (`OrderedDict`) + `_NAVIGATION_GUARD`.
- **`server/guild_protocol.py` & `server/offline_mail.py`**: `_peers` / `_subscribers` global dicts guarded by `threading.Lock()`.
- **`server/storage.py`**: `_profile = ContextVar('bangbang_profile', default=30000791)` — ambient profile context passed implicitly instead of explicit `profile_id` arguments.
- **`server/cpp_backend.py`**: `_initialized`, `_library`, `_loaded_library`, `_checkpoint_module`, `_mode`, `_status`.
- **`server/borrowed_e.py` & `server/skin_effects.py`**: `MEMORY`, `_maps`.
- **Frontend**: `window.bbM2`..`window.bbM8` diagnostic globals in `app.js`, mutable `this.state` shared across 9 `Connection` subclasses, and `M8UIAssets.resources` / `M6Assets.images` maps.

**Risk**: Ambient global state (`storage.profile_id()`, `HUB`, `service`, `TANKS_DB`) prevents running two independent simulated worlds side by side in the same process (blocking parallel RL environments or clean multi-instance testing).

---

### 5. Duplicated Responsibilities

1. **Duplicate Catalog Loading (`m8_assets.js` vs `m6_assets.js`)**: Both `M8UIAssets.load()` and `M6Assets.loadCatalog()` independently fetch, decode, and verify `m81314_assets_catalog.json` (60.44 MB), `m81331_locale_catalog.json` (5.97 MB), `m81319_tanks_catalog.json`, `m81333_skins_catalog.json`, `m81334_skins_catalog.json`, and `m81335_skins_catalog.json`.
2. **Duplicate Battle Loop & Checkpointing (`sixcube_server.py` vs `multiplayer_battle.py`)**: Solo matches tick and checkpoint inside `sixcube_server._client_handler`, while shared matches tick and checkpoint inside `BattleService._run()` — duplicating settlement (`S1708`), ranked updates, and `entry_packets` / `resume_packets` wiring.
3. **Dual UI Shells (`www/html5/index.html` + `app.js` vs `m8_ui.js`)**: `app.js` maintains legacy DOM rendering (`renderTanks`, `renderPlay`) alongside `M8UI` (`#m8-shell`), only bypassing legacy DOM once `outsideUI` is assigned (`app.js:180`).
4. **Duplicate PNG Assets Across Milestones**: Static hash audit found **90 duplicate asset groups (`>= 50 KB`)** totaling **43.10 MB** wasted across `assets_m5`, `assets_m6`, `assets_m89`, `assets_m811`, `assets_m83`, and `assets/m81314`.
5. **Tank & Bot Boilerplate**: 93 `*_actions.py` files (21,404 LOC) and 20 `bot_ai01..20.py` files (2,696 LOC) repeat similar projectile, dash, cooldown, and target-filtering patterns.

---

### 6. Infrastructure Dependencies Inside Game Logic & Hidden Coupling

| Gameplay / AI Module | Infrastructure Dependency | Evidence |
|---|---|---|
| `battle_levels.py`, `battle_map.py`, `combat_data.py`, `combat_geometry.py` | Imports `storage` (SQLite + `ContextVar`) | Direct `storage.setting()` / `storage.database_path()` / `storage.template_rows()` calls |
| `bot_loadouts.py`, `bot_setup.py` | Imports `storage` | Reads/writes SQLite settings inside loadout/setup logic |
| `pve_progress.py`, `pve_stamina.py`, `world_boss_store.py` | Imports `storage` | Mixes gameplay unlock/stamina/reward rules with raw SQL statements |
| `display_locale.py` | Reads `www/html5/m81331_locale_catalog.json` | Backend Python module reads a frontend web asset file directly from disk |
| `bot_cosmetics.py`, `pve_balance.py`, `world_boss_data.py` | `pathlib` file I/O | Reads JSON config files relative to module path at import/runtime |
| `BattleView.frame()` (`battle_view.js`) | DOM + Audio + Input + Diagnostics | Rendering loop calls `this.input.tick(now)`, `this.audio.sample()`, and mutates DOM badges/bars (`drawHud`) |

---

### 7. Hardcoded Resource Paths & Legacy Milestone Naming

- **Milestone-prefixed filenames**: **152 of 175 JS files (86.9%)** carry milestone prefixes (`m3.js`, `m4.js`, `m6_*`, `m7_*`, `m71_*`, `m72_*`, `m8_*`, `m81_*`..`m81345_*`), encoding historical delivery order rather than domain ownership.
- **Hardcoded paths in JS**:
  - `m82_swf_player.js:39` hardcodes a regex allowlist `/^\/html5\/(?:assets_m82\/movies|assets_m83\/portrait\/movies|assets_m84\/panels\/movies|assets\/m81314(?:_presentation)?\/native_movies)\/[a-f0-9]{64}\.swf$/`.
  - `m81318_crystal_art.js:25` hardcodes `/html5/assets_m81318/crystals/...`.
  - `m85_settings_assets.js` hardcodes 26 `/html5/assets_m85/settings/...` paths.
  - `m7_assets.js:18,48` hardcodes `/rez/zh_CN/sound/death/hitbody.mp3`.
- **Hardcoded paths in Python**: `portable_launcher.py` (`data/bangbang.sqlite3`, `data/admin_buff.key`, `ready.json`), `server_logging.py` (`data/packet_log/diagnostic.log`), `storage_import.py` (`www/rez/zh_CN/map/d03c0100380b46ebc410489a4b7388a6.map`), `display_locale.py` (`m81331_locale_catalog.json`), `normal_shop.py` (`normal_shop_catalog.json`).

---

## Part II — Suspected Problems (Unverified / Require Profiling)

1. **V8 Garbage Collection Pressure in `BattleView.frame()`**: `battle_view.js:372-460` creates multiple temporary arrays, `Set`s, template strings (`${actor.objectId}:${actor.lifeEpoch}`), and spread objects (`{...position}`) on every 60–144 Hz animation frame. Suspected to cause periodic GC micro-stutters during intense 5v5 teamfights. *(Not measured in headless environment; requires Chrome DevTools heap/allocation profiling.)*
2. **WebGL Context Pressure Under Long Multi-Match Sessions**: Although `m82_swf_player.js` calls `WEBGL_lose_context` when destroying menu Ruffle players, rapid switching between Lobby/Garage/Shop/Battle could still trigger context eviction on low-VRAM GPUs. *(Suspected; requires multi-match browser soak test.)*
3. **Python GIL & Single-Worker Saturation Beyond 2 Concurrent 5v5 Rooms**: Because `BattleService._run()` ticks all shared rooms sequentially on one Python thread and commits synchronously to SQLite before fanout, running 3+ concurrent 5v5 rooms with ProV3 bots is suspected to exceed the 20ms tick budget regularly. *(Extrapolated from single-room 5v5 benchmark; multi-room concurrent load test not yet executed.)*
4. **Cross-Tank Interaction Edge Cases (91 Tanks + Borrowed-E)**: Because 91 `*_actions.py` subclasses share mutable `Actor` attributes and `kakashi_borrowing.py`/`borrowed_e.py` dynamically rebind skill handlers, untested combinations across all $91 \times 91$ pairs may harbor subtle state-leak or checkpoint-desync bugs.
5. **Slow-Client Mailbox Resync Storms**: In `multiplayer_battle.py:749-750`, if a client's `Mailbox.byte_count` exceeds `QUEUE_BYTES` (4 MiB), the worker sets `mail.resync = True` and regenerates full `_snapshot_packets()` on the worker thread, which could briefly stall ticks for other rooms on the same worker.
