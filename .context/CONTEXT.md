# CONTEXT.md

## Architecture & Key Paths
- **Server Combat & Simulation**: `server/bangbang/engine/{ruleset,combat_math,battle_runtime,headless}.py`.
- **Gameplay & Extensibility**: `server/bangbang/gameplay/tanks/{registry.py,custom_assets.py,semantic_assets.py}`, `tanks/abilities/` (`ComposableTankActions`, `Ability.clone`, 5 primitives, `ChargePool`, `ResourcePool`, `CastPreparation`), `server/bangbang/gameplay/data/competitive_crystals.json`, `persistence/{template_repo,storage}.py`.
- **AI & Bots**: `server/bangbang/ai/{loadouts,cosmetics}.py`, `ai/elite/`, `ai/rl_adapter/`.
- **Client & Studio**: `client/src/gameplay/{tank_registry,roster_policy}.js`, `client/src/resources/loaders/custom_tanks.js`, `client/src/features/{crystals,battle,guild}/`, dev Tank Studio (`client/dev/tank-studio/`, `client/src/dev/tank_studio/`, built via `npm --prefix client run build`).
- **Admin Control & Online VIE**: `server/admin_server.py`, `server/bangbang/network/{admin_control_server,admin_routes}.py`, `client/admin/buff/`, `server/bangbang/services/{game_server_controller,access_keys,account_lifecycle,server_telemetry,starter_profile,reward_icons}.py`, `config/{server_profile,vie_starter}.json`, `tools/{export_bangbang_vie,manage_access_keys}.py`.
- **Offline Tooling**: `tools/tank_sdk/{cli,asset_organizer}.py`, `tools/balance/` (never imported by production `server/` or `client/`).

## Core Contracts
- **Template Access & Overlays**: Read SQLite templates via `bangbang.persistence.storage.template_rows`; apply competitive extensions in memory without writing `data/bangbang.sqlite3`.
- **PvP vs PvE**: `pvp_competitive` disables external progression power while preserving player ownership rows; skins are cosmetic in PvP; bots follow identical rules.
- **Global Combat Caps** (`combat_math.py`, `battle_runtime.py`): 45% CDR / 55% CD floor (preserving §2.1 intentional resets), 80% defensive mitigation cap, universal DR incl. true damage, 3s 70% max-HP heal cap, 30%–180% move speed, 200% attack speed, 100% combined shield cap, 100%/250% crit, PvP `K=300`.
- **Protocol Reuse**: Reuse existing packet codecs (`C322`/`S1350`/`S1045`, `S1501`) rather than altering binary framing unnecessarily.

## Verification Commands (Windows PowerShell)
- **Targeted Python**: `pytest tests/test_m115_tank_studio.py tests/test_m115_asset_organization.py tests/test_m115_runtime_assets.py tests/test_m11_tank_extensibility.py tests/test_tank_sdk_cli.py tests/test_m8_headless_rl.py tests/test_portable_launcher.py tests/test_server_control_admin.py tests/test_online_access_keys.py -p no:cacheprovider -q`
- **Tank SDK CLI**: `python tools/tank_sdk/cli.py validate --all; python tools/tank_sdk/cli.py test --all`
- **Golden Regression**: `python tests/regression_suite.py --mode verify` *(enforces `tests/golden_combat_baseline.json`)*
- **Frontend Build & Node**: `npm --prefix client run build; node tests/test_frontend_build.mjs; node tests/test_m115_tank_studio_frontend.mjs; node tests/test_m115_frontend_organized_assets.mjs; node tests/test_m11_frontend_custom_assets.mjs; node tests/test_m10a_frontend.mjs; node tests/test_m9_assets.mjs; node tests/test_online_access_keys_frontend.mjs`
- **Graph Refresh**: `graphify update .`

## Concrete Pitfalls
- `rg` is unavailable in Windows PowerShell; use `Select-String` or short Python searches.
- Servers started in the Windows sandbox are only reachable from the same command; use `BypassSandbox: true` for live browser inspection and stop cleanly afterwards.
- Verify `git status` before finishing so `data/bangbang.sqlite3` stays untouched and no temporary fixtures/credentials leak.

## Key Docs
- [DEVELOPMENT.md](../DEVELOPMENT.md) | [ROADMAP.md](../ROADMAP.md)
- [docs/M10A_COMBAT_REFERENCE.md](../docs/M10A_COMBAT_REFERENCE.md) | [docs/ROSTER_RETIREMENT.md](../docs/ROSTER_RETIREMENT.md)
- [docs/TANK_ROLE_INVENTORY.md](../docs/TANK_ROLE_INVENTORY.md) | [docs/REWORK_BATCH_01.md](../docs/REWORK_BATCH_01.md)
- [docs/ip/IP_AUDIT.md](../docs/ip/IP_AUDIT.md) | [deployment/incus/DEPLOY.md](../deployment/incus/DEPLOY.md)
