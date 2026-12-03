# M10 Roster Retirement Policy & Rollback Procedure

**Milestone:** M10 — Task 1 (Roster Pruning)  
**Active Roster:** 81 tanks (reduced from 91)  
**Retired Roster:** 10 tanks (`RETIREMENT_ENABLED = True`)  
**Daredevil (`10000115`):** Active and unchanged.

---

## 1. Approved Retired Tanks (10)

| Tank Name | ID | Notes |
|---|---:|---|
| Iron Man | `10000001` | Planned rework cancelled |
| Teddy Bear | `10000032` | Planned rework cancelled |
| Pea Shooter | `10000033` | Retired from player/bot pools |
| Werewolf (`Người Sói`) | `10000040` | Retired; shop skins (`2904013`, `2907001`) also hidden/blocked |
| Superman | `10000053` | Planned rework cancelled |
| Minion | `10000060` | Retired from player/bot pools |
| Apocalypse / Strike | `10000072` | Planned rework cancelled |
| Baymax | `10000073` | Retired from player/bot pools |
| Stone God (`Thạch Thần`) | `10000109` | Retired from player/bot pools |
| Tsubasa | `10000111` | Retired from player/bot pools |

All original IDs, source files (`server/bangbang/gameplay/tanks/*.py`), assets, SQLite template tables, `character_seed_v1`, player ownership (`garage`), inventory skins, and historical match/rank data remain intact in `data/bangbang.sqlite3`.

---

## 2. Centralized Architecture

- **Server Policy (`server/bangbang/persistence/roster_policy.py`)**:
  - Zero internal imports (no circular dependencies).
  - Single switch `RETIREMENT_ENABLED = True` controls `RETIRED_TANKS` (`frozenset[int]`).
  - Helpers: `is_retired_tank`, `is_active_tank`, `filter_active_tank_ids`, `retired_skin_item_ids`, `resolve_active_tank_record`, and `ensure_active_selected_tank`.
- **Client Policy (`client/src/gameplay/roster_policy.js`)**:
  - Single switch `RETIREMENT_ENABLED = true` controls `RETIRED_TANK_IDS` and `isRetiredTank(tankId)`.
  - Applied post-SHA-256 chain in `client/src/resources/ui_asset_registry.js` without editing baseline catalog JSONs.
  - **Runtime Sync**: `GET /api/roster_policy` synchronizes the active/retired IDs from server [`roster_policy.py`](../server/bangbang/persistence/roster_policy.py) to client [`roster_policy.js`](../client/src/gameplay/roster_policy.js); still keep both defaults aligned and rebuild `client/dist/` when modifying the list.

---

## 3. Authoritative Enforcement Points

1. **Garage, Upgrades, Skins, Halos, Crystals & Military Stars**:
   - `server/bangbang/persistence/storage.py` sets `DEFERRED_TANKS = RETIRED_TANKS`.
   - `storage.garage()` and `character_capi._garage()` exclude retired tanks from active garage lists while keeping SQLite `garage` rows untouched.
   - `tank_upgrade.apply`, `tank_skins.apply`, `tank_halos.apply`, `crystal_service.apply` (`mid == 427`), and `military_rank.count_stars` enforce `DEFERRED_TANKS`.
2. **Shop, Boxes & Mail Rewards**:
   - `server/bangbang/services/normal_shop_service.py` dynamically filters retired tank offers (`902001636`, `902000005`, `902000007`), retired-tank skin offers (`902904013`, `902907001`), and any boxes granting retired items in `public_catalog()`, and rejects `buy`/`open_box` intents in `plan()` — keeping `normal_shop_catalog.json` untouched on disk.
   - `server/bangbang/services/mail_rewards.py` excludes retired tanks and all 40 retired-tank skins from `catalog()`.
3. **Selection, Lobby, Matchmaking & Battle Entry**:
   - `server/bangbang/engine/battle_runtime.py` defines `ALL_SUPPORTED_TANKS` (91) and `SUPPORTED_TANKS = set(ALL_SUPPORTED_TANKS - RETIRED_TANKS)` (81).
   - `server/bangbang/services/prebattle_selection.py` (`select`), `sixcube_server.py` (`C200`, `C215`, `C552`), `multiplayer_gate.py` (`_primary_tank`, `mid == 215`), and `room_service.py` (`select`, `_bot`) reject retired tanks server-side.
4. **Existing Accounts & New Account Seeding**:
   - `ensure_active_selected_tank` / `resolve_active_tank_record` safely re-points accounts with a retired tank equipped (such as `danchoi37` with `10000001` in SQLite) to an active owned tank in memory without deleting ownership rows or crashing with `StopIteration`.
   - `character_service.for_username()` filters retired tanks and retired-tank skins when seeding new accounts from `character_seed_v1`.
5. **Bots, Ranked Profiles & MARL / Headless Simulation**:
   - `server/bangbang/services/bot_setup_service.py` defines `ALL_AI_TANKS` (91) and `AI_TANKS` (81 active), and `unique_room_roster()` rerolls any retired bot slots.
   - `server/bangbang/services/ranked_service.py` (`_persistent_profiles`) migrates any saved ranked bot using a retired tank to an unused active tank while preserving ratings and identities.
   - `server/bangbang/engine/headless.py` (`SimulationWorld.reset`) samples bots from active `AI_TANKS` and rejects retired explicit `tank_id`s with `ValueError`.
6. **PvE Scripted Encounters**:
   - `battle_runtime.tank_action_classes()` retains all 91 tank action classes and `client/src/gameplay/tank_registry.js` retains `NATIVE_TANK_IDS` for scene rendering, preserving scripted PvE encounters where retired tanks appear as NPCs/enemies.
7. **Rework Plans ([`REWORK_BATCH_01.md`](REWORK_BATCH_01.md))**:
   - Cancelled planned reworks for Teddy Bear, Superman, Iron Man, and Apocalypse / Strike.
   - Songoku and Luffy rework specifications are implemented locally with provisional tuning (M12 / M12.1).

---

## 4. Rollback Procedure

No database migration or asset deletion occurred, so rollback is instant and non-destructive:

1. In `server/bangbang/persistence/roster_policy.py`, set `RETIREMENT_ENABLED = False`.
2. In `client/src/gameplay/roster_policy.js`, set `RETIREMENT_ENABLED = false`.
3. Rebuild the frontend bundle: `npm --prefix client run build`.
4. Restart the server; all 91 tanks, original ownership rows, and shop entries immediately become active again.
