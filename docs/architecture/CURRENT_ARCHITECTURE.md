# BangBang HTML5 Offline — Current Architecture

**Scope**: As-is architecture of `BangBang_Offline-main` after M0 discovery (236 Python modules / 56,168 LOC, 7 native C++ files, 175 HTML5 JS modules / 30,112 LOC, 34 CSS files, 48 JSON asset catalogs totaling 153.36 MB, 5 Admin UI files, and SQLite WAL database `data/bangbang.sqlite3`).

---

## 1. System Overview

BangBang Offline is a **server-authoritative, single-host (or local-network-capable) client-server game platform** originally reconstructed around the Sixcube binary Flash protocol (`AUTH` / `GATE` / `CHAT`), now running an HTML5/WebGL browser client in front of a Python backend with two C++ acceleration libraries (`bb_geometry.dll` and `_bb_checkpoint.pyd`).

Key architectural characteristic: **two-hop transport on the backend**. The browser speaks HTTP/1.1 + binary WebSocket to `server/app.py` + `server/html5_bridge.py`, which opens loopback TCP sockets (`127.0.0.1:49119` or dynamic `--native-port`) to `server/sixcube_server.py`.

```mermaid
flowchart LR
  subgraph Browser["Browser Client (www/html5 + www/admin)"]
    UI["M8UI + Legacy DOM (app.js, m8_ui.js)"]
    Conn["9-Level Connection Stack (net.js -> m81337_connection.js)"]
    Render["BattleView + SpriteSurface WebGL/Canvas2D (battle_view.js, sprite_surface.js)"]
    Ruffle["Ruffle 0.7.1 WASM Menu Movies (m82_swf_player.js)"]
    AdminUI["Admin Buff UI (www/admin/)"]
  end

  subgraph Backend["Python 3.13.15 Portable Process (server/)"]
    HTTP["ThreadingHTTPServer + Handler (app.py)"]
    Bridge["WebSocket Relay + SessionLease + NativeGuard (html5_bridge.py)"]
    Sixcube["Sixcube TCP Server (sixcube_server.py)"]
    ArenaSolo["Solo BattleArena (battle_runtime.py)"]
    Rooms["RoomHub (multiplayer_rooms.py)"]
    MPBattle["BattleService Worker Thread (multiplayer_battle.py)"]
    Services["Domain Services (auth_store, characters, inventory, normal_shop, guilds, offline_mail, world_boss_store, ranked_matches)"]
    AI["Bot AI + A* Navigation (bot_ai.py, bot_elite.py, bot_ai01..20.py)"]
    Cpp["C++ Native Bridge (cpp_backend.py)"]
    Storage["SQLite Persistence (storage.py, battle_persistence.py)"]
  end

  subgraph Native["Native Binaries & Storage"]
    DLL["bb_geometry.dll + _bb_checkpoint.pyd"]
    DB["SQLite WAL (data/bangbang.sqlite3)"]
  end

  UI --> Conn
  Conn -->|"Binary WS /html5/ws?role=AUTH|GATE|CHAT"| HTTP
  UI -->|"HTTP POST /api/login, /api/bots/*, GET /capi/*"| HTTP
  AdminUI -->|"HTTP GET/POST /api/admin/*"| HTTP
  HTTP --> Bridge
  HTTP --> Services
  Bridge -->|"Loopback TCP :49119"| Sixcube
  Sixcube --> ArenaSolo
  Sixcube --> Rooms
  Sixcube -->|"MultiplayerGate"| MPBattle
  Sixcube --> Services
  ArenaSolo --> AI
  MPBattle --> ArenaSolo
  ArenaSolo --> Cpp
  MPBattle --> Storage
  Sixcube --> Storage
  Services --> Storage
  Cpp --> DLL
  Storage --> DB
```

---

## 2. Application Bootstrap

### 2.1 Backend Startup Flow
1. **`Choi_Ngay.bat`**: Invokes bundled portable Python (`runtime/python/python.exe -I -B -X utf8 server/portable_launcher.py %*`).
2. **`server/portable_launcher.py`**:
   - Verifies Windows 64-bit + Python `3.13.15` and database existence (`data/bangbang.sqlite3`).
   - Supports `--check` mode (runs `PRAGMA quick_check`, verifies `cpp_backend.initialize()`, prints JSON health).
   - Acquires an OS-level non-blocking file lock via `msvcrt.locking` on `runtime/state/server.lock` (`project_lock()`). If a second instance starts while the server is alive and `/health` matches `instance` UUID, it simply re-opens browser tabs and exits.
   - Picks free loopback ports starting from `19083` (HTTP) and `49119` (Sixcube TCP) via `available_port()`.
   - Spawns a readiness poller (`when_ready`) that probes `GET /health` and launches `webbrowser.open()` for `/html5/` and `/admin/buff/`.
   - Sets `sys.argv` with `--bind 127.0.0.1 --html5-local --enable-admin-buff` and calls `app.main()`.
3. **`server/app.py` (`main()`)**:
   - Configures logging (`server_logging.configure`, default `WARNING`, optional `DEBUG` diagnostic packet logs).
   - Initializes C++ accelerators (`cpp_backend.initialize()`), which verify SHA-256 hashes against `server/native/build_manifest.json` and run startup FP/graph self-tests.
   - Ensures schema & domain tables via `storage_import.initialize()`, `characters.initialize()`, `guilds.initialize()`, `offline_mail.initialize()`, and `world_boss_store.initialize()`.
   - Generates or loads the 256-bit loopback admin key (`data/admin_buff.key`) via `admin_buff.enable()`.
   - Starts `sixcube_server.start_sixcube(bind="127.0.0.1")` on a background daemon thread (loading `GATE_TEMPLATES` from SQLite `lobby_frames`, preloading 9 `client_*` XML template tables via `combat_data.preload()`, preloading `skin_effects`, and caching Map 101 walls).
   - Starts `ThreadingHTTPServer` (`Server.serve_forever()`).

### 2.2 Frontend Startup Flow
1. **`www/html5/index.html`**:
   - Loads **26 CSS stylesheets** (`style.css`, `battle.css`, `m7_*`, `m8_*`, `m81_*`..`m81345_*`) and defines a **175-entry `<script type="importmap">`** pinning `?v=m81345-...` query strings.
   - Contains the legacy M2–M7 HTML shell (`#login-form`, `#hall-panel`, `#room-panel`, `#battle-panel`, `#tank-list`, `.diagnostics`) which is hidden/overlaid when `M8UI` mounts into `#m8-shell`, except `#battle-panel`, which `app.js` moves directly onto `document.body` (`document.body.append(byId('battle-panel'))`).
2. **`www/html5/app.js`**:
   - Instantiates `M81337Connection` (the top of the 9-level connection class hierarchy), `M8BattleAssets`, `BattleView`, and `M8UI`.
   - `M8UI` (`www/html5/m8_ui.js`) starts `M8UIAssets.load()` (`m8_assets.js`), fetching ~29 JSON catalogs sequentially/in batches before building the lobby UI.
   - `app.js` also fetches `tank_catalog.json` + `m3_asset_catalog.json`, registers diagnostics snapshots (`window.bbM2`..`window.bbM8`), and calls `client.restore()` to check `/api/session` for an existing `bb_web_session` cookie.

---

## 3. Client-Server Communication

BangBang uses **three communication planes**:

1. **HTTP/1.1 REST & Static Assets (`server/app.py`)**:
   - **Web Auth & Bot Setup**: `POST /api/login`, `POST /api/session`, `POST /api/logout`, `POST /api/bots/get`, `POST /api/bots/save`.
   - **Legacy /capi Queries**: `GET /capi/*`, `/goodsshopquery.php`, plus routes in `guild_protocol.HTTP_ROUTES` and `character_info.HTTP_ROUTES` (e.g., `crankquery.php`, `observechar.php`, `cguildlist.php`), handled by `capi.handle()`.
   - **Admin Buff API**: `GET/POST /api/admin/*` (`admin_buff.py`), restricted to loopback IPs, same-origin, unlocked via `admin_buff.key` + `bb_admin_session` cookie + `X-CSRF-Token`.
   - **Health & Static**: `GET /health`, static files under `www/` with gzip compression and `ETag` / `304` support.

2. **WebSocket-to-TCP Binary Relay (`server/html5_bridge.py` + `www/html5/net.js`)**:
   - Browser `NativeChannel` opens **3 simultaneous WebSockets** to `/html5/ws?role=AUTH`, `?role=GATE`, and `?role=CHAT`.
   - `handle_websocket()` validates `bb_web_session` via `SessionLease`, enforces `_same_origin()`, upgrades to RFC 6455 binary WebSocket, opens a dedicated TCP socket to `TCP_DESTINATION` (`127.0.0.1:49119` or `--native-port`), and spawns a `from_native` reader thread.
   - **Sixcube Wire Framing** (`www/html5/sixcube.js`, `sixcube_server.py:_frame`):
     - Server sends `00 00` (`initNet`) immediately upon TCP connect.
     - Every subsequent frame is `[u16 length][u16 msg_id][u32 seq/reserved][payload]`, little-endian (`<HHI`).
   - `NativeGuard` inspects every client-to-server frame against `ALLOWED_MESSAGES[role]` (`AUTH`: `{51, 52}`, `GATE`: ~70 combat/room/economy IDs, `CHAT`: `{54, 60}`) and validates binary schemas and `M8_MESSAGES` JSON lengths before forwarding bytes to TCP.

3. **JSON-over-Sixcube Extension Channels**:
   - Newer features tunnel versioned JSON inside binary Sixcube frames (`<H` byte length + UTF-8 JSON):
     - `C60000 / S60001`: Offline mail (`offline_mail.py`)
     - `C60002 / S60003`: World Boss metadata (`world_boss_store.py`)
     - `C60004 / S60005`: Economy / item selling (`economy_actions.py`)
     - `C60006 / S60007`: Multiplayer rooms & matchmaking (`multiplayer_rooms.py`, `multiplayer_gate.py`)
     - `C60008 / S60009`: Normal shop (`normal_shop.py`)

---

## 4. Authentication and Session Lifecycle

- **Password & Account Creation (`server/auth_store.py`)**:
  - `Store.login(username, password)` enforces `3..32` chars and `>= 6` char password (except test account `"1"`). Unknown usernames auto-register with a random 8-byte hex salt + `SHA-256(salt + password)` stored in `users`.
  - `_mint()` inserts both a `token` (for Sixcube `AUTH`/`GATE` login) and a `cookie` (for `bb_web_session` HttpOnly cookie) into `sessions` with a 300s initial TTL (extended to 3,600s by cookie checks).
- **Cross-Layer Identity Binding**:
  - WebSocket `AUTH`: `NativeGuard` ensures the username in `C51` matches `lease.username` and the token belongs to the same user before `characters.login()` returns `S901` (`auth_ok`) + `S910` (server list).
  - WebSocket `GATE`: `NativeGuard` ensures `C54` (`EnterWorld`) and `C165` (`WorldEnter`) bind the exact `profile_id` owned by `lease.username` in `characters` table. `sixcube_server._client_handler` acquires an in-memory per-account `account_lock` (`characters.lock_for(profile_id)`) so only one active `GATE` owner controls a character's world state at a time.
  - Periodic revalidation: `SessionLease.active()` checks `sessions` expiry in SQLite every `SESSION_CHECK_INTERVAL = 5.0` seconds (cached between frames).

---

## 5. Match Lifecycle

The client state machine (`state.play.phase` in `m3.js` / `m8_flow_state.js`) is strictly driven by server packets — the browser never advances phases locally on timers.

```mermaid
stateDiagram-v2
  [*] --> lobby: "GATE C165 + S1016/S1150 sync"
  lobby --> room: "C600/C601 or C60006 join/create -> S1700"
  lobby --> loading: "C304/C350 solo PvE or World Boss -> S1705"
  room --> selecting: "C602 start match -> S1721"
  selecting --> selecting: "C215 select tank -> S1711 + S1727"
  selecting --> loading: "C614 confirm or timer -> S1728 + S1705"
  selecting --> lobby: "C611/C509 cancel -> S1017"
  loading --> scene: "C605 progress + C552 enter -> S1709 + entry_packets"
  scene --> result: "PK/PvE/Boss end -> S1708 / S1951"
  result --> lobby: "C509/C512/C613 exit -> S1707 + S1017"
  scene --> lobby: "Surrender C509/C512 -> S1707 + S1017"
```

- **Solo PvP / Practice / PvE / World Boss**: Managed directly inside the `GATE` thread (`sixcube_server._client_handler`).
- **Multiplayer PvP / Ranked (`multiplayer_rooms.py` + `multiplayer_gate.py` + `multiplayer_battle.py`)**:
  - `RoomHub` (`HUB`) manages 6-digit room codes, seats (1–10), ready states, bot slots, invitations, and ranked solo-queue reservations (`RANK_SOLO_SECONDS = 5`).
  - When selection finishes, `MultiplayerGate` calls `BattleService.start()`, which builds a single shared `BattleArena`, freezes all human/bot builds, and opens a loading barrier (`LOADING_TIMEOUT = 20.0s`) until all connected humans send `C552`.

---

## 6. Game Loop

### 6.1 Solo Loop (`server/sixcube_server.py`)
- Each client socket runs on a dedicated thread (`_client_handler`). Outside battle, `conn.settimeout(0.5)`. Upon battle entry (`C552`), `conn.settimeout(0.02)` (50 Hz cadence).
- Every iteration: `tick_actions()` polls `multiplayer_gate` (if shared), `sync_world_boss()`, `selection_deadline`, `mail_inbox`, `guild_inbox`, and calls `battle["actions"].tick()`.
- After our recent streamlining fix, `checkpoint()` runs on `tick_actions()` only when `packets` is non-empty and (`finished` or `>= 0.5s` elapsed), plus immediately on player input (`C501/C503/C510/C514`), exit, and disconnect.

### 6.2 Shared Multiplayer Loop (`server/multiplayer_battle.py`)
- `BattleService._run()` runs a **single worker thread** (`shared-battle`) at `TICK_SECONDS = 0.02` (50 Hz) for **all** active multiplayer rooms.
- Each 20ms cycle:
  1. Drains control commands from `_commands` (`Queue(maxsize=2048)`) up to a 4ms budget (max 31 commands).
  2. Iterates all active `Match` instances: advances `match.clock_ms` (pauses automatically if zero humans are connected), calls `match.arena.tick()`, drains `match.inputs` (`arena.handle_for()`), sets `match.dirty = True`.
  3. **Synchronous Barrier**: For all `dirty` matches, calls `self._persist_many(dirty)` (dumps arena checkpoint + `BEGIN IMMEDIATE` + writes `multiplayer_matches` & `worlds` + `db.commit()`) **before** calling `_publish_committed(match)` (`_fanout` to per-player `Mailbox` queues).
  4. `MultiplayerGate.poll()` on each player's `GATE` thread calls `service.drain_presented(profile)` to write already-serialized bytes to the socket.

### 6.3 Client Loop (`www/html5/battle_view.js`)
- `BattleView.frame(now)` runs via `requestAnimationFrame` (browser display refresh rate, typically 60–144 Hz).
- Every animation frame: updates spectator/camera, runs `input.tick(now)`, consumes combat events (`takeCombatEffects`), advances audio/shake, clears WebGL & 2D overlay canvases, draws map/effects/items/actors/NPCs/projectiles/links/overlays/minimap, and throttles full DOM HUD updates (`drawHud`) to every `80ms`.
- Non-battle DOM updates in `app.js` are batched every `80ms` during active scenes, while `M8UI.update()` renders `#m8-shell` panels on state transitions.

---

## 7. Combat Engine, Tank & Skill Systems

- **`BattleArena` & `Actor` (`server/battle_runtime.py`, 1,779 LOC)**:
  - Maintains `self.actors` (humans, bots, map objects, PvE NPCs, clones/summons), `self.pending` (a `heapq` priority queue of `(due_ms, serial, callback, args)`), `self.active_buffs`, `self.objects`, and `self.geometry` (`BattleMap`).
  - `arena.tick(now)` pops all due heap events `<= now`, runs `actor.update(now)` (speed sync, crystal regeneration, guild passives), ticks PK/PvE/World Boss mode rules, and updates `bot_attacks` AI.
  - `Actor.handle(mid, payload)` processes `C501` (24px grid walk step), `C503` (skill cast at slot `1=E, 2=Space, 4=Guild, 10=R`), `C510` (basic attack), and `C514` (auto-bullet / channel aim).
- **Exact Combat Math (`server/combat_math.py`)**:
  - Uses Python `decimal.Decimal` with `CTX = Context(prec=60, rounding=ROUND_HALF_UP)` and `quantize()` (`0.001`) for deterministic armor/penetration/shield/heal/damage calculations — floats are rejected by `D()`.
- **Map Geometry & Collision (`server/battle_map.py`, `server/combat_geometry.py`, `server/native/geometry.cpp`)**:
  - `BattleMap` caches static map walls/spawns from SQLite (`setting('battle_map_<id>')`), builds 192px broad-phase spatial bins (`_bullet_bins`, `_move_bins`), enforces the 24px grid `can_walk_to` / `walk_end` rule, and delegates slab rectangle contact tests to C++ `RectangleIndex` (`bb_geometry.dll`) when active.
- **Tank & Skill System (`server/*_actions.py`, 93 files / 21,404 LOC)**:
  - `tank_action_classes()` lazy-imports **91 tank classes** (e.g., `QuanVuActions`, `GundamActions`, `IronManActions`, `KakashiActions`, `TimeGoddessActions`), each subclassing `Actor` and overriding `cast()`, `on_bullet_hit()`, `on_dash_hit()`, `_event()`, and `on_death()`.
  - `kakashi_borrowing.py` + `borrowed_e.py` + `borrowed_e_rules.py` implement dynamic E-skill copying across tank classes.
- **Game Modes**: `pk_rules.py` (kills/respawns/timer), `base_mode.py` (turrets & base crystal), `escort_mode.py` (payload bomb escort), `death_mode.py` (rounds/collapse), `occupy_rules.py` (capture points), `cow_objectives.py` / `totem_objectives.py`, `pve_rules.py` + `pve_chapter1..8_9.py`, and `world_boss_mode.py`.

---

## 8. Bot AI

- **Navigation (`server/bot_ai.py`, `Navigation` class)**:
  - 24px grid A* pathfinder with LRU-cached edge clearance (`maxsize=60000`), nearest-walkable-cell probes (`maxsize=2048`), connected-component flood-fill (`reachable()`) to avoid exhaustive failed searches across sealed walls, and localized obstacle invalidation (`remove_obstacles()`).
  - For multiplayer rooms, `multiplayer_battle.prepare_navigation()` pre-computes `components`, `walk_cells`, and `neighbor_edges` once and caches up to 8 map seeds (`_NAVIGATION` OrderedDict).
- **Policies**:
  - **Legacy (`legacy`)**: Mode/role logic in `bot_ai.py` + 20 tank-specific split modules (`bot_ai01.py`..`bot_ai20.py`).
  - **ProV3 (`elite_v1`)**: Modular tactical pipeline across `bot_elite.py` (1,125 LOC), `bot_teamwork.py` (1,073 LOC), `bot_pro_navigation.py`, `bot_pro_hazards.py`, `bot_engagement.py`, `bot_execution.py`, and `bot_guild_ai.py` (supporting guild active/passive skills, hazard avoidance, focus-fire, and retreat).
  - **Loadouts & Scaling**: `bot_setup.py` + `bot_loadouts.py` + `bot_cosmetics.py` configure bot counts, levels (1–6), crystals, military rank, guild skills, and ranked ELO scaling.

---

## 9. Rendering Pipeline and Audio

- **Battle Canvas (`www/html5/sprite_surface.js` + `www/html5/battle_view.js`)**:
  - `SpriteSurface` creates a **WebGL 1** context (with `Canvas2D` fallback and `webglcontextlost`/`restored` recovery).
  - Uses an **immediate-mode textured quad pipeline**: every `drawTransformed()` call updates a 6-vertex `Float32Array(24)`, binds a texture (`gl.bindTexture`), sets `u_alpha` / `gl.blendFunc`, calls `gl.bufferSubData()`, and executes `gl.drawArrays(gl.TRIANGLES, 0, 6)`.
  - `NativeColorFilterRenderer` (`m72_sprite_filters.js`) captures grouped draw commands (`withColorMatrix`) to offscreen targets for status tints (freeze, stone, burn, etc.).
  - `BattleView` renders layers in Flash depth order: Map background → `map-base` effects → flags → `below-actors` effects & projectiles → portals → scene items → depth-sorted actors & NPCs → sky overlay → `above-actors` projectiles & effects → skill banners → link beams → targeting rings → Robo world floats.
  - A secondary 2D canvas (`#battle-overlay`) renders crisp non-Robo HP/shield bars, names, kill feed, and minimap; in Robo mode (`Map 19` and Robo HUD maps), `RoboHud` (`m7_robo_hud.js`) renders Flash-authentic DOM HUD overlays.
- **Menu SWF Playback (`www/html5/m82_swf_player.js`)**:
  - Uses pinned **Ruffle 0.7.1 WASM** (`vendor_m82/ruffle-0.7.1/`) strictly allowlisted to local menu/portrait/crystal/movie SWFs under `/html5/assets*/`, explicitly destroying WebGL contexts (`WEBGL_lose_context`) on menu transitions to prevent exhausting browser WebGL context limits.
- **Audio**: `NativeBattleAudio` (`m6_audio.js`) uses Web Audio API with distance/viewport culling and engine loop tracking; `M82MenuAudio` (`m82_menu_audio.js`) plays UI sounds.

---

## 10. Asset Loading

- **UI Catalogs (`M8UIAssets` in `www/html5/m8_assets.js`)**:
  - Fetches 19 base JSON catalogs via `fetch(..., {cache: 'no-store'})`, then sequentially loads and merges extension catalogs (`m81314_assets_catalog.json` 60.44 MB, `m81319_tanks_catalog.json`, `m812_halo_catalog.json`, `m81314_presentation_catalog.json`, `m81328_icons_catalog.json`, `m81330_worldboss_catalog.json`, `m81331_locale_catalog.json`, `m81333..m81338` skin/FX catalogs), verifying cross-catalog `sha256` pins.
- **Battle Catalogs & Runtime Verification (`M6Assets` → `M7Assets` → `M8BattleAssets`)**:
  - `M6Assets.loadCatalog()` independently fetches `m6_asset_catalog.json` (43.53 MB) and re-fetches/merges `m81314_assets_catalog.json` (60.44 MB), `m81331_locale_catalog.json` (5.97 MB), and skin/mode catalogs, computing `crypto.subtle.digest('SHA-256', bytes)` over the parsed payload.
  - `M6Assets.binary(asset)` fetches each PNG/WebP/MP3 with `?v=<sha256>` (`cache: 'force-cache'`) and verifies SHA-256 via Web Crypto before `Blob` decoding.
  - Decoded bitmaps are capped at **`maxDecodedBytes = 768 MiB`** (LRU evicted via `makeRoom()`, triggering `surface.releaseTexture()`), and `SpriteSurface.prepareTextures()` pre-uploads up to **`384 MiB`** of GPU textures during the loading screen in 4ms `requestAnimationFrame` batches.

---

## 11. Multiplayer Coordination & Database Persistence

- **SQLite Database (`server/storage.py`, `data/bangbang.sqlite3`)**:
  - WAL mode (`journal_mode=WAL`), `foreign_keys=ON`, `synchronous=NORMAL`, `busy_timeout=10000`, `cache_size=-16000`.
  - **125 tables**: **98 `client_*` static template tables** (imported from XML packs by `storage_import.py`) and **27 runtime tables** (`users`, `sessions`, `settings`, `worlds`, `garage`, `characters`, `guilds`, `guild_members`, `guild_teams`, `guild_applications`, `guild_invites`, `match_history`, `multiplayer_matches`, `rank_seasons`, `rank_entries`, `offline_mail_v1`, `offline_mail_send_v1`, `world_boss_rounds`, `world_boss_runs`, `world_boss_scores`, `world_boss_rewards`, `admin_account_*`, `lobby_frames`, `http_bootstrap`, `template_sources`).
  - Profile isolation uses a `ContextVar` (`_profile = ContextVar('bangbang_profile', default=30000791)`) with `with storage.for_profile(ident):` scoping personal settings (`inventory`, `crystal_profile`, `pve_progress`, etc.) and `garage` rows.
- **Arena Checkpoint Graph (`server/battle_persistence.py` + `server/native/checkpoint.cpp`)**:
  - `dump_arena()` serializes `BattleArena` (pending events, actors diffed against `_checkpoint_defaults`, active buffs, objects, PK state, bot brains, RNG state) into a **VERSION 1 reference-preserving JSON graph** (`root` + `nodes` array preserving shared dict identities `is` and `Decimal`/`Shield` types).
  - When `_bb_checkpoint.pyd` is loaded, graph construction runs in C++; `restore_arena()` decodes the graph and shifts all timestamps in `TIMES` by `now - data['at']` so offline elapsed time does not expire cooldowns/buffs.

---

## 12. End-to-End Flows (Sequence Diagrams)

### 12.1 Flow A: Login → Auth → Gate → Lobby Sync

```mermaid
sequenceDiagram
  participant Browser as "Browser (app.js + net.js)"
  participant HTTP as "HTTP Server (app.py)"
  participant AuthDB as "Store (auth_store.py + SQLite)"
  participant WS as "WS Bridge (html5_bridge.py)"
  participant TCP as "Sixcube TCP (sixcube_server.py)"

  Browser->>HTTP: "POST /api/login {username, password}"
  HTTP->>AuthDB: "Verify salted SHA-256, mint token & cookie"
  AuthDB-->>HTTP: "{loginToken, cookie}"
  HTTP-->>Browser: "200 OK + Set-Cookie: bb_web_session"

  Browser->>WS: "WS /html5/ws?role=AUTH (cookie)"
  WS->>TCP: "Connect TCP :49119 -> recv 00 00"
  Browser->>WS: "C52 (VersionCheck curVersion) + C51 (Login + token)"
  WS->>TCP: "NativeGuard validates account match -> forward"
  TCP->>AuthDB: "characters.login() consumes token"
  TCP-->>Browser: "S903 + S901 (AuthOk) + S906 (ServerList)"

  Browser->>WS: "WS /html5/ws?role=GATE + WS ?role=CHAT"
  Browser->>TCP: "GATE C52 -> C54 (Bind) -> C56 (Enter) -> C72 (Ready) -> C165 (Sync)"
  TCP-->>Browser: "S1005 CharData + S1100 Bags + S1150 Garage + S1724 Hall + Guild/Mail/Boss"
  Browser->>HTTP: "POST /api/bots/get + C60006 rooms status"
```

### 12.2 Flow B: Room Entry → Selection → Combat → Match Completion (Shared 5v5)

```mermaid
sequenceDiagram
  participant Client as "Browser Client"
  participant Gate as "MultiplayerGate (multiplayer_gate.py)"
  participant Hub as "RoomHub (multiplayer_rooms.py)"
  participant Worker as "BattleService (multiplayer_battle.py)"
  participant DB as "SQLite (bangbang.sqlite3)"

  Client->>Gate: "C60006 {action: create/join/ready}"
  Gate->>Hub: "HUB.create/join/set_ready"
  Hub-->>Gate: "Room snapshot + S1700 EnterRoomOk"
  Client->>Gate: "C602 Start -> Hub begins selection"
  Gate-->>Client: "S1721 Selection Roster + 60s countdown"
  Client->>Gate: "C215 SelectTank -> C614 Confirm"
  Gate->>Worker: "BattleService.start(room_id, states, bots)"
  Worker->>DB: "Persist initial Match row"
  Gate-->>Client: "S1728 Lock + S1705 StartGame (loading)"
  Client->>Gate: "Load JSON/PNG/WebP + C605 progress + C552 Enter"
  Gate->>Worker: "BattleService.entry(profile)"
  Worker->>DB: "Persist phase=battle"
  Worker-->>Client: "entry_packets + resume_packets"

  loop "Every 20ms (50 Hz) in BattleService._run"
    Client->>Gate: "C501 Move / C503 Skill / C510 Shoot"
    Gate->>Worker: "submit_input() -> match.inputs"
    Worker->>Worker: "arena.tick() + arena.handle_for() -> match.pending"
    Worker->>DB: "_persist_many(): dump_arena + BEGIN IMMEDIATE + commit"
    Worker-->>Client: "_publish_committed() -> Mailbox -> GATE socket"
  end

  Worker->>DB: "ranked_matches.settle_shared() + commit"
  Worker-->>Client: "S1708 Settlement + ranked update packets"
  Client->>Gate: "C613/C509 Exit -> S1707 + S1017 BackToMain"
```

### 12.3 Flow C: Disconnect & Reconnect / Arena Restore

```mermaid
sequenceDiagram
  participant Client as "Browser Client"
  participant Bridge as "html5_bridge.py"
  participant Gate as "sixcube_server / MultiplayerGate"
  participant Worker as "BattleService (shared) or Solo Checkpoint"
  participant DB as "SQLite (worlds / multiplayer_matches)"

  Client--xBridge: "WebSocket drops (tab refresh / network loss)"
  Bridge->>Gate: "Closes loopback TCP socket"
  alt "Shared Multiplayer Match"
    Gate->>Worker: "BattleService.disconnect(profile)"
    Worker->>Worker: "Stop actor motion, start 120s DISCONNECT_GRACE"
    Worker->>DB: "Commit stop_move + match state"
  else "Solo Match"
    Gate->>DB: "finally: checkpoint() saves worlds.arena JSON graph"
  end

  Client->>Bridge: "Reconnect: POST /api/session -> WS AUTH + GATE C52/C54/C56/C165"
  alt "Shared Match still active (<120s)"
    Gate->>Worker: "BattleService.bind(profile) + _rebase_clock()"
    Gate-->>Client: "S1700 Restore Room + S1705 StartGame"
    Client->>Gate: "C552 Enter"
    Gate->>Worker: "_snapshot_packets() -> full actor/buff/object state"
  else "Solo Match"
    Gate->>DB: "Load worlds.arena -> restore_arena() rebases TIMES by delta"
    Gate-->>Client: "S1700 + S1705 -> C552 -> entry_packets + resume_packets"
  end
```
