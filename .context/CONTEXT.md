# CONTEXT.md

## Architecture & Key Paths
- **Server Combat & Simulation**: `server/bangbang/engine/ruleset.py`, `combat_math.py`, `battle_runtime.py`, `headless.py`.
- **Server Gameplay & Data**: `server/bangbang/gameplay/crystal_service.py`, `crystal_combat.py`, `guild_service.py`, `battle_entry.py`, `multiplayer_battle.py`, `server/bangbang/gameplay/data/competitive_crystals.json`, `server/bangbang/persistence/storage.py` (`template_rows`).
- **AI & Bots**: `server/bangbang/ai/loadouts.py`.
- **Client UI**: `client/src/features/crystals/`, `client/src/features/battle/`, `client/src/features/guild/` (built with `npm --prefix client run build`).
- **Offline Balance Toolkit**: `tools/balance/` (never imported by production runtime).

## Core Contracts
- **Template Access & Overlays**: Read SQLite template tables via `bangbang.persistence.storage.template_rows` (not `template_repo.table_rows`); apply runtime competitive extensions via in-memory overlays without modifying `data/bangbang.sqlite3`.
- **PvP vs PvE Separation**: `pvp_competitive` disables external progression power (tank upgrades, skin stat bonuses, military rank, guild passives, PvE boosters) while keeping player ownership records intact; skins are cosmetic in PvP; bots obey identical competitive rules.
- **Global Combat Caps**: Enforced centrally in `combat_math.py` and `battle_runtime.py` (45% CDR / 55% base CD floor incl. flat CDR while keeping intentional skill resets; 80% defensive mitigation cap separate from offensive amps and source penalties; universal DR applies to true damage; rolling 3s 70% max-HP heal cap counting actual restored HP only; 30%–180% move speed; 200% attack speed; 100% max-HP combined active shield cap; 100% crit chance / 200% default / 250% max crit damage; PvP armor `K=300`).
- **Protocol Reuse**: Reuse existing packet codecs (e.g., `C322`/`S1350`/`S1045`, `S1501`) rather than changing binary framing unnecessarily.

## Verification Commands (Windows PowerShell)
- Targeted Python tests: `pytest tests/test_m8_headless_rl.py tests/test_portable_launcher.py -q`
- Regression suite: `python tests/regression_suite.py --mode verify --skip-golden-hash`
- Frontend build & Node tests: `npm --prefix client run build` and `node tests/test_*.mjs`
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
