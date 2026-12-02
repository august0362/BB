# M10A — Combat Balance Foundation, Balance Toolkit & Tank Extensibility Audit (Completion Report)

Date: 2026-12-02 | Branch: `m1/structural-refactoring`

> [!IMPORTANT]
> **Mandatory Stopping Point & Data Integrity Verified**:
> - **Zero premature balance changes**: No existing tank base stats, unique tank skills, or finalized crystal attributes/upgrade prices were modified; no auto-optimizer edits were applied; no permanent new tank was added; no M11 work or production deployment was started.
> - **Immutable Database**: `data/bangbang.sqlite3` was never written to during M10A implementation or tests (`git diff -- data/bangbang.sqlite3` empty; `SHA-256 = 69732231c72e470919d3dfa7ae16af0fe1f7f5c9a9327ec0c9f56ed86f46885d`). All tests and live browser smoke runs executed on isolated temporary SQLite copies.
> - **Workspace Hygiene**: Zero imports of `tools.balance` / `tools/balance` inside `server/bangbang/` or `client/src/`, zero remaining `BB_ENABLE_DEV_FIXTURE_TANK` / `10000999` dev fixtures, and zero credential/token literals in the workspace.

---

## 1. Executive Summary
M10A establishes the competitive PvP balance foundation, offline measurement toolkit, 91-tank inventory, and tank extensibility baseline across backend, frontend, headless MARL/simulation, and Kaggle CPU workflows:
- Separated **`pvp_competitive`** (normalized Lv6, external progression disabled without mutating SQLite, cosmetic-only skins, identical bot rules) from **`pve_progression`** (`ruleset.py`).
- Added a **3-level competitive crystal system** (30 unlocked slots `10R/10Y/10B`, 14 immediately accessible types, `60%/80%/100%` Lv1–3 scaling, 0% failure deterministic upgrades, provisional pricing) alongside preserved 5-level PvE progression.
- Centralized **global combat caps** (`45%` CDR / `55%` floor preserving 15 intentional full resets & fixed slot-4 CDs, `80%` defensive mitigation cap, universal DR including true damage, rolling 3s `70%` max-HP heal cap on actual restored HP, `30%–180%` MS, `200%` AS, `100%` max-HP shield cap, `100%/200%/250%` crit, PvP armor `K=300`).
- Shipped **16 V1 supplementary skills** (including **#16 `Bất Khuất` / Indomitable `3400`**) and **Map Buff Balance V1** (`494/30111` Fury, `495/30112` Protection, `496/30113` Haste, `30%` crate drops, `60s` supply drops with `5s` `S1501 (0, 3996)` warning & `30s` expiry, fair drops on maps `14/21/35`, preserved `414`/`417`).
- Built `tools/balance/` (strictly offline), executed Stage 1 & Stage 2 **CPU-only calibration on Kaggle** (`2,902,441` combat ticks, `0` GPU/TPU quota used), and populated measured `B | S | P` columns across all **91** tanks in [docs/TANK_ROLE_INVENTORY.md](TANK_ROLE_INVENTORY.md).

---

## 2. Phase 1 — Combat & Progression Audit
- Deliverable: [docs/M10A_COMBAT_AUDIT.md](M10A_COMBAT_AUDIT.md) (baseline M7–M9 checks verified before M10A edits).
- Audited `91` playable `TankBaseTemplate` rows (`10000001..10000115`), `558` `TankUpTemplate` rows across `93` unique IDs (`10000068`, `10000116` orphans excluded), stat stacking order, all `15` intentional cooldown reset mechanics (§2.3A) and `15` partial reductions (§2.3B), crystal slot/attribute schema, and confirmed pre-fix discrepancies (`fire_interval` lacking attack-speed cap, `_speed` lacking floor/cap, `crystal_combat.cooldown` bypassing CDR cap, and un-wired XML skin bonuses).

---

## 3. Phase 2 & Phase 4 — PvP/PvE Separation & Global Combat Caps
- **Ruleset Engine**: [ruleset.py](../server/bangbang/engine/ruleset.py) defines `CombatRuleset`, presets `PVP_COMPETITIVE` (`pvp_competitive`, `COMPETITIVE_TANK_LEVEL = 6`) and `PVE_PROGRESSION` (`pve_progression`), and `resolve_ruleset()`.
  - Rulesets resolve once at match creation, freeze onto `arena.ruleset` / `arena.pk['ruleset']`, and survive checkpoint save/restore (`battle_persistence.py`) without dynamic mid-match switching.
  - External progression (`tank_upgrade` strength, skin stat bonuses, military rank, guild passives, PvE boosters) is suppressed in `pvp_competitive` via overlays/flags while preserving player ownership records in SQLite; skins remain visual-only (`skin_effects.py`, selection & garage UI notices); bots obey identical competitive rules (`ai/loadouts.py`, `headless.py`).
- **Centralized Caps**: [combat_math.py](../server/bangbang/engine/combat_math.py) & [battle_runtime.py](../server/bangbang/engine/battle_runtime.py):
  - **CDR**: `45%` cap (`55%` base CD floor) including flat CDR while preserving §2.3A full resets (`allow_full_reset=False`) and fixed-CD slot 4.
  - **Mitigation & Universal DR**: `80%` defensive mitigation cap (`MIN_MITIGATION_MULTIPLIER = D('0.20')`) separated from offensive amps & source penalties; universal DR (e.g., `3400` Indomitable `-40%`) applies even to true damage (`1000 * 0.8 * 0.6 = 480`).
  - **Healing, Shields, Speed & Crit**: Rolling 3s `70%` max-HP heal cap counting actual restored HP only; combined active shield cap `100%` max HP; movement speed `[30%, 180%]` wrapped via `TankActions.__init_subclass__`; attack speed capped at `200%`; crit chance capped at `100%`, default crit multiplier `200%` capped at `250%`; PvP `K = 300` armor/pen ordering; no artificial universal CC duration cap.

---

## 4. Phase 3 — Competitive Crystal Restructuring
- **Catalog & Service**: [competitive_crystals.json](../server/bangbang/gameplay/data/competitive_crystals.json), [crystal_service.py](../server/bangbang/services/crystal_service.py), [crystal_combat.py](../server/bangbang/gameplay/modifiers/crystal_combat.py):
  - `30` unlocked slots (`10` Red / `10` Yellow / `10` Blue), all `14` competitive attribute types available from Lv1, deterministic Lv1→Lv2→Lv3 (`60% / 80% / 100%`) scaling, `0%` failure chance, provisional pricing flags (`provisional: true`, `pricing_provisional: true`).
  - Complete `53`-item legacy mapping (`attr=2 -> blue_phys_armor` in competitive), idempotent migration storing competitive state under `competitive_crystal_profile` without touching PvE `crystal_profile` (Lv1–5 preserved), free out-of-battle edits, match-start freeze / in-battle rejection.
  - Synced `blue_cdr` + Haste buff `30113` (`MAP_HASTE_BUFF_ID`) against the global `45%` CDR cap.
- **Client UI**: [competitive_crystals.js](../client/src/features/crystals/competitive_crystals.js) and [crystals.js](../client/src/features/crystals/crystals.js) provide the PvP (Lv1–3) / PvE (Lv1–5) switcher, 30-slot board, deterministic upgrades, and global cap summary.

---

## 5. Phase 5 — Supplementary Skill System (16 Skills incl. #16 Indomitable)
- **Server & Overlay Data**: [supplementary_skills.json](../server/bangbang/gameplay/data/supplementary_skills.json), [template_repo.py](../server/bangbang/persistence/template_repo.py) (`_merge_m10a_overlays()`, `table_rows_merged()`), [guild_combat.py](../server/bangbang/gameplay/modifiers/guild_combat.py), [guild_service.py](../server/bangbang/services/guild_service.py), [prebattle_selection.py](../server/bangbang/services/prebattle_selection.py):
  - All `15` existing active supplementary skills (`1100..3300`) updated to fixed V1 stats & cooldowns persisting across death + **`#16 Bất Khuất (Indomitable)` (`3400` / `511601..511609`, fixed 60s CD)**: 4s duration, `-40%` universal incoming DR (incl. true dmg), `240u` aura reducing enemy outgoing damage by `-20%` (non-stacking, removed on exit).
  - Competitive pre-battle `C322` slot 4 unlocked without guild membership and locked on battle entry.
  - Fixed multi-projectile scaling & `no_proc` (`Liên Xạ` / `Tán Xạ` `0.50` / `0.60`, non-stacking with map extra ammo `105/203`), and preserved PvE `Trừng Trị` `2,000` NPC true damage.
- **Frontend Overlay & VFX**: [m10a_combat_overlay.js](../client/src/resources/loaders/m10a_combat_overlay.js) (post-chain sidecar keeping SHA-256 baselines untouched), [selection_extras.js](../client/src/features/rooms/selection_extras.js), [robo_hud.js](../client/src/rendering/robo_hud.js), and [battle_view.js](../client/src/rendering/battle_view.js) (slot 4 icons/CDs, V1 tooltips, and `240u` Indomitable aura ring).

---

## 6. Phase 6 — Map Buff Balance V1 & Supply Drops
- **Server Logic**: [map_buffs_v1.json](../server/bangbang/gameplay/data/map_buffs_v1.json), [map_objects.py](../server/bangbang/gameplay/maps/map_objects.py), [pk_rules.py](../server/bangbang/gameplay/modes/pvp/pk_rules.py):
  - Added 3 competitive pickups & buffs: `494 -> 30111` Cuồng Nộ / Fury (`+15%` outgoing dmg, 8s), `495 -> 30112` Hộ Thể / Protection (`20%` incoming DR, 8s), `496 -> 30113` Gia Tốc / Haste (`15%` CDR, 10s).
  - `30%` destructible drop chance, `60s` supply drops with **5s pre-spawn warning** via native `S1501 (requestId=0, errorId=3996)` `"[x,y]"`, `30s` uncollected pickup expiry, fair walkable drop coordinates on maps `14`, `21`, `35`, death clearing, and preserved `414` (Red Star) & `417` (Stealth).
- **Client UI**: [combat_state.js](../client/src/gameplay/combat_state.js), [scene_items.js](../client/src/rendering/scene_items.js), and [robo_hud.js](../client/src/rendering/robo_hud.js) render pickup icons (`494..496`), pulsing 5s drop reticles, HUD warning banner (`m10a-supply-warning`), and V1 buff tooltips.

---

## 7. Phase 7 & Phase 8 — Offline Balance Toolkit & Kaggle CPU Calibration
- **Isolation**: `tools/balance/` (`extract_roster.py`, `b_formula.py`, `sim_scenarios.py`, `b_calibration.py`, `s_diagnostics.py`, `p_evaluation.py`, `kaggle_bundle.py`, `kaggle_workflow.py`, `update_inventory_bsp.py`) is strictly offline and never imported by production runtime.
- **Sanitized Private Kaggle Bundle**: `2.6 MB` (`archive_sha256=e572e92e0e3cb77c...`, `9.65 MB` template-only SQLite DB, zero player/account rows).
- **Stage 1 CPU Pilot** ([pilot_benchmark.json](../tools/balance/results/pilot_benchmark.json)): `4 CPU`, C++ ABI 1 Linux backend active, `deterministic_verified = true`, `374.24 TPS` single-core -> `803.38 TPS` parallel (`2.15×`), `107.77 MB` peak RSS, `0` GPU/TPU quota used.
- **Stage 2 Full B/S/P Kernel** ([kaggle_calibration_log.json](../tools/balance/results/kaggle_calibration_log.json)): `3,743.39s` (`62.4 min`) on `4 CPU` (`2,902,441` combat ticks, `178.45 MB` peak RSS, `0` GPU/TPU quota used):
  - **B (Base Balance — `44` configs, `1,408` matches, `864,041` ticks)**: Strict `30 train / 7 val / 7 test` config split (no tank ID/name features). Selected **`simple_linear`** (`test RMSE = 15.1395, MAE = 11.4748, R² = 0.5956`; outperformed `interaction_linear` `test RMSE = 15.7023, R² = 0.565` and `analytical_b0` `test RMSE = 77.124, R² = -9.4939`). Weight sensitivity: `team_heavy mean |ΔB| = 8.42`, `duel_heavy mean |ΔB| = 8.52`.
  - **Known B Calibration Caveats**: (1) Anchoring against `10000019` Gundam (`450ms` interval, `B0=155.1`) lowers the fitted intercept to `57.55` vs `100.0`; M10B should anchor on a synthetic `B0=100` median opponent. (2) `log_proj_speed_ratio` (`-6.79`) is confounded by the 2 discrete projectile speeds (`686` physical vs `565` energy).
  - **S (Skill Balance — `91` tanks + `12` deep per-slot ablations/perturbations, `1,680,000` ticks)**: Role mean S: `Mage +51.92`, `Assassin +38.89`, `Support +26.67`, `Defender +15.28`, `Fighter +8.77`, `Marksman -23.61` (scripted bots casting slow skills interrupt rapid basic attacks — bot-policy effect). Non-additivity verified (e.g., Kakashi joint `S=+50.0` vs sum of single-slot ablations `-83.3`, gap `+133.34`).
  - **P (Overall Performance — `448` full-kit matches, `358,400` ticks)**: Preserved counter matrix (`Defender > Assassin 0.6429`, `Fighter > Assassin 0.625`, `Marksman > Fighter 0.6071`, `Mage > Fighter 0.5636`, `Fighter > Support 0.6136`). Top diagnostic dominant: `Shadowblade (173.33)`, `Lạc Long Quân (171.43)`, `Điêu Thuyền (166.67)`; top weak: `Thor (22.22)`, `Sasuke (28.57)`, `Kakashi (33.33)`; `15` tanks showed `>= 0.25` policy divergence between `legacy` and `elite_v1`.

---

## 8. Phase 9 — 91-Tank Role Inventory & Classification
- Deliverable: [docs/TANK_ROLE_INVENTORY.md](TANK_ROLE_INVENTORY.md).
- Revalidated primary roles (`12` Defender / `19` Fighter / `12` Assassin / `12` Marksman / `26` Mage / `10` Support = `91` total), AST-verified basic-attack schools (`46` physical, `44` energy, `1` dual `10000061` Angel), `6` `ai/loadouts.py` role mismatches, `5` Physical AD Mages (`Iron Man, Dracula, Minion, Joker, Sword God`), `9` signature kit deep-dives, and measured `B | S | P` columns populated for all `91` tanks.
- *Repo Context Note*: External commit `508fe6b` retired `10` tanks via `roster_policy.py` / `roster_policy.js`, leaving `81` active playable PvP tanks while keeping `91` tank classes loaded for PvE/historical parity.

---

## 9. Phase 10 — Tank Extensibility Audit & Temporary Dev Fixture Verification
- Architecture & workflow audit + offline Tripo 3D-to-2D sprite pipeline documented in [DEVELOPMENT.md](../DEVELOPMENT.md) (consolidated there from `docs/TANK_DEVELOPMENT_GUIDE.md` in external commit `9cfeb7a`).
- **Phase 10.4 Temporary Fixture Verification (`BB_ENABLE_DEV_FIXTURE_TANK=1`, ID `10000999` / `950xxx`)**: Executed cleanly in an isolated harness and then completely removed (zero remaining dev fixture code or runtime hooks):
  - `6/6` checks **PASS**: default isolation (`SUPPORTED_TANKS=81`, `10000999` absent), `pvp_competitive` Lv6 combat + Phase 4 shield cap + `300`-tick `elite_policy` run, Kakashi `BorrowedE` (`330301` steal `950201` + `20s` restore), `dump_arena`/`restore_arena`/`resume_packets` + `60` deterministic ticks, `prebattle_selection.selected_payload` + post-chain sidecar compatibility, bit-identical `data/bangbang.sqlite3`.
  - Discovered concrete extensibility blockers for M10B+: (1) `ai/cosmetics.py` requires `skins[str(tank_id)]` entries for bot roll; (2) `battle_persistence.resume_packets()` L390 invokes `actor._cooldown(slot)` directly (not on base `TankActions`).

---

## 10. Phase 11 — Verification Matrix, TPS Benchmark, Browser Smoke Test & Next Steps
| Verification Check | Result | Scope & Measured Evidence |
|---|---|---|
| M10A + M8 + M9 Pytest (`pytest tests/test_m10a_combat_foundation.py tests/test_m8_headless_rl.py tests/test_portable_launcher.py tests/test_m9_*.py -p no:cacheprovider -q`) | **PASS** | **`32 passed, 2 subtests passed in 11.87s`** (incl. `test_m10a_combat_foundation.py` 8/8 on temp SQLite copies & `test_10_throughput_gate >= 1000 tps`). |
| Frontend Node Suites (`test_frontend_build.mjs`, `test_m10a_frontend.mjs`, `test_m9_assets.mjs`, `test_m9_maps_client.mjs`, `test_m9_settings.mjs`) | **5/5 PASS** | `ALL_M10A_FRONTEND_NODE_TESTS_OK` re-verified after final updates. |
| Vite Production Build (`npm --prefix client run build`) | **PASS** | `✓ 232 modules transformed`, built cleanly in `4.42s`. |
| Regression Suite (`python tests/regression_suite.py --mode verify --skip-golden-hash`) | **PASS** | `270` py files, `0` top cycles, `0` client cycles, `26` live URLs, `sqlite_integrity: ok`. |
| Standalone 5v5 Headless TPS (`2,000` ticks, `pvp_competitive`, loaded Windows host) | **888.79 TPS** (best) | 3-trial under background load: `795.18 / 839.11 / 695.97 tps` vs M8 baseline `1,973.23 tps`; `pytest` idle throughput gate still passed `>= 1,000 tps`. |
| Live Headless Chrome CDP Smoke Test (local HTTP+WS server on temp DB) | **PASS** | `0` uncaught JS exceptions; verified Auth/Lobby (`29` controls), Shop, Garage cosmetic skin notice, 3-level Competitive Crystals (`Thi đấu PvP (Lv1–3)`), Ranked PvP Balance V1 skill tooltip (`Mưa Sương`), and Battle HUD (`canvasCount: 2`, `E/R/Space`). Server & Chrome stopped cleanly. |
| Knowledge Graph (`graphify update .`) | **PASS** | Rebuilt `8,227` nodes, `31,443` edges, `217` communities. |

### Recommended Next Steps (M10B / M11)
1. **Re-anchor `B` calibration** on a synthetic `B0=100` median reference opponent with continuous projectile-speed sampling, and upgrade scripted bot policies for Marksmen / high-divergence kits (`15` flagged tanks) before any numeric stat tuning.
2. **Implement declarative tank extensibility hooks** documented in [DEVELOPMENT.md](../DEVELOPMENT.md) §3 (`template_repo` overlay coverage for tank/item tables, default `TankActions._cooldown`, cosmetic fallback for dev tanks, and post-chain custom tank asset sidecars).
3. **Finalize M10B competitive crystal pricing/values & hero balance passes** using calibrated `B/S/P` telemetry under `pvp_competitive`.
