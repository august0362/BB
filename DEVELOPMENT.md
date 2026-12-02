# BangBang Development & Tank Extensibility Guide

This guide documents the current repository architecture, active design decisions, verification commands, and the tank development / 2D asset pipeline. Detailed call graphs live in [`graphify-out/GRAPH_REPORT.md`](graphify-out/GRAPH_REPORT.md); measured benchmarks live in `benchmarks/results/*.json`; compact operational rules live in [`.context/CONTEXT.md`](.context/CONTEXT.md).

---

## 1. Current Repository Architecture & Active Decisions

### 1.1 Workspace Layout
- `server/bangbang/` — Domain-organized modular monolith backend:
  - `application/`: centralized path resolution (`paths.py`), portable launchers, logging.
  - `engine/`: pure simulation loop (`battle_runtime.py`), combat math (`combat_math.py`), match rulesets (`ruleset.py`), headless MARL simulation (`headless.py`), geometry/collision/viewers.
  - `gameplay/`: 91 tank action modules (`tanks/`), Kakashi borrowing proxy (`tanks/borrowing/`), PvP/PvE/World Boss modes (`modes/`), maps, competitive overlays (`modifiers/`), data JSONs (`data/`).
  - `ai/`: legacy policies (`legacy_policy.py`), ProV3 elite AI (`elite/`), loadouts (`loadouts.py`), headless multi-agent RL adapter (`rl_adapter/`).
  - `persistence/`: SQLite WAL connection pool (`storage.py`), central roster policy (`roster_policy.py`), read-only template overlays (`template_repo.py`), async snapshots (`async_checkpoint.py`), arena serialization (`battle_persistence.py`).
  - `services/` & `network/`: HTTP server + `.json.gz`/ETag static handler (`http_server.py`), WebSocket relay, Sixcube binary server & legacy CAPI, rooms, shops, crystal/rank/mail/guild services.
  - `native/`: C++ accelerators (`bb_geometry.dll`/`.so`, `_bb_checkpoint.pyd`/`.abi3.so`, ABI 1) with deterministic Python fallbacks.
- `client/` — Vite + TypeScript/JS browser frontend (`client/src/` -> built into `client/dist/bundles/`):
  - `application/`, `core/`, `network/`, `gameplay/`, `rendering/` (`sprite_surface.js` WebGL 512-quad batcher + Canvas2D fallback), `resources/` (hash-pinned catalog loaders + `catalog_cache.ts`), `features/*`.
- `data/bangbang.sqlite3` — Immutable template + runtime SQLite WAL database (`98` `client_*` XML tables + runtime player/lobby tables). **Never mutate during tests.**
- `assets/` — Static runtime catalogs, sprites, SFX, and maps (`assets/html5/`, `assets/rez/`).
- `tools/balance/` — Strictly offline B/S/P balance calibration & Kaggle workflow scripts (never imported by production `server/` or `client/`).
- `tests/`, `benchmarks/`, `deployment/` — Regression, unit, Node, benchmark, and Incus/Nginx/systemd staging configs.

### 1.2 Active Architectural Decisions (Distilled from M1–M10)
1. **Modular Monolith & Thin Compatibility Shims:** Backend domain packages isolate concerns (`engine/` avoids importing `network/` or direct persistence writes); legacy `server/*.py` entrypoints and `/html5/`, `/api/`, `/rez/` public URLs are preserved.
2. **Authoritative 2D Server + 2D Canvas/WebGL Client:** Simulation runs in deterministic `Decimal`/integer tick space (20 ms / 50 Hz multiplayer step; zero-I/O `SimulationWorld` in `headless.py`); client uses `SpriteSurface` 512-quad WebGL batching with auto/low/high quality modes. No 3D runtime migration.
3. **RAM-First SQLite WAL + Async Checkpoints:** Thread-local WAL connection reuse (`storage.py`) pairs with background coalesced snapshot commits (`async_checkpoint.py`), reserving synchronous SQLite commits for match start, settlement, forfeit, disconnect, and shutdown.
4. **Static Asset Precompression & Hash-Pinned Catalog Integrity:** `.json.gz` sidecars + `ETag` `304` avoid runtime Python gzip spikes; `catalog_cache.ts` deduplicates fetches/SHA-256 verification. Never edit SHA-pinned baseline catalogs (`m6_asset_catalog.json`, `m81319_tanks_catalog.json`, `m8_garage_catalog.json`, `normal_shop_catalog.json` without recomputing `revision`).
5. **PvP/PvE Separation & Immutable Template Overlays:** Rulesets (`pvp_competitive` vs `pve_progression`) resolve once at match start (`ruleset.py`); runtime competitive additions layer cleanly in memory without writing back to `data/bangbang.sqlite3`.
6. **Centralized Reversible Roster Policy:** M10 Task 1 retires 10 tanks via [`roster_policy.py`](server/bangbang/persistence/roster_policy.py) and [`roster_policy.js`](client/src/gameplay/roster_policy.js) (`81` active / `91` total preserved for PvE/historical data). See [`docs/ROSTER_RETIREMENT.md`](docs/ROSTER_RETIREMENT.md).

### 1.3 Common Development & Verification Commands (Windows PowerShell)
- **Frontend build:** `npm --prefix client run build`
- **Targeted tests:** `pytest tests/test_m10_roster_retirement.py tests/test_m8_headless_rl.py tests/test_portable_launcher.py -p no:cacheprovider -q`
- **Client Node tests:** `node tests/test_m9_assets.mjs; node tests/test_m9_maps_client.mjs; node tests/test_m9_settings.mjs`
- **Full regression suite:** `python tests/regression_suite.py --mode verify` *(Note: `--skip-golden-hash` in `regression_suite.py:870` is currently a no-op; `run_golden_combat_suite()` always executes.)*
- **Precompress JSON catalogs:** `python tools/precompress_catalogs.py`
- **Refresh Graphify knowledge graph (no LLM calls):** `graphify update .` (and `graphify cluster-only . --no-label --no-viz` if report refresh is needed)

---

## 2. Tank Extensibility Audit & Current Workflow *(Verified vs. Proposed)*

> [!NOTE]
> Sections 2.1–2.5 document **currently verified codebase behavior**. Section 3 documents **proposed but unimplemented** extensibility enhancements and fixture specs (including `10000999`).

### 2.1 Registry, Templates & Discovery Touchpoints *(Verified)*
Adding a tank (`nTankId`) currently requires updates across multiple backend, template, AI, and client modules:

1. **SQLite / Template Tables (`data/bangbang.sqlite3` via [`storage.py`](server/bangbang/persistence/storage.py) & [`template_repo.py`](server/bangbang/persistence/template_repo.py)):**
   - `client_TankBaseTemplate_table` (`TankBaseTemplate_table.xml`): `91` rows (`10000001..10000115`). Key columns: **`nTankId`**, **`szName`**, **`nClassification`**, **`nSkill1..5`**, **`nBullet`**, **`nBulletFlag`**, **`szMicroHead`**. *(Note: there are NO `nId`, `nShowId`, or `szIconName` columns on `TankBaseTemplate`.)*
   - `client_TankUpTemplate_table`: `558` rows (`93` unique `nTankId` × 6 levels — `10000068` & `10000116` are orphan unreleased rows absent from `TankBaseTemplate`). Competitive PvP locks `COMPETITIVE_TANK_LEVEL = 6` via `ruleset.py`.
   - Supporting tables: `client_TankStrengthenTemplate_table`, `client_SkillTemplate_table` (`2,670` IDs), `client_BuffTemplate_table` (`5,059` IDs), `client_BulletExhibit_table` (`1,158` IDs), `client_TankExternalTemplate_table` (`1,368` appearance IDs), `client_CrystalTankRmdTemplate_table`, and `client_ItemTemplate_table` (`4,222` IDs).
   - **Overlay Limitation (`template_repo.py:14–20`):** `_OVERLAY_KEYS` currently injects in-memory overlays **only** for `GuildSkillTemplate_table.xml`, `SkillTemplate_table.xml`, `BuffTemplate_table.xml`, `SceneItem_Templet.xml`, and `PropsTemplate_table.xml`. It does **not** overlay `TankBaseTemplate`, `TankUpTemplate`, `TankStrengthenTemplate`, `BulletExhibit`, `CrystalTankRmdTemplate`, or `ItemTemplate`, and services such as `ai/loadouts.py`, `mail_rewards.py`, `normal_shop_service.py`, and `character_service.py` call `storage.template_rows()` or SQL directly rather than `template_repo._rows()`.
2. **Backend Registry ([`battle_runtime.py`](server/bangbang/engine/battle_runtime.py#L68-L211)):**
   - `ALL_SUPPORTED_TANKS` (`L68–80`): Hardcoded `frozenset` of 91 IDs.
   - `SUPPORTED_TANKS` (`L81`): `set(ALL_SUPPORTED_TANKS - RETIRED_TANKS)` = **81** active IDs checked by `headless.py`, `prebattle_selection.py`, `tank_upgrade.py`, `room_service.py`, etc. *(Note: `economy_service.py` has no `SUPPORTED_TANKS` check.)*
   - `tank_action_classes()` (`L87–211`): `@lru_cache(maxsize=1)` lazy-importing 91 subclasses from `server/bangbang/gameplay/tanks/<slug>.py` into `{tank_id: Subclass}` (all 91 retained so PvE NPC encounters remain intact).
3. **Checkpoint & Reconnect ([`battle_persistence.py`](server/bangbang/persistence/battle_persistence.py)):**
   - Timestamp attributes must match `TIMES` (`L21–41`) or live inside `self.buffs` / `Charges` so checkpoint restore rebases timers cleanly.
   - Custom summons require dispatch entries in `restore_arena` (`L210–253`; reuse `HuluTurret`/`StrangeShadow` where possible).
   - Custom dynamic slot swaps (`S1579`), MP bars (`S1572`), channels, and reflections currently append to hardcoded ID lists in `resume_packets` (`L365–493`).
4. **Kakashi Spell-Steal Coupling ([`kakashi_borrowing.py`](server/bangbang/gameplay/tanks/borrowing/kakashi_borrowing.py#L88) & [`borrowed_e_rules.py`](server/bangbang/gameplay/tanks/borrowing/borrowed_e_rules.py)):**
   - Kakashi's `R` (`330301`) dynamically wraps **any** class in `tank_action_classes()` via `BorrowedE`. Any new tank must be audited in `borrowed_e_rules.py` so donor `__init__` passives don't leak onto Kakashi and any slot-0 basic swaps revert cleanly to `330100` after 20s.
5. **Bots, Loadouts & MARL:**
   - [`bot_setup_service.py`](server/bangbang/services/bot_setup_service.py#L11-L37): `ALL_AI_TANKS` (`91`) / `AI_TANKS` (`81`).
   - [`ai/loadouts.py`](server/bangbang/ai/loadouts.py): Reads `CrystalTankRmdTemplate_table.xml` or `RECOMMEND_FALLBACKS`; map actual combat school (`physical` vs `energy`) to avoid the `nClassification=2/3` pitfall in [`docs/TANK_ROLE_INVENTORY.md`](docs/TANK_ROLE_INVENTORY.md) §2.1.
   - [`ai/elite/teamwork.py`](server/bangbang/ai/elite/teamwork.py#L30-L57): Optional role assignment (`_SUPPORT`, `_FRONTLINE`, `_ARTILLERY`, `_SKIRMISHER`, default `'fighter'`). [`elite_policy.py`](server/bangbang/ai/elite/elite_policy.py#L28-L52): `_BASIC_SHOTS` only if custom shot speed multiplier differs from `1.0`.
   - [`rl_adapter/spaces.py`](server/bangbang/ai/rl_adapter/spaces.py#L34): **`OBS_DIM = 120`** — **100% tank-ID agnostic** (zero MARL changes required for new tanks).
6. **Client Gameplay, UI & Catalogs:**
   - [`client/src/gameplay/tank_registry.js`](client/src/gameplay/tank_registry.js): Update `NATIVE_TANK_IDS` (`L27`), `SOURCE_TYPES` (`L4–17`; `1`=self/AoE, `2`=line skillshot, `3`=ground circle, `4`=unit/ally target), and optional `RECAST` (`L85–96`).
   - [`client/src/gameplay/roster_policy.js`](client/src/gameplay/roster_policy.js): Mirrors `RETIRED_TANKS` independently of the server (no runtime server-to-client sync).
   - **Catalog SHA-256 Chain Blocker:** `battle_catalog_loader.js` (`m6`→`m81314`→`m81319`→...→`m81338`), `ui_asset_registry.js` (`m8_garage`→`m81331`→`m81337`), and `normal_shop_catalog.json` (`revision` SHA-256) enforce digest checks. `BattleAssets.binary()` requires 64-hex `sha256` digests, and `sceneDependencies()` requires `dependencyManifests.tanks[tankId].nativeSupport === 'ready'`. Today there is **no** active post-chain custom-tank JSON sidecar loader implemented in `battle_catalog_loader.js` or `ui_asset_registry.js`.

### 2.2 `TankActions` Inheritance, Reusable Helpers & Duplication Audit *(Verified)*
- **Inheritance Mechanics (`battle_runtime.py:774–798`):**
  - **97** classes across `server/bangbang/gameplay/tanks/*.py` inherit `TankActions` directly; `KakashiActions(BorrowedKits, TankActions)` uses a mixin; summon actors reuse `StrangeShadow`, `KurumiActions`, `HuluTurret`, or `RoboActions`.
  - `TankActions.__init_subclass__` automatically wraps `cls._speed` (applying `clamp_movement_speed` `[30%..180%]` when `> 0`) and `cls.cast` (blocking `arena.disabled_slots`).
  - **Ability Reuse Constraint:** Tank abilities are monolithic methods (`cast`, `_event`, `_flight`, `on_bullet_hit`, `interrupt`, `blocked`, `_cooldown`) dispatching on `slot`/`kind`/`template`. Individual abilities cannot be composed declaratively onto a new tank without extracting shared functions or using `BorrowedE`-style dynamic subclass proxying.
- **Verified Reusable Components:**
  - `TankActions` (`battle_runtime.py:774–2378`): `_new_id`, `_skill_event`, `_move_event`, `_queue`, `position_at`, `_set_motion`, `stop_position`, `move_destination`, `blink_destination`, `has_buff`, `_buff`, `remove_buff`, `cleanse`, `strip_defenses`, `clamp_movement_speed`, `sync_speed`, `add_shield`, `restore_hp`, `skill_cooldown`, `reduce_cooldown`, `commit_hp`, `damage`, `shoot`, `_flight`, `add_object`, `remove_object`.
  - `BattleArena` (`battle_runtime.py:214–771`): `clip_motion`, `free_position`, `water_rects`, `queue`, `tick`, `apply_custom_base_stats`.
  - `_melee_common.py` (already imported by **75 / 91** tank files): `prepare_displacement`, `accept_water_reclip`, `aimed`, `enemies`, `in_cone`, `in_strip`, `piercing_step`.
  - `combat_math.py`: Pure `Decimal`/integer formulas (`effective_armor`, `armor_multiplier`, `damage_amount`, `apply_damage`, `heal`, `Shield`, `cap_shield_amount`, `heal_window_remaining`, `clamp_move_speed`, `cooldown_ms`, `clamp_cooldown_floor`, `fire_interval_ms`, and `Charges` at `L487–531` — *currently unused by any tank file!*).
- **High-Duplication Mechanics Across the 91 Tank Modules (AST-Verified):**
  - `_cooldown(self, slot)`: **91 / 91** files (`58` unique AST bodies; `14` share identical simple `1572` emitters, `8` share E-charge, `6` share R-charge).
  - Manual charge counters (`e_count`/`e_next_charge`, etc.): **36** files reimplement timers manually (`0` use `combat_math.Charges`).
  - `_resource(self, delta)`: **24** files (`11` unique AST bodies; identical `noel_box` guard + clamp + `1572` packet).
  - `blocked(self, action, now)`: **69** files (`27` unique AST bodies; `22` identical `ready`, `10` identical `ready or dash`, `8` identical `ready is not None`).
  - `_speed(self, now)`: **61** of 91 tank files override `_speed`.
  - `_event`: `100` classes across 91 files; `on_spawn`: `84` files; `interrupt`: `82` files; `update`: `62` files; `prepare_displacement`: `66` files; `enemies`: `54` files; `restore_hp`: `52` files.
- **Hardcoded `tank_id`/`buff_id` Branches Bypassing Polymorphism (`battle_runtime.py`):**
  - `projectile_blocked()` (`L1046–1061`): checks `10000115` (`dodge_projectile`), `332206`, `(10000111, 10000055)` + `386111`, `351401`, and `(323401, 382121, 334212, 341401, 318402)`.
  - `_buff()` (`L1282, L1347`), `cleanse()` (`L1079–1087`), `remove_buff()` (`L1421–1431`), `add_shield()` (`L1441–1452`), `restore_hp()` (`L1471–1480`), `damage_immune()` (`L1646–1668`), `damage()` (`10000105`, `athena_shield`, `10000040`, `10000073` at `L1815–1947`), and `_actor_partitions`/`_aquaman_absorbs` (`10000110`, `10000079`).

### 2.3 Exact 2D Sprite, Icon & Audio Specifications *(Verified Against Renderer)*
The 2D renderer (`battle_view.js`, `body_display.js`, `body_motion.js`, `asset_store.js`, `ui_asset_registry.js`) natively loads standard `.png/.jpg/.webp` and `.mp3/.ogg/.wav` **without `.swf` or Ruffle**:
- **Physics vs. Cell Footprint:** Collision radius = **`36 px`** (`72 px` diameter), nav grid = `24 × 24 px`. Frame cell = **`200 × 200 px`** (`offsetX: -100, offsetY: -100`) or compact `150 × 150 px`; hull silhouette `88–118 px` centered at `(100, 100)`.
- **Tank Body Sheet (`format: 'png-sheet'`, `directionLayout.mode: 'eight-groups'`):** `K` columns × `8` rows (`K * 200 × 1600 px`). Rows `0..7` correspond clockwise to `0°` (North/`-Y`), `45°` (NE), `90°` (East/`+X`), `135°` (SE), `180°` (South/`+Y`), `225°` (SW), `270°` (West/`-X`), `315°` (NW). `85°–88°` camera elevation; world-fixed key light from Top-Left (`NW 315°`) casting ground shadows toward `SE` (`+X, +Y`) in every row. Base tick `41.67 ms` (`24 Hz`).
- **Tank Cannon Strip (`format: 'png-sheet'`, `directionLayout.mode: 'rotate'`):** `N` columns × `1` row (`N * 200 × 200 px`). Muzzle points straight **UP (`0°` / North)** rotated around `(100, 100)`. Pure `90°` zenith camera, **no** directional cast shadow.
- **UI & Audio Assets:** `200×200` garage avatar/head portrait, `24×24` minimap micro icon, `50×50` skill icons, `100×100` (or `200×200` shop card) item icons, `.png` bullet/explode strips, and `44.1 kHz` MP3 audio (verified via `sha256` in `M6Assets`).
- **Offline 3D-to-2D Pipeline:** External 3D tools (e.g., Tripo Studio -> Blender orthographic camera -> Python `Pillow` + `hashlib.sha256` packer) may be used strictly offline to render compliant PNG sheets/icons.

---

## 3. Proposed / Unimplemented Extensibility Designs *(Not Yet Built)*

The following designs were specified in Phase 10.1–10.4 planning, **but are NOT implemented or verified in the codebase**:

1. **Unimplemented Engine & Persistence Hooks:**
   - Deriving `SUPPORTED_TANKS = tuple(tank_action_classes())` automatically.
   - `TankActions` declarative hooks: `blocks_projectile(flight, now)`, `SILENCE_TRIGGERS_ON_CONTROL`, `HAS_MP_BAR`, `resume_slot_overrides(now)`.
   - Extending `template_repo._OVERLAY_KEYS` to tank/skill/buff/exhibit/loadout/item tables and routing all `storage.template_rows()` callers through `template_repo`.
   - Declarative sidecar asset manifests (`custom_tanks_battle_catalog.json` post-`m81338`, `custom_tanks_ui_catalog.json` post-`m81337`) and `tools/tank_sdk/register_tank.py`.
2. **Temporary Dev Fixture Tank `10000999` (Phase 10.4 Spec):**
   - **Status: NOT implemented, NOT tested, zero occurrences in git history or source files** (`_dev_fixture_tank.py` and `BB_ENABLE_DEV_FIXTURE_TANK` do not exist).
   - **Verified ID Reservation Facts:** Inspection of `data/bangbang.sqlite3` confirms `10000999` and `950000..950999` have `0` collisions across all 8 template tables (whereas `990xxx` collides in `BuffTemplate_table.xml`). Future original tank IDs in an uncoupled database can use clean sequential/namespaced IDs instead of Sixcube `10000xxx` offsets.
