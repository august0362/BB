# M10A Phase 1 Combat & Progression Audit

Date: 2026-12-01 *(Resolution status updated post-`7fd8cc1` / M10)*  
Scope: M7–M9 verification + read-only audit of all combat, progression, XML template, server runtime, client presentation, and bot/headless simulation systems.

> [!NOTE]
> **Post-`7fd8cc1` / M10 Status:** P0 `extra_shots()`, Phase 2 cosmetic PvP skins, Phase 4 global caps (`combat_math.py` + `battle_runtime.py`), Phase 5 Guild #16 Indomitable (`3400`), and Phase 6 map pickups `494–496` + 5s warning have been implemented. Map `14/21/35` air-drop asymmetry and Kaggle Stage 2 full B/S/P calibration remain open, and the repository currently runs with the 81-tank active roster (`10` retired in M10 Task 1). §2.3A intentional reset tables remain load-bearing.

---

## 1. M7–M9 Verification Status

| Suite | Command | Result |
|---|---|---|
| M9 Server Pytest | `pytest tests/test_m9_assets.py tests/test_m9_maps_server.py tests/test_m9_settings_server.py -q` | **PASS** — `9 passed` in 1.07s (0 failed) |
| M9 Client Node | `node tests/test_m9_assets.mjs; node tests/test_m9_maps_client.mjs; node tests/test_m9_settings.mjs` | **PASS** — `ALL_M9_ASSET_NODE_TESTS_OK`, `ALL M9.1 CLIENT MAP SELECTION TESTS PASSED (5/5)`, `M9_SETTINGS_TESTS_OK` |
| Regression Suite | `python tests/regression_suite.py --mode batch --skip-golden-hash` | **PASS** — exit 0 (`portable_check: 0`, `cpp_abi: 1`, `py_top_cycles: 0`, `client_cycles: 0`, `dist_built: true`, golden scenarios `1v1_legacy`, `5v5_legacy`, `5v5_elite` passed) |

---

## 2. Combat & Progression Systems Audit

### 2.1 Tank Definitions, Upgrades & Stat Stacking
- **XML Template Counts (`data/bangbang.sqlite3`)**:
  - `TankBaseTemplate_table.xml`: **91** rows (91 unique `nTankId`, matching `SUPPORTED_TANKS` / `tank_action_classes()` in `server/bangbang/engine/battle_runtime.py`).
  - `TankUpTemplate_table.xml`: **558** rows (**93** unique `nTankId` × 6 levels). Two IDs exist in `TankUp` but **not** `TankBase`: **`10000068`** and **`10000116`** (unreleased/deferred rows; unreachable in normal play).
  - `TankStrengthenTemplate_table.xml`: **4,048** rows (**92** unique `nTankId`).
- **Upgrades & Strengthening (`server/bangbang/services/tank_upgrade.py`, `server/bangbang/persistence/template_repo.py`)**:
  - `tank_stats(tank_id, level, strength)` loads `TankUp` row and adds the current `TankStrengthen` row (`nHpValue` -> `iHp`, `nAttackValue` -> both `iAttack` and `iEgAtk`).
  - `C204` strengthens (`stth_level += 1`), `C203` advances level (`level += 1`, resets `stth_level = 0`, recomputes military stars). Requires `nWinRate1 == 100`.
- **Base Stat Stacking Order (`battle_runtime.py:641-653`, `battle_levels.py:25-42`)**:
  1. `tank_stats(tank_id, tank_level, tank_strength)`
  2. `crystal_combat.apply_flat` (kind=1 flat crystals)
  3. `military_rank.apply_flat` (kind=1 flat military rank)
  4. `guild_combat.apply_passives` (frozen guild passive buffs `500101..508109`)
  5. `booster_service.apply_flat` (PvE-only; human players on PvE / World Boss maps)
  6. `battle_levels.refresh_stats` (Base-mode maps `12,14,50,169` only: multiplies `iHp`, `iAttack`, `iEgAtk` by `1 + fMaxHpAddRate / fAtkAddRate`).

### 2.2 Core Combat Math, Speed, Cooldowns, Buffs & CC
- **Damage, Armor & Penetration (`server/bangbang/engine/combat_math.py`, `battle_runtime.py:1359-1609`)**:
  - Default PvP/player armor constant `K = 300` (`pve_armor_constant` opt-in for PvE NPCs).
  - `effective_armor`: applies `reduction_pct` & `reduction_flat` first; if result `< 0`, penetration does **not** amplify negative armor; otherwise `max(0, a * (1 - pen_pct) - pen_flat)`.
  - `armor_multiplier`: `K / (K + a)` for `a >= 0`, `2 - K / (K - a)` for `a < 0`.
  - True damage bypasses armor, crits, outgoing/incoming general amps, and reductions, while respecting immunity and explicit `source_condition_multiplier` / `target_class_multiplier`.
  - Shields (`combat_math.apply_damage`): specialized shields absorb before `'all'` shields, ordered by `(earlier expiry, shield_id)`.
  - Healing & Wounds (`battle_runtime.py:1248-1258`): Burn/poison share one 30% wound pool; Guild Bleed wound (`510610`) blocks **100%** healing (matches updated Vietnamese tooltip, overrides legacy 50% table comment); Guild Empower (`510901`) grants `+30%` heal.
- **Confirmed Discrepancy — Attack Speed (`fire_interval`)**:
  - `combat_math.fire_interval_ms()` clamps attack speed multiplier to `[0.25, 3.0]`, **but `battle_runtime.py:860` does NOT call it**. Instead `TankActions.fire_interval()` computes `max(1, round(i_fire / max(0.01, (1 + attr_bonus((10,))) * weaken_factor)))` with **no 3.0× upper cap** and a `0.01` lower floor.
  - Subclass overrides of `fire_interval`: only `server/bangbang/gameplay/tanks/borrowing/borrowed_e.py:134` (delegates to `self._host.fire_interval(now)`).
- **Confirmed Discrepancy — Movement Speed (`_speed`)**:
  - `TankActions._speed()` (`battle_runtime.py:952-1015`): stacks speed bonuses additively (`sum(bonuses)`), takes only the strongest slow (`min(slows)`), adds flat modifiers (`30106` = `+72`), multiplies by `weaken_factor`. Has **no minimum speed floor** (can reach `0`) and **no maximum speed cap**.
  - **60 tank subclasses** override `_speed(self, now)` (most return `0` during channels/dashes/ready states or add kit-specific speed bonuses on top of `super()._speed(now)`). Any global speed cap/floor introduced in later phases must account for these overrides (especially `return 0` locks).
- **Confirmed Discrepancy — Cooldown Calculation (`skill_cooldown`)**:
  - `combat_math.cooldown_ms()` enforces a **50% CDR cap** (`min(0.50, cdr)`), **but `crystal_combat.cooldown()` (`crystal_combat.py:44-55`) does NOT call it** and enforces **no CDR cap** (`max(0, 1 - level_rate + rate)`).
  - Charge-based skills (`e_next_charge`, `space_next_charge`, `r_next_charge`) bypass `crystal_combat.cooldown()` and `battle_levels.cooldown()` when `slot` is passed (their refill timers call `skill_cooldown(dur)` with `slot=None`).
  - Guild active skill cooldown (`guild_combat.py:158`) applies **only** `military_rank.cooldown_rate(actor)` (no crystal CDR, no battle-level CDR, no 50% cap).
- **Buff Stacking, Refresh, Removal & CC (`battle_runtime.py:780-782, 885-907, 1058-1219`)**:
  - Keyed by `(target.id, template)`; `stacks` increments up to `iStackCount` (except `327113` capped at 6). `refresh=True` with same source & stack count reuses `ident` and sends `S1581` to human owner.
  - `cc_immune`: `dora_travel`, `311313`, `510711` (Guild Purify), or `nEffectType == 54` (non-slow CC immune). `cleanse()` strips `iAspect == '-1'` plus explicit marks (`344207, 344211, 368305, 368405`, Naruto `e_hits`, Dracula link/loans).

### 2.3 Intentional Cooldown Resets & Reductions in `server/bangbang/gameplay/tanks/` (Preserve in Phase 4!)

#### A. Intentional Full Cooldown Resets (`cooldowns[slot] = 0` or `= now`)
| Tank File | Line(s) | Slot(s) | Mechanic / Trigger |
|---|---|---|---|
| `angel.py` | 69 | `1` (E) | Dash/form transition resets E |
| `assassin.py` | 150 | `1, 10` (E, R) | Kill reset passive (`was_alive and not target.alive`) |
| `edwina.py` | 162 | `1` (E) | Low-MP (`mp < 10`) E channel cancel/reset |
| `ichigo.py` | 160 | `10` (R) | Bankai/form activation resets R |
| `kirito.py` | 30 | `1, 10` (E, R) | Passive proc (`371111`/`371113`) resets E & R |
| `pegasus.py` | 145 | `1` (E) | Reward/kill trigger resets E |
| `phoenix.py` | 80 | `1, 10` (E, R) | Rebirth/buff `334333` resets E & R |
| `quanvu.py` | 79, 81 | `1, 10` (E, R) | Ultimate/form state resets E and refills R charges (`r_next_charge = cooldowns[10] = 0`) |
| `simayi.py` | 52, 60 | `2` (Space) | Enemy tank kill grants 3 orbs and resets Space |
| `spider.py` | 184 | `1` (E) | Web removal/recall resets E |
| `stonegod.py` | 183 | `10` (R) | Stone storm phase transition resets R |
| `thachsanh.py` | 65, 173 | `10` (R), `1` (E) | Form/buff triggers reset R (L65) and E (L173) |
| `thuytinh.py` | 261 | `10` (R) | R follow-up/recast sets `cooldowns[10] = now` |
| `zhuge.py` | 220 | `1, 2` (E, Space) | Weather switch resets E & Space |
| `zoro.py` | 47 | `1` (E) | Passive/skill `351121` trigger resets E |

*(Note: `hulu.py:121`, `joker.py:169`, `kurumi.py:217`, `pumpkin.py:213`, `sasuke.py:302`, `simayi.py:198`, `strange.py:295` set `self.cooldowns = {}` in summon/clone `__init__`; `hades.py:43,67` swaps dual-form E banks; `darkknight.py:153` locks E with `2**63-1`; `noel.py:216` freezes/restores remaining cooldowns during stasis box.)*

#### B. Intentional Partial Cooldown Reductions (`max(now, cd - delta)`)
- `chudu.py:159` (`1,2,10`), `ghost.py:127` (`10` by 2000ms), `kurumi.py:64` (`1` by 500ms), `lubu.py:111` (`1,2,10` by 1000ms), `mermaid.py:65` (`10` by 3000ms), `minion.py:76-77` (`2,10` & `e_next_charge` by 4000ms), `naruto.py:104` (`1,2,10` by 5% base), `natsu.py:64` (by 6000ms), `nezha.py:60` (`1,10` by 800ms, `2` by 3000ms), `quanvu.py:206` (`1` by 1000ms), `spider.py:263` (by `extra`), `starlord.py:180` (`1,2,10` by `1000 * len(targets)`), `transformer.py:70` (`1` by 1200ms), `zoro.py:59` (`1,10` by 500ms), `borrowing/borrowed_e.py:201` (scaled host refund).

---

### 2.4 Crystals
- **Verified Structure (`CrystalSchemeTemplate_table.xml`, `ItemTemplate_table.xml`, `CrystalAttrTemplate_table.xml`)**:
  - **30 slots**: exactly **10 Red** (`iReuseA=2`), **10 Yellow** (`iReuseA=3`), **10 Blue** (`iReuseA=4`).
  - **53 modern crystals** (`nType=56`, `id % 10000 >= 100`) across **5 levels** (`iReuseD`): Lv1=4, Lv2=9, Lv3=13, Lv4=13, Lv5=14.
  - **15 attribute types** used by modern crystals: `[2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 16, 26, 27, 28, 29]` (matches `client/src/features/crystals/crystal_attributes.js:3` 1:1). `CrystalAttrTemplate_table.xml` has 18 total `nAttrType` values; the other 3 (`[1, 3, 14]`) are used by `MilitaryRankTemplate_table.xml`.
- **Runtime (`crystal_combat.py`)**: Flat stats (`kind=1`) applied at spawn; percent stats (`kind=2`) queried via `attr_bonus()`; CDR (`16`) in `cooldown()`; regen (`26`, every 5s) in `regenerate()`; basic crit (`27`) in `critical()`; basic/skill vamp (`28`/`29`) in `vamp()`.

### 2.5 Skin Stat Bonuses
- **Confirmed Major Discrepancy (XML & UI vs Server Combat)**:
  - `SkinQualityAttrTemplate_table.xml` and `TankSkinAttrTemplate_table.xml` exist in SQLite; `client/src/features/garage/garage.js` & `tank_ui.js` render skin stat totals; `combat_math.py:395-443` implements `OwnedSkin`, `active_skin_types()`, and `skin_bonuses()`.
  - **However, live combat NEVER applies skin stat bonuses.** `skin_effects.py` is strictly presentation-only ID translation (`skill`, `buff`, `scene`, `npc`), and neither `battle_runtime.py` nor `battle_levels.py` invokes `skin_bonuses()`. Decide in Phase 2/3 whether to wire skin bonuses into `TankActions.__init__` / `battle_levels.refresh_stats` or explicitly mark skins cosmetic-only in UI.

### 2.6 Military Rank
- **Verified (`server/bangbang/services/military_rank.py`)**:
  - Stars = `sum(max_level_per_tank - 1)` across permanent non-deferred garage tanks.
  - Cumulative sum of `MilitaryRankTemplate_table.xml` groups for thresholds `1..stars` (skipping threshold `0`, matching native UI).
  - Supports flat stats (`FLAT = {1, 3, 6, 7, 12}`) and CDR (`attr=14, kind=2`, negative fraction). Bots with `bot_military` / Gold+ ranked get `maximum_build()`.

### 2.7 Guild Passive & Active Skills (+ Phase 5 Unused IDs)
- **Passive Skills**: 9 groups (`1200, 1300, 1400, 1600, 1700, 2100, 2200` Lv1–9; `2500, 2800` Lv1–5), buffs `500101..508109`. Applied once into base stats via `guild_combat.apply_passives()` and spawned as visual-only buffs.
- **Active Skills (15 verified groups, 9 levels each)**:
  - `1100` (`510101..510109` Mưa Sương), `1500` (`510201..510209` Khiên Thép), `1800` (`510301..510309` Liên Xạ), `1900` (`510401..510409` Tán Xạ), `2000` (`510601..510609` Mất Máu), `2300` (`510701..510709` Tịnh Hóa), `2400` (`510801..510809` Suy Nhược), `2600` (`510901..510909` Cường Hóa), `2700` (`511101..511109` Bão Táp), `2750` (`511201..511209` Kim Cang Bất Hoại), `2900` (`510501..510509` Ẩn Thân), `3000` (`511001..511009` Đột Kích), `3100` (`511401..511409` Trảm Sát), `3200` (`511501..511509` Trừng Trị), `3300` (`511301..511309` Tăng Tốc Nạp).
- **CRITICAL BUG — Guild Active 1800 (Liên Xạ) & 1900 (Tán Xạ) Broken at Lv2–Lv9**:
  - In `SkillTemplate_table.xml`, Lv1–Lv9 set `fEffect` to `510301..510309` (group 1800) and `510401..510409` (group 1900).
  - `guild_combat.cast()` (`guild_combat.py:169-170`) applies `actor._buff(effect, now)` (e.g., `510309` at Lv9).
  - **Bug**: `guild_combat.extra_shots()` (`guild_combat.py:253`) only checks `actor.has_buff(510401, now)` and `actor.has_buff(510301, now)`! Consequently, **Lv2–Lv9 Liên Xạ and Tán Xạ do NOTHING** (including for all max-level marksman bots in `ai/loadouts.py`, which equip Lv9 `510309`). Fix: check `any(actor.has_buff(b, now) for b in range(510401, 510410))` / `range(510301, 510310)` (and update the exclusion list on line 260).
- **Phase 5 Unused IDs for #16 Indomitable & Codec Verification**:
  - **Recommended unused IDs**:
    - `GuildSkillTemplate_table.xml` `nGuildSkillId`: **`3400`** (all used IDs are `1100..3300`).
    - `SkillTemplate_table.xml` `nId`: **`511601..511609`** (used 51xxxx groups are `5101..5115`).
    - `BuffTemplate_table.xml` `nBuffId`: **`511601..511609`** (used 51xxxx groups are `5101..5109, 5111..5113, 5115`).
  - **Codec & UI constraints**: **NO protocol blockers.** `guild_service.py` and client UI (`guild_skills.js`, `account_ui.js`, `pve_room.js`, `selection_extras.js`) are fully data-driven from `GuildSkillTemplate_table.xml` + `SkillTemplate_table.xml` (`nType in (1, 2)` identifies active skills). Wire packing in `guild_combat.command()` (`(group << 4) | level`) and `client/src/features/rooms/loading.js:28-30` (`command >>> 4`, `command & 15`) requires only `nLevel <= 15`; `(3400 << 4) | 9 = 54409` fits in both `uint16` and `uint32`.

### 2.8 Map Pickups, Buffs & PvP `air_drops` Fairness (+ Phase 6 Unused IDs)
- **Active Pickups (`server/bangbang/gameplay/maps/map_objects.py:16, 285, 320-340`)**:
  - `PICKUPS = (105, 106, 412, 413, 414, 417, 418)` + `30110` (150 EXP on base maps `12,14,50,169`).
  - **Pickup `414` (Red Star / `hongxing.png`)**: Applies 3 permanent-until-death buffs: `30102` (`nEffectType=23`, `valA=4`, pierces map shield `30101`), `30108` (`+5%` physical ATK, `offline_empty_buff.png`), `30109` (`+5%` energy ATK, `offline_empty_buff.png`). `remove_buff(30102)` properly cascades removal of `30108, 30109` (`battle_runtime.py:1217-1218`).
  - **Pickup `417` (Stealth / `weizhuang.png`)**: Applies `30105` (`nEffectType=26`, `iPersistTime=10000`, `fEffectValA=None`). Broken on attack/skill cast in `battle_runtime.py:2016-2017` and bot AI (`legacy_policy.py:606, 639`). On client (`combat_state.js:1072`), `effect === 26` sets `flags.invisible = true` (`flags.sneak` stays `false` since `fEffectValA !== 1`).
- **Client Rendering Requirement (`client/src/rendering/scene_items.js:16-21, 91-105`)**:
  - `SceneItemRenderer` requires **BOTH** a `SceneItem_Templet.xml` (`nItemId`) entry **AND** a `PropsTemplate_table.xml` (`nTemplateId`, setting `template.prop.exists === true`) entry for any pickup to render. All 8 existing pickups (`105,106,412,413,414,417,418,30110`) exist in both tables.
- **Phase 6 Unused IDs for Fury / Protection / Haste**:
  - **Pickup Template IDs** (unused in **both** `SceneItem_Templet.xml` and `PropsTemplate_table.xml`): **`494, 495, 496`** (free range `494..500`).
  - **Buff Template IDs** (unused in `BuffTemplate_table.xml`): **`30111, 30112, 30113`** (`30110` is also free in `BuffTemplate`, though `30110` is used as a SceneItem/Prop ID for EXP pickup, so starting buffs at `30111` avoids cross-table ID confusion).
- **PvP `air_drops` Team-Fairness Audit (Active air-drop maps: `4,12,14,17,21,30,40,34,35,36,50,70,169`)**:
  - Balanced (`|avg_d1 - avg_d2| <= 48` & symmetric count): Maps `4` (`0.0`), `12` (`-35.1`), `17` (`-5.9`), `30` (`-30.9`), `40` (`0.0`), `34` (`+39.5`), `36` (`+45.2`), `50` (`+47.0`), `70` (`0.0`), `169` (`+12.6`).
  - **Asymmetric Maps (favoring Camp 2)**:
    - **Map `14`** (`diff = +116.5`, 4 drops): `[2508, 828]` is `d1=2132` vs `d2=515` (`+1616` closer to Camp 2), whereas `[852, 1356]` is `d1=515` vs `d2=1724` (`-1209`), leaving Camp 2 closer on average by `116.5` units.
    - **Map `21`** (`diff = +75.9`, 3 drops: `c1=1, c2=2`): center drop `[1092, 708]` is `d1=965` vs `d2=881` (`+84`), and `[1932, 228]` (`+719`) vs `[228, 1212]` (`-575`) are not mirrored relative to spawns `(300,156)` / `(1860,1140)`.
    - **Map `35`** (`diff = +35.0`, 3 drops: `c1=0, c2=2, eq=1`): all 3 drops are slightly closer to Camp 2 (`+51`, `+43`, `+12`).

### 2.9 PvE Boosters, Battle Levels, Bot Loadouts & Headless Sim
- **PvE Boosters (`booster_service.py`)**: Strictly gated by `is_pve(room)` (`room_type == 4` on `PVE_MAPS` or `room_type == 7` on `40002`); never leaks into PvP.
- **Battle Levels (`battle_levels.py`)**: Active only on base-mode maps `(12, 14, 50, 169)`, Lv1–20. Properly scales `actor.max_hp`, `actor.hp`, and Nezha's saved `form['max_hp']` on level-up.
- **Bot Loadouts & Headless Sim (`ai/loadouts.py`, `engine/headless.py`)**:
  - Bots use level-5 recommended crystals (with explicit fallbacks for `10000002 -> 10000032`, `10000098 -> 10000086`, and combined armor `[(2,1)] -> 5650205`), max-level Guild skills by role (`tank: 1500`, `support: 1100`, `marksman: 1800`, `assassin: 3100`, `caster: 3300`, `fighter: 2600`), and `military_rank.maximum_build()`.
  - Because `marksman` bots equip Lv9 `1800` (`510309`), they are directly impacted by the `guild_combat.extra_shots()` bug above!
  - `HeadlessMatchConfig` supports independent `bot_*` and `rl_*` toggles for guild/crystals/military and warms all caches with zero runtime SQLite/socket I/O.

---

## 3. Confirmed Issues & Recommended Changes (Action Summary)

| Priority | Area | Audit Finding & Status (`7fd8cc1` / M10) | Affected Module(s) |
|---|---|---|---|
| **P0 (Resolved in `7fd8cc1`)** | Guild Active 1800 / 1900 | `extra_shots()` fixed to check `510301..510309` and `510401..510409` across Lv1–Lv9. | `server/bangbang/gameplay/modifiers/guild_combat.py` |
| **P1 (Resolved in `7fd8cc1`)** | Skin Stat Bonuses | PvP ruleset (`pvp_competitive`) keeps skins cosmetic-only and surfaces UI notices (`selection_info.js`, `garage.js`). | `ruleset.py`, `battle_runtime.py`, `skin_effects.py` |
| **P1 (Resolved in `7fd8cc1`)** | CDR & Attack Speed Caps | Global caps unified via `combat_math.py`, `battle_runtime.py`, and `TankActions.__init_subclass__` (`_speed` `[30%, 180%]`). | `combat_math.py`, `crystal_combat.py`, `battle_runtime.py` |
| **P2 (Open)** | PvP `air_drops` Symmetry | Maps `14` (`+116.5`), `21` (`+75.9`), `35` (`c1=0, c2=2`) favor Camp 2; unadjusted. | Map geometry data for maps `14, 21, 35` |
| **Phase 4 Guard (Active)** | Cooldown Resets | Preserve all 15 intentional full-reset tank kits listed in §2.3A (`apocalypse` / `stonegod` retired in M10). | `server/bangbang/gameplay/tanks/*.py` |
| **Phase 5 (Resolved in `7fd8cc1`)** | Guild Active #16 Indomitable | Implemented with `nGuildSkillId=3400`, `SkillTemplate=511601..511609`, `BuffTemplate=511601..511609` via overlays. | `template_repo.py`, `guild_combat.py`, `m10a_combat_overlay.js` |
| **Phase 6 (Resolved in `7fd8cc1`)** | Map Pickups (Fury/Prot/Haste) | Implemented with pickup IDs `494, 495, 496` + buff IDs `30111, 30112, 30113` + 5s `S1501(0, 3996)` warning. | `map_objects.py`, `battle_runtime.py`, `scene_items.js` |
