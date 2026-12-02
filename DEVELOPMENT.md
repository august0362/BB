# BangBang Development & Tank Extensibility Guide

This guide documents the current repository architecture, active design decisions, verification commands, and the tank development / 2D asset pipeline. Detailed call graphs live in [`graphify-out/GRAPH_REPORT.md`](graphify-out/GRAPH_REPORT.md); measured benchmarks live in `benchmarks/results/*.json`; compact operational rules live in [`.context/CONTEXT.md`](.context/CONTEXT.md).

---

## 1. Current Repository Architecture & Active Decisions

### 1.1 Workspace Layout
- `server/bangbang/` — Domain-organized modular monolith backend:
  - `application/`: centralized path resolution (`paths.py`), portable launchers, logging.
  - `engine/`: pure simulation loop (`battle_runtime.py`), combat math (`combat_math.py`), match rulesets (`ruleset.py`), headless MARL simulation (`headless.py`), geometry/collision/viewers.
  - `gameplay/`: 91 legacy tank action modules (`tanks/`), unified tank registry (`tanks/registry.py`), composable ability primitives (`tanks/abilities/`), post-chain custom asset validator/compiler (`tanks/custom_assets.py`), dev-only custom tank packages (`tanks/custom/`), Kakashi borrowing proxy (`tanks/borrowing/`), PvP/PvE/World Boss modes (`modes/`), maps, competitive overlays (`modifiers/`), data JSONs (`data/`).
  - `ai/`: legacy policies (`legacy_policy.py`), ProV3 elite AI (`elite/`), loadouts (`loadouts.py`), headless multi-agent RL adapter (`rl_adapter/`).
  - `persistence/`: SQLite WAL connection pool (`storage.py`), central roster policy (`roster_policy.py`), read-only template & custom tank overlays (`template_repo.py`), async snapshots (`async_checkpoint.py`), arena serialization (`battle_persistence.py`).
  - `services/` & `network/`: HTTP server + `.json.gz`/ETag static handler + `/api/roster_policy` & `/api/custom_tanks/*` endpoints (`http_server.py`), WebSocket relay, Sixcube binary server & legacy CAPI, rooms, shops, crystal/rank/mail/guild services.
  - `native/`: C++ accelerators (`bb_geometry.dll`/`.so`, `_bb_checkpoint.pyd`/`.abi3.so`, ABI 1) with deterministic Python fallbacks.
- `client/` — Vite + TypeScript/JS browser frontend (`client/src/` -> built into `client/dist/bundles/`):
  - `application/`, `core/`, `network/`, `gameplay/` (`tank_registry.js` runtime contracts, `roster_policy.js` synced from `/api/roster_policy`), `rendering/` (`sprite_surface.js` WebGL 512-quad batcher + Canvas2D fallback), `resources/` (hash-pinned catalog loaders + `catalog_cache.ts` + post-chain `loaders/custom_tanks.js`), `features/*`.
- `data/bangbang.sqlite3` — Immutable template + runtime SQLite WAL database (`98` `client_*` XML tables + runtime player/lobby tables). **Never mutate during tests.**
- `assets/` — Static runtime catalogs, sprites, SFX, and maps (`assets/html5/`, `assets/rez/`).
- `tools/` — Offline tooling: `tools/balance/` (B/S/P balance calibration & Kaggle workflows, never imported by production `server/` or `client/`) and `tools/tank_sdk/` (tank package scaffolding, ID allocation, asset packing, validation CLI).
- `tests/`, `benchmarks/`, `deployment/` — Regression, unit, Node, benchmark, and Incus/Nginx/systemd staging configs.

### 1.2 Active Architectural Decisions (Distilled from M1–M10)
1. **Modular Monolith & Thin Compatibility Shims:** Backend domain packages isolate concerns (`engine/` avoids importing `network/` or direct persistence writes); legacy `server/*.py` entrypoints and `/html5/`, `/api/`, `/rez/` public URLs are preserved.
2. **Authoritative 2D Server + 2D Canvas/WebGL Client:** Simulation runs in deterministic `Decimal`/integer tick space (20 ms / 50 Hz multiplayer step; zero-I/O `SimulationWorld` in `headless.py`); client uses `SpriteSurface` 512-quad WebGL batching with auto/low/high quality modes. No 3D runtime migration.
3. **RAM-First SQLite WAL + Async Checkpoints:** Thread-local WAL connection reuse (`storage.py`) pairs with background coalesced snapshot commits (`async_checkpoint.py`), reserving synchronous SQLite commits for match start, settlement, forfeit, disconnect, and shutdown.
4. **Static Asset Precompression & Hash-Pinned Catalog Integrity:** `.json.gz` sidecars + `ETag` `304` avoid runtime Python gzip spikes; `catalog_cache.ts` deduplicates fetches/SHA-256 verification. Never edit SHA-pinned baseline catalogs (`m6_asset_catalog.json`, `m81319_tanks_catalog.json`, `m8_garage_catalog.json`, `normal_shop_catalog.json` without recomputing `revision`).
5. **PvP/PvE Separation & Immutable Template Overlays:** Rulesets (`pvp_competitive` vs `pve_progression`) resolve once at match start (`ruleset.py`); runtime competitive additions layer cleanly in memory without writing back to `data/bangbang.sqlite3`.
6. **Centralized Reversible Roster Policy:** M10–M11 retire 10 legacy tanks via [`roster_policy.py`](server/bangbang/persistence/roster_policy.py) and [`roster_policy.js`](client/src/gameplay/roster_policy.js) synchronized live via `GET /api/roster_policy` (`81` active / `91` total legacy preserved for PvE & historical parity). See [`docs/ROSTER_RETIREMENT.md`](docs/ROSTER_RETIREMENT.md).
7. **Unified Tank Registry & Post-Chain Extensions (M11):** `REGISTRY` ([`registry.py`](server/bangbang/gameplay/tanks/registry.py)) is the single authoritative metadata source deriving `SUPPORTED_TANKS`, `ALL_SUPPORTED_TANKS`, `AI_TANKS`, summon classes, cosmetic externals, and validated custom tanks without mutating `data/bangbang.sqlite3` or baseline SHA-256 catalogs.

### 1.3 Common Development & Verification Commands (Windows PowerShell)
- **Frontend build:** `npm --prefix client run build`
- **Targeted tests:** `pytest tests/test_m115_tank_studio.py tests/test_m115_asset_organization.py tests/test_m115_runtime_assets.py tests/test_m11_tank_extensibility.py tests/test_tank_sdk_cli.py tests/test_m10_roster_retirement.py tests/test_m8_headless_rl.py tests/test_portable_launcher.py -p no:cacheprovider -q`
- **Client Node tests:** `node tests/test_m115_tank_studio_frontend.mjs; node tests/test_m115_frontend_organized_assets.mjs; node tests/test_m11_frontend_custom_assets.mjs; node tests/test_m10a_frontend.mjs; node tests/test_m9_assets.mjs; node tests/test_m9_maps_client.mjs; node tests/test_m9_settings.mjs`
- **Full regression suite:** `python tests/regression_suite.py --mode verify` *(Compares `1v1_legacy`, `5v5_legacy`, and `5v5_elite` digests against `tests/golden_combat_baseline.json`; use `--skip-golden-hash` only when explicitly skipping comparison.)*
- **Precompress JSON catalogs:** `python tools/precompress_catalogs.py`
- **Refresh Graphify knowledge graph (no LLM calls):** `graphify update .` (and `graphify cluster-only . --no-label --no-viz` if report refresh is needed)

---

## 2. M11 Tank Extensibility & Reusable Ability Architecture

### 2.1 Unified Registry & In-Memory Template Overlays
- **Authoritative Registry ([`registry.py`](server/bangbang/gameplay/tanks/registry.py)):** `REGISTRY` stores `TankDefinition` records for all 91 legacy tanks plus validated custom/dev-fixture packages under `server/bangbang/gameplay/tanks/custom/`.
  - `ALL_SUPPORTED_TANKS`, `SUPPORTED_TANKS`, `AI_TANKS`, `ALL_AI_TANKS`, `tank_action_classes()`, `restore_arena()` summon dispatch, `ai/loadouts.py`, `ai/cosmetics.py`, `ai/elite/teamwork.py`, and `ai/elite/elite_policy.py` all read from `REGISTRY` (updating automatically via `REGISTRY.subscribe(...)`).
  - Default active pool stays **81 active legacy + 10 retired (`91` total)**. Dev-only packages (`devOnly: true`) require `BB_ENABLE_DEV_FIXTURES=1`, and non-default custom packages require `BB_ENABLE_CUSTOM_TANKS=<slug,...>` or `enabledByDefault: true`.
  - Synthetic read-only garage records (`custom_garage_records()`) populate all 22 `storage_import.GARAGE_FIELDS` so Sixcube `NotifyTankList` serialization and garage UI work cleanly without DB writes.
- **Extended Template Overlays ([`template_repo.py`](server/bangbang/persistence/template_repo.py)):**
  - `_OVERLAY_KEYS` supports read-only in-memory overlays for `TankBaseTemplate_table.xml`, `TankUpTemplate_table.xml`, `TankStrengthenTemplate_table.xml`, `SkillTemplate_table.xml`, `EffectTemplate_table.xml`, `BuffTemplate_table.xml`, `BulletExhibit_table.xml`, `TankExternalTemplate_table.xml`, `CrystalTankRmdTemplate_table.xml`, `ItemTemplate_table.xml`, `GuildSkillTemplate_table.xml`, `SceneItem_Templet.xml`, and `PropsTemplate_table.xml`.
  - `validate_custom_manifest()` blocks any ID collision against `data/bangbang.sqlite3` or other custom overlays before registration.

### 2.2 `TankActions` Hooks, Ability Composition & Kakashi Isolation
- **Base Class Hooks ([`battle_runtime.py`](server/bangbang/engine/battle_runtime.py)):** `TankActions` preserves full backward compatibility for all 91 legacy tanks while providing declarative hooks: `SLOT_SKILLS`, `HAS_MP_BAR`, `MAX_MP`, `BORROWABLE_E`, `slot_skill_id()`, `_cooldown()`, `resume_slot_overrides()`, `borrowed_e_overrides()`, `blocks_projectile()`, `modify_incoming_damage()`, and `on_damage_dealt()`.
- **Composable Abilities ([`server/bangbang/gameplay/tanks/abilities/`](server/bangbang/gameplay/tanks/abilities/__init__.py)):**
  - `ComposableTankActions(TankActions)`: binds declarative `ABILITIES = {slot: Ability}` and optional `RESOURCE_POOL` while allowing ordinary Python methods (`modify_incoming_damage`, `on_damage_dealt`, etc.) for unique passives.
  - Reusable primitives built on `TankActions`, `_melee_common.py`, and `combat_math.py`: `ProjectileAttackAbility`, `DashBlinkAbility`, `AreaTargetAbility`, `ShieldHealAbility`, `BuffCCAbility`, `ChargePool` (backed by `combat_math.Charges` + 45% CDR cap), `ResourcePool`, and `CastPreparation`.
  - **Parameter-Overriding Reuse (`Ability.clone(**overrides)`):** Any tank can import an existing `Ability` object and derive a variant with overridden `skill_id`, `slot`, `cooldown_ms`, `cost`, charges, or `params` without duplicating combat logic.
- **Kakashi `BorrowedE` Isolation ([`borrowed_e.py`](server/bangbang/gameplay/tanks/borrowing/borrowed_e.py) & [`borrowed_e_rules.py`](server/bangbang/gameplay/tanks/borrowing/borrowed_e_rules.py)):**
  - `ComposableTankActions.borrowed_e_overrides()` strips `RESOURCE_POOL`, `HAS_MP_BAR`, custom passive damage/projectile-block hooks, and non-slot-1 abilities when copied by Kakashi (`10000055`), while keeping slot-1 `ChargePool` / projectile / buff logic clean and checkpoint-safe.

### 2.3 Original 2D Asset Pipeline & Post-Chain Client Loading
- **Original Non-SWF Formats:** The 2D renderer (`battle_view.js`, `body_display.js`, `asset_store.js`, `ui_asset_registry.js`) loads standard RGBA `.png` and 44.1 kHz `.wav`/`.mp3`/`.ogg` **without `.swf` or Ruffle**:
  - **Physics vs. Cell Footprint:** Collision radius = **`36 px`**, nav grid = `24 × 24 px`, cell = **`200 × 200 px`** (`offsetX: -100, offsetY: -100`).
  - **Tank Body Sheet (`format: 'png-sheet'`, `directionLayout.mode: 'eight-groups'`):** `K * 200 × 1600 px` (`8` rows clockwise `0°..315°`), `85°–88°` camera elevation, NW `315°` top-left key light casting SE shadow.
  - **Tank Cannon Strip (`format: 'png-sheet'`, `directionLayout.mode: 'rotate'`):** `N * 200 × 200 px`, muzzle straight **UP (`0°` / North)**, `90°` zenith camera, no directional shadow.
  - **Icons, VFX & Audio:** `200×200` portrait, `24×24` minimap micro, `50×50` skill icons, `64×64` bullet, `128×64` 2-frame explode strip, `44.1 kHz` `fire.wav` / `hit.wav`.
- **Offline Tripo / Blender-to-2D Workflow:** Generate or model an original 3D chassis/turret in Tripo Studio or Blender -> render 8 orthographic body angles + separate top-down cannon frames in Blender (`15°` orthographic rig or zenith camera) -> pack/verify strips into a tank package (`tools/tank_sdk/cli.py build-assets <slug>`) so `asset_manifest.json` records exact dimensions and `sha256` digests without touching baseline legacy assets.
- **Post-Chain Client Loading:** [`custom_assets.py`](server/bangbang/gameplay/tanks/custom_assets.py) compiles validated battle and UI catalogs served at `/api/custom_tanks/battle_catalog.json`, `/api/custom_tanks/ui_catalog.json`, and traversal-checked `/custom-tanks/<slug>/assets/<file>` (`http_server.py`). On the client, [`custom_tanks.js`](client/src/resources/loaders/custom_tanks.js) runs strictly **after** all SHA-256-pinned baseline catalogs in `battle_catalog_loader.js` and `ui_asset_registry.js`, rejecting `.swf`/Ruffle, missing hashes, or legacy tank ID overwrites and registering contracts via `registerCustomTankContract()` in [`tank_registry.js`](client/src/gameplay/tank_registry.js).

### 2.4 M11.5 Semantic Asset Organization & Safe Replacement Workflow
- **Normalized Workspace:** [`tools/tank_sdk/asset_organizer.py`](tools/tank_sdk/asset_organizer.py) organizes all `91` legacy tanks (`81` active, `10` retired) under `assets/tanks/<slug>/` (`body/`, `portraits/`, `appearances/{skin_*,level_look_*,transform_*}/`, `skills/<slot_slug>/`, `buffs/`, `summons/`, `scene_items/`, `audio/`, `manifest.json`) and deduplicates multi-tank resources into `assets/shared/{effects,projectiles,buffs,audio,icons,portraits,appearances}/` without touching `data/bangbang.sqlite3`, `assets/rez/`, or `assets/html5/`.
- **Post-Chain Runtime Resolution:** [`semantic_assets.py`](server/bangbang/gameplay/tanks/semantic_assets.py) serves scoped, SHA-256-verified overrides via `GET /api/organized_assets/overrides.json` and `GET /organized-assets/<rel>` (`BB_ORGANIZED_ASSETS_MODE=off|overrides|all`, `BB_ORGANIZED_ASSETS_TANKS=<slug,...>`, or `assets/tanks/overrides.json`), applied post-chain in [`custom_tanks.js`](client/src/resources/loaders/custom_tanks.js) across battle, HUD, UI, and shop catalogs (`shop_ui.js`).
- **Safe 7-Step Artwork Replacement Workflow:**
  1. **Find a tank's assets:** Inspect `assets/tanks/index.json` or `assets/tanks/<slug>/manifest.json`.
  2. **Find a skill's assets:** Look under `assets/tanks/<slug>/skills/<slot_slug>/` (`basic_attack`, `e_*`, `r_*`, `space_*`, `passive_*`).
  3. **Inspect animation metadata:** Read `<asset>.meta.json` beside the sprite sheet for `grid`, `offsetX`/`offsetY`, `directionLayout`, `frames`, and timing.
  4. **Replace artwork safely:** Edit or overwrite only files inside `assets/tanks/<slug>/...` (matching PNG sheet/frame dimensions or updating `.meta.json`); never edit `assets/rez/` or baseline `assets/html5/` catalogs.
  5. **Update hashes & enable scoped override:** `python tools/tank_sdk/cli.py update-organized-hashes <slug> --semantic-key <key> --enable-override` *(sets `artworkOverride: true` and writes `assets/tanks/overrides.json`)*.
  6. **Validate changes:** `python tools/tank_sdk/cli.py validate-organized --tanks <slug>` and `pytest tests/test_m115_runtime_assets.py -p no:cacheprovider -q`.
  7. **Revert safely:** `python tools/tank_sdk/cli.py revert-organized <slug> [--semantic-key <key>]` *(restores original bytes from `sourceUrl` and clears override state)*.
- **Developer Tank Studio (`/dev/tank-studio/`, disabled by default):** Launch `python -m bangbang.network.http_server --enable-tank-studio` (or set `BB_ENABLE_TANK_STUDIO=1`, plus optional `BB_ENABLE_DEV_FIXTURES=1` for dev fixture practice) to inspect all 91 legacy + M11 custom tanks, 8-dir body + 360° cannon rotation, `.meta.json` animations/effects, Copy Path asset diagnostics, and isolated Map 7 `tank_test` practice sessions (`server/bangbang/services/tank_studio.py`, `tank_studio_routes.py`, `client/src/dev/tank_studio/`). Loopback-only with `404` when disabled.

---

## 3. Tank Development CLI & Step-by-Step Authoring Guide

### 3.1 `tools/tank_sdk` Commands
Run via `python tools/tank_sdk/cli.py <cmd>` (or `python -m tools.tank_sdk <cmd>`):
- `allocate-ids [--json]` — Scan `data/bangbang.sqlite3` (read-only) and existing custom packages to allocate a collision-free block (`tankId`, `externalId`, `bodyId`, `cannonId`, 5 `skillIds`, `buffIds`, `effectIds`, `bulletIds`, `itemId`).
- `scaffold <slug> --name "<Name>" [--role fighter|frontline|skirmisher|artillery|support] [--school physical|energy] [--dev-only] [--primary R,G,B] [--accent R,G,B]` — Create `server/bangbang/gameplay/tanks/custom/<slug>/` with `__init__.py`, `tank_manifest.json`, `actions.py`, procedural placeholder `assets/*`, deterministic `asset_manifest.json`, and `test_<slug>.py`.
- `build-assets [<slug>|--all]` — Recompute `asset_manifest.json` dimensions & `sha256` digests and verify non-SWF compliance and catalog compilation.
- `organize-assets [--tanks <slug,...>|--all] [--clean]` / `validate-organized` / `contact-sheet <slug> --out <png>` — Audit and organize legacy tank assets into `assets/tanks/<slug>/` + `assets/shared/`, verify hashes/dimensions, and render PNG inspection sheets.
- `update-organized-hashes <slug> [--semantic-key <key>] [--enable-override]` / `revert-organized <slug> [--semantic-key <key>]` — Safely update SHA-256 digests and opt in or revert scoped artwork overrides without touching legacy catalogs.
- `validate [<slug>|--all]` — Verify manifest schema, DB/custom ID uniqueness, `TankActions` inheritance, and asset integrity.
- `register <slug> [--enable|--dev-only]` — Register the validated package in `server/bangbang/gameplay/tanks/custom/registry.json`.
- `test [<slug>|--all]` — Run package pytest suites with the custom tank enabled.
- `disable <slug>` / `remove <slug> [--delete-files]` — Disable or remove a package safely without touching `data/bangbang.sqlite3`.

### 3.2 Exact Steps to Create Another Tank (Verified Without Modifying Engine Core)
1. **Scaffold package:** `python tools/tank_sdk/cli.py scaffold my_tank --name "My Tank" --role fighter --school energy --dev-only`
2. **Customize abilities (`actions.py`):** Inherit `ComposableTankActions` (or `TankActions`), compose shared abilities or `.clone(...)` an existing `Ability` (e.g., `AEGIS_PULSE_BURST.clone(...)`), and implement custom passive hooks (`modify_incoming_damage`, `on_damage_dealt`, etc.). Keep borrowed E safe via `BORROWABLE_E` / `borrowed_e_overrides()`.
3. **Update templates/assets (optional):** Edit `tank_manifest.json` for stats/names/recommendations, or replace `assets/*.png` / `assets/*.wav` with original artwork rendered from Blender/2D tools, then rebuild digests:
   `python tools/tank_sdk/cli.py build-assets my_tank`
4. **Validate & register:**
   `python tools/tank_sdk/cli.py validate my_tank`
   `python tools/tank_sdk/cli.py register my_tank --dev-only` *(or `--enable` when intentionally promoting a non-dev tank).*
5. **Run package & integration tests:**
   `python tools/tank_sdk/cli.py test my_tank`

### 3.3 Dev-Only Extensibility Reference Fixtures
- **`aegis_vanguard` (`10000991`, `devOnly: true`, `enabledByDefault: false`):** [`aegis_vanguard/actions.py`](server/bangbang/gameplay/tanks/custom/aegis_vanguard/actions.py) — Frontline tank using `ResourcePool`, piercing charge-based `AEGIS_PULSE_BURST` (`ChargePool`), dash+shield (`DashBlinkAbility`), windup+interruptible ultimate (`AreaTargetAbility` + `CastPreparation`), and custom passive energy/DR hooks (stripped cleanly under Kakashi `BorrowedE`).
- **`volt_striker` (`10000992`, `devOnly: true`, `enabledByDefault: false`):** [`volt_striker/actions.py`](server/bangbang/gameplay/tanks/custom/volt_striker/actions.py) — Artillery tank proving cross-tank reuse by importing and cloning `AEGIS_PULSE_BURST.clone(...)` into a 3-pellet energy fan, paired with blink mobility and ally/self heal+shield+cleanse (`ShieldHealAbility`).
- Neither fixture is active in production rosters unless `BB_ENABLE_DEV_FIXTURES=1` or `BB_ENABLE_CUSTOM_TANKS=...` is set.
