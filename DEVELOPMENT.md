# BangBang Development & Tank Extensibility Guide

Architecture, Offline/Online VIE build isolation, and the tank extensibility / 2D asset pipeline. Operational verification commands live in [`.context/CONTEXT.md`](.context/CONTEXT.md); call graphs live in [`graphify-out/GRAPH_REPORT.md`](graphify-out/GRAPH_REPORT.md); measured benchmarks live in `benchmarks/results/*.json`.

---

## 1. Repository Architecture & Decisions

### 1.1 Workspace Layout
- `server/bangbang/` — Domain modular monolith backend:
  - `application/`: paths (`paths.py`), portable launcher (`portable_launcher.py`), logging.
  - `engine/`: combat loop (`battle_runtime.py`), math (`combat_math.py`), rulesets (`ruleset.py`), headless MARL (`headless.py`), collision/geometry/viewers.
  - `gameplay/`: 91 legacy tank classes (`tanks/`), unified `REGISTRY` (`tanks/registry.py`), composable abilities (`tanks/abilities/`), post-chain custom asset validator/compiler (`tanks/custom_assets.py`), semantic asset overrides (`tanks/semantic_assets.py`), dev fixtures (`tanks/custom/`), Kakashi borrowing (`tanks/borrowing/`), PvP/PvE/Boss modes (`modes/`), maps, modifiers (`modifiers/`), data JSONs (`data/`).
  - `ai/`: legacy policies (`legacy_policy.py`), ProV3 elite AI (`elite/`), loadouts/cosmetics, headless RL adapter (`rl_adapter/`).
  - `persistence/`: SQLite WAL pool (`storage.py`), roster policy (`roster_policy.py`), read-only template overlays (`template_repo.py`), async checkpoints (`async_checkpoint.py`), arena serialization (`battle_persistence.py`).
  - `services/` & `network/`: HTTP/WS/Sixcube servers (`http_server.py`, `sixcube_server.py`, `ws_bridge.py`), standalone Admin Control (`admin_control_server.py`, `admin_routes.py`), tank studio routes, and domain services (`access_keys.py`, `account_lifecycle.py`, `game_server_controller.py`, `server_telemetry.py`, `starter_profile.py`, `reward_icons.py`, lobby/shop/crystal/guild/rank).
  - `native/`: C++ accelerators (`bb_geometry.dll`/`.so`, `_bb_checkpoint.pyd`/`.abi3.so`, ABI 1) with Python fallbacks.
- `client/` — Vite + TS/JS frontend (`client/src/` -> `client/dist/bundles/`), standalone Admin UI (`client/admin/buff/`), and dev Tank Studio (`client/dev/tank-studio/`, `client/src/dev/tank_studio/`).
- `data/bangbang.sqlite3` — Immutable reference template + dev SQLite WAL database (`98` XML tables + runtime tables). **Never mutate during tests.**
- `assets/` — Static runtime catalogs/media (`assets/html5/`, `assets/rez/`) and M11.5 organized tank assets (`assets/tanks/<slug>/`, `assets/shared/`).
- `tools/` — Offline tooling: `tools/balance/` (B/S/P calibration, never imported by runtime), `tools/tank_sdk/` (tank/asset CLI), `tools/export_bangbang_vie.py`, `tools/manage_access_keys.py`, `tools/build_client.py`, `tools/precompress_catalogs.py`.

### 1.2 Core Architectural Decisions
1. **Modular Monolith & Thin Entry Shims:** `engine/` never imports `network/` or writes persistence directly; top-level `server/*.py` entrypoints and public URLs (`/html5/`, `/api/`, `/rez/`) stay intact.
2. **Authoritative 2D Server + WebGL Client:** Deterministic `Decimal`/integer simulation (20 ms / 50 Hz multiplayer tick; zero-I/O `SimulationWorld` in `headless.py`); client uses `SpriteSurface` 512-quad WebGL batching with Canvas2D fallback.
3. **RAM-First SQLite WAL + Async Checkpoints:** Thread-local WAL reuse + coalesced background snapshots (`async_checkpoint.py`), reserving sync commits for match boundaries/disconnect/shutdown.
4. **Precompressed & SHA-Pinned Catalogs:** `.json.gz` sidecars + `ETag` `304` + `catalog_cache.ts` verification. Never edit SHA-pinned baseline catalogs (`m6_asset_catalog.json`, `m81319_tanks_catalog.json`, `m8_garage_catalog.json`, `normal_shop_catalog.json`) directly; inject additions post-chain.
5. **PvP/PvE Rulesets & Centralized Roster Policy:** Rulesets freeze at match start (`ruleset.py`); 10 legacy tanks are retired cleanly via [`roster_policy.py`](server/bangbang/persistence/roster_policy.py) + [`roster_policy.js`](client/src/gameplay/roster_policy.js) synced via `GET /api/roster_policy` (`81` active / `91` total). See [`docs/ROSTER_RETIREMENT.md`](docs/ROSTER_RETIREMENT.md) and [`docs/M10A_COMBAT_REFERENCE.md`](docs/M10A_COMBAT_REFERENCE.md).
6. **Offline vs. Online (`Bang Bang VIE`) Isolation:** Offline workspace (`config/server_profile.json` `mode: "offline"`) has zero runtime coupling with sibling `..\Bang Bang VIE` exported by [`export_bangbang_vie.py`](tools/export_bangbang_vie.py) (`--force`, `--keep-db`). Port/cookie/lock comparison & user commands live in [`README.md`](README.md) §7.

---

## 2. Tank Extensibility, Ability Composition & 2D Asset Pipeline

### 2.1 Unified Registry & Template Overlays
- `REGISTRY` ([`registry.py`](server/bangbang/gameplay/tanks/registry.py)) drives `ALL_SUPPORTED_TANKS`, `SUPPORTED_TANKS`, `AI_TANKS`, `ALL_AI_TANKS`, summon dispatch, AI loadouts/cosmetics, and synthetic `custom_garage_records()` (22 `GARAGE_FIELDS`).
- Default pool remains `81` active legacy + `10` retired; dev-only packages require `BB_ENABLE_DEV_FIXTURES=1`, non-default custom packages require `BB_ENABLE_CUSTOM_TANKS=<slug,...>` or `enabledByDefault: true`.
- [`template_repo.py`](server/bangbang/persistence/template_repo.py) `_OVERLAY_KEYS` layers 13 XML template families in memory; `validate_custom_manifest()` rejects any ID collision with `data/bangbang.sqlite3`.

### 2.2 `TankActions`, Composable Abilities & Kakashi Isolation
- [`battle_runtime.py`](server/bangbang/engine/battle_runtime.py) `TankActions` provides `SLOT_SKILLS`, `HAS_MP_BAR`, `MAX_MP`, `BORROWABLE_E`, `slot_skill_id()`, `_cooldown()`, `resume_slot_overrides()`, `borrowed_e_overrides()`, `blocks_projectile()`, `modify_incoming_damage()`, `on_damage_dealt()`.
- [`server/bangbang/gameplay/tanks/abilities/`](server/bangbang/gameplay/tanks/abilities/__init__.py) provides `ComposableTankActions`, 5 primitives (`ProjectileAttackAbility`, `DashBlinkAbility`, `AreaTargetAbility`, `ShieldHealAbility`, `BuffCCAbility`), `ChargePool`, `ResourcePool`, `CastPreparation`, and `Ability.clone(**overrides)`.
- `ComposableTankActions.borrowed_e_overrides()` isolates Kakashi (`10000055`) `BorrowedE` copies from host passives, resource bars, and non-slot-1 skills.

### 2.3 Original 2D Asset Specs & Post-Chain Loading
- Non-SWF RGBA `.png` + 44.1 kHz `.wav`/`.mp3`/`.ogg` specs: collision radius `36 px`, nav grid `24×24 px`, cell `200×200 px` (`offsetX: -100, offsetY: -100`).
  - Body (`eight-groups`): `K*200 × 1600 px` (`8` rows clockwise `0°..315°`, `85°–88°` elevation, NW `315°` key light).
  - Cannon (`rotate`): `N*200 × 200 px` (muzzle `0°` North, `90°` zenith camera, no shadow).
  - Icons/VFX/Audio: `200×200` portrait, `24×24` micro, `50×50` skill icons, `64×64` bullet, `128×64` explode strip, `44.1 kHz` audio.
- [`custom_assets.py`](server/bangbang/gameplay/tanks/custom_assets.py) & [`custom_tanks.js`](client/src/resources/loaders/custom_tanks.js) serve/validate post-chain catalogs at `/api/custom_tanks/*` and register contracts via `registerCustomTankContract()`.

### 2.4 M11.5 Semantic Asset Organization & Safe Artwork Replacement
- [`asset_organizer.py`](tools/tank_sdk/asset_organizer.py) organizes all `91` tanks into `assets/tanks/<slug>/` + deduplicated `assets/shared/` (`105` shared assets saving `774.7 MB` across `5,403` duplicate refs). [`semantic_assets.py`](server/bangbang/gameplay/tanks/semantic_assets.py) serves scoped SHA-verified overrides via `/api/organized_assets/overrides.json` and `/organized-assets/<rel>` (`BB_ORGANIZED_ASSETS_MODE=off|overrides|all`).
- **Safe Replacement Steps:** (1) inspect `assets/tanks/<slug>/manifest.json` & `<asset>.meta.json`; (2) replace PNGs only under `assets/tanks/<slug>/...` (matching dims or updating `.meta.json`); (3) run `python tools/tank_sdk/cli.py update-organized-hashes <slug> --semantic-key <key> --enable-override`; (4) verify with `validate-organized --tanks <slug>` + `pytest tests/test_m115_runtime_assets.py`; (5) revert anytime via `revert-organized <slug>`.
- **Tank Studio (`/dev/tank-studio/`, loopback-only):** Run `run_tank_studio.bat` (or `--with-dev-fixtures`) to inspect 91 legacy + custom tanks, 8-dir bodies, `.meta.json` animations, and Map 7 `tank_test` practice (`tools/tank_studio_launcher.py`, `tank_studio.py`).

---

## 3. Tank SDK CLI & Authoring Workflow

Run `python tools/tank_sdk/cli.py <cmd>`:
- `allocate-ids [--json]` | `scaffold <slug> --name "<Name>" --role ... --school ... [--dev-only]`
- `build-assets [<slug>|--all]` | `validate [<slug>|--all]` | `register <slug> [--enable|--dev-only]` | `test [<slug>|--all]` | `disable <slug>` / `remove <slug> [--delete-files]`
- `organize-assets [--tanks ...|--all] [--clean]` | `validate-organized` | `contact-sheet <slug> --out <png>` | `update-organized-hashes` / `revert-organized`

**Steps to add a tank cleanly:** `scaffold` -> edit `actions.py` (`ComposableTankActions` / `Ability.clone`) & `tank_manifest.json` -> `build-assets` -> `validate` -> `register --dev-only` -> `test`. Reference dev-only fixtures (`BB_ENABLE_DEV_FIXTURES=1`): `aegis_vanguard` (`10000991`) and `volt_striker` (`10000992`).
