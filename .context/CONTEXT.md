# CONTEXT.md

## Architecture & Key Paths
- **Server Combat & Simulation**: `server/bangbang/engine/ruleset.py`, `combat_math.py`, `battle_runtime.py`, `headless.py`.
- **Server Gameplay & Tank Extensibility**: `server/bangbang/gameplay/tanks/registry.py` (`REGISTRY`), `tanks/abilities/` (`ComposableTankActions`, `Ability.clone`, 5 primitives, `ChargePool`, `ResourcePool`, `CastPreparation`), `tanks/custom_assets.py`, `tanks/semantic_assets.py`, `crystal_service.py`, `crystal_combat.py`, `guild_service.py`, `battle_entry.py`, `multiplayer_battle.py`, `server/bangbang/gameplay/data/competitive_crystals.json`, `server/bangbang/persistence/template_repo.py`, `storage.py` (`template_rows`).
- **AI & Bots**: `server/bangbang/ai/loadouts.py`, `cosmetics.py`, `elite/`.
- **Client UI & Custom Assets**: `client/src/gameplay/tank_registry.js`, `roster_policy.js`, `client/src/resources/loaders/custom_tanks.js`, `client/src/features/crystals/`, `features/battle/`, `features/guild/`, developer-only `client/dev/tank-studio/` + `client/src/dev/tank_studio/` (built with `npm --prefix client run build`).
- **Offline Tooling**: `tools/tank_sdk/cli.py` (tank scaffold/ID/validate/asset/test CLI), `tools/tank_sdk/asset_organizer.py` (semantic asset audit/dedup/override hashes), `tools/balance/` (never imported by production `server/` or `client/`).

## Core Contracts
- **Template Access & Overlays**: Read SQLite template tables via `bangbang.persistence.storage.template_rows` (not `template_repo.table_rows`); apply runtime competitive extensions via in-memory overlays without modifying `data/bangbang.sqlite3`.
- **PvP vs PvE Separation**: `pvp_competitive` disables external progression power (tank upgrades, skin stat bonuses, military rank, guild passives, PvE boosters) while keeping player ownership records intact; skins are cosmetic in PvP; bots obey identical competitive rules.
- **Global Combat Caps**: Enforced centrally in `combat_math.py` and `battle_runtime.py` (45% CDR / 55% base CD floor incl. flat CDR while keeping intentional skill resets; 80% defensive mitigation cap separate from offensive amps and source penalties; universal DR applies to true damage; rolling 3s 70% max-HP heal cap counting actual restored HP only; 30%–180% move speed; 200% attack speed; 100% max-HP combined active shield cap; 100% crit chance / 200% default / 250% max crit damage; PvP armor `K=300`).
- **Protocol Reuse**: Reuse existing packet codecs (e.g., `C322`/`S1350`/`S1045`, `S1501`) rather than changing binary framing unnecessarily.

## Verification Commands (Windows PowerShell)
- Targeted Python tests: `pytest tests/test_m115_tank_studio.py tests/test_m115_asset_organization.py tests/test_m115_runtime_assets.py tests/test_m11_tank_extensibility.py tests/test_tank_sdk_cli.py tests/test_m8_headless_rl.py tests/test_portable_launcher.py -p no:cacheprovider -q`
- Tank SDK CLI checks: `python tools/tank_sdk/cli.py validate --all` and `python tools/tank_sdk/cli.py test --all`
- Regression suite: `python tests/regression_suite.py --mode verify` (enforces `tests/golden_combat_baseline.json`)
- Frontend build & Node tests: `npm --prefix client run build` and `node tests/test_m115_tank_studio_frontend.mjs; node tests/test_m115_frontend_organized_assets.mjs; node tests/test_m11_frontend_custom_assets.mjs; node tests/test_m10a_frontend.mjs; node tests/test_m9_assets.mjs`
- Code graph refresh: `graphify update .`

## Concrete Pitfalls
- `rg` is not installed in Windows PowerShell; use `Select-String` or small Python searches.
- Servers started inside the Windows sandbox are only reachable from the same command; use `BypassSandbox: true` when starting a local server for browser inspection, then stop it cleanly afterwards.
- Check `git status` before completion to verify `data/bangbang.sqlite3` is untouched and no temporary dev fixtures or credentials remain.

## Key Docs
- [DEVELOPMENT.md](../DEVELOPMENT.md)
- [ROADMAP.md](../ROADMAP.md)
- [docs/M10A_COMPLETION_REPORT.md](../docs/M10A_COMPLETION_REPORT.md)
- [docs/M10A_COMBAT_AUDIT.md](../docs/M10A_COMBAT_AUDIT.md)
- [docs/ROSTER_RETIREMENT.md](../docs/ROSTER_RETIREMENT.md)
- [docs/TANK_ROLE_INVENTORY.md](../docs/TANK_ROLE_INVENTORY.md)
- [docs/REWORK_BATCH_01.md](../docs/REWORK_BATCH_01.md)
- [docs/ip/IP_AUDIT.md](../docs/ip/IP_AUDIT.md)
