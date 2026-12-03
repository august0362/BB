# M10A — Combat Rulesets, Global Caps & Balance Reference

Authoritative reference for the M10A combat foundation (`pvp_competitive` vs `pve_progression`), global combat caps, intentional cooldown reset exceptions, competitive crystals, supplementary skills, map buff drops, and Stage 2 B/S/P calibration baselines.

---

## 1. PvP/PvE Ruleset Separation & Global Combat Caps

- **Rulesets ([`ruleset.py`](../server/bangbang/engine/ruleset.py))**: `resolve_ruleset()` selects `PVP_COMPETITIVE` (`pvp_competitive`, `COMPETITIVE_TANK_LEVEL = 6`) or `PVE_PROGRESSION` (`pve_progression`) once at match creation, freezes onto `arena.ruleset` / `arena.pk['ruleset']`, and survives checkpoint save/restore (`battle_persistence.py`).
  - `pvp_competitive` disables external progression power (tank upgrades, skin stat bonuses, military rank, guild passives, PvE boosters) in memory while preserving SQLite ownership rows; skins remain cosmetic-only ([`skin_effects.py`](../server/bangbang/gameplay/modifiers/skin_effects.py)); bots obey identical rules ([`ai/loadouts.py`](../server/bangbang/ai/loadouts.py), [`headless.py`](../server/bangbang/engine/headless.py)).
- **Global Combat Caps ([`combat_math.py`](../server/bangbang/engine/combat_math.py), [`battle_runtime.py`](../server/bangbang/engine/battle_runtime.py))**:
  - **CDR**: `45%` cap (`55%` base CD floor) including flat CDR (`clamp_cooldown_floor`), while preserving §2 intentional full resets (`allow_full_reset=True`) and fixed slot-4 cooldowns.
  - **Mitigation & Universal DR**: `80%` defensive mitigation cap (`MIN_MITIGATION_MULTIPLIER = D('0.20')`) separated from offensive amps & source penalties; universal DR (e.g., `#16` Indomitable `-40%`) applies even to true damage.
  - **Healing, Shields, Speed & Crit**: Rolling 3s `70%` max-HP heal cap counting actual restored HP only; combined active shield cap `100%` max HP (specialized shields absorb before `'all'` shields ordered by earlier expiry); movement speed `[30%, 180%]` wrapped via `TankActions.__init_subclass__`; attack speed capped at `200%`; crit chance capped at `100%`, default crit multiplier `200%` capped at `250%`; PvP armor constant `K = 300`; no artificial universal CC duration cap.
- **Stat Stacking Order**: `tank_stats` → `crystal_combat.apply_flat` → `military_rank.apply_flat` → `guild_combat.apply_passives` → `booster_service.apply_flat` *(PvE only)* → `battle_levels.refresh_stats` *(maps `12, 14, 50, 169` only)*.

---

## 2. Intentional Cooldown Resets & Partial Reductions (Preserve!)

### 2.1 Intentional Full Cooldown Resets (`allow_full_reset=True` / `cooldowns[slot] = 0` or `now`)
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
| `stonegod.py` | 183 | `10` (R) | Stone storm phase transition resets R *(tank retired in M10)* |
| `thachsanh.py` | 65, 173 | `10` (R), `1` (E) | Form/buff triggers reset R (L65) and E (L173) |
| `thuytinh.py` | 261 | `10` (R) | R follow-up/recast sets `cooldowns[10] = now` |
| `zhuge.py` | 220 | `1, 2` (E, Space) | Weather switch resets E & Space |
| `zoro.py` | 47 | `1` (E) | Passive/skill `351121` trigger resets E |

*(Note: `hulu.py:121`, `joker.py:169`, `kurumi.py:217`, `pumpkin.py:213`, `sasuke.py:302`, `simayi.py:198`, and `strange.py:295` initialize `self.cooldowns = {}` in summon/clone `__init__`; `hades.py:43,67` swaps dual-form E banks; `darkknight.py:153` locks E with `2**63-1`; `noel.py:216` freezes/restores remaining cooldowns during stasis box.)*

### 2.2 Intentional Partial Cooldown Reductions (`max(now, cd - delta)`)
- `chudu.py:159` (`1,2,10`), `ghost.py:127` (`10` by 2000ms), `kurumi.py:64` (`1` by 500ms), `lubu.py:111` (`1,2,10` by 1000ms), `mermaid.py:65` (`10` by 3000ms), `minion.py:76-77` (`2,10` & `e_next_charge` by 4000ms), `naruto.py:104` (`1,2,10` by 5% base), `natsu.py:64` (by 6000ms), `nezha.py:60` (`1,10` by 800ms, `2` by 3000ms), `quanvu.py:206` (`1` by 1000ms), `spider.py:263` (by `extra`), `starlord.py:180` (`1,2,10` by `1000 * len(targets)`), `transformer.py:70` (`1` by 1200ms), `zoro.py:59` (`1,10` by 500ms), `borrowing/borrowed_e.py:201` (scaled host refund).

---

## 3. Competitive Crystals, Supplementary Skills & Map Buff V1

- **Competitive Crystals ([`competitive_crystals.json`](../server/bangbang/gameplay/data/competitive_crystals.json), [`crystal_service.py`](../server/bangbang/services/crystal_service.py), [`crystal_combat.py`](../server/bangbang/gameplay/modifiers/crystal_combat.py))**:
  - `30` unlocked slots (`10R/10Y/10B`), `14` competitive attribute types from Lv1, deterministic `Lv1→Lv3` (`60%/80%/100%`) scaling, `0%` failure rate, provisional pricing flags (`provisional: true`, `pricing_provisional: true`).
  - Complete 53-item mapping stored under `competitive_crystal_profile` without altering PvE `crystal_profile` (Lv1–5 preserved); `blue_cdr` obeys the `45%` global CDR cap.
- **16 Supplementary Skills ([`supplementary_skills.json`](../server/bangbang/gameplay/data/supplementary_skills.json), [`guild_combat.py`](../server/bangbang/gameplay/modifiers/guild_combat.py))**:
  - All `15` active skills (`1100..3300`) use fixed V1 cooldowns/values persisting across death + **`#16 Bất Khuất / Indomitable` (`3400` / `511601..511609`, fixed 60s CD)**: 4s duration, `-40%` universal incoming DR (incl. true dmg), `240u` aura reducing enemy outgoing damage by `-20%` (non-stacking).
  - Pre-battle `C322` slot 4 is unlocked in competitive mode without guild membership and locked on battle entry; Lv2–9 `Liên Xạ (1800)` / `Tán Xạ (1900)` fixed (`0.50`/`0.60` `no_proc`, non-stacking with map extra ammo `105/203`); PvE `Trừng Trị` `2,000` NPC true damage preserved.
- **Map Buff Balance V1 ([`map_buffs_v1.json`](../server/bangbang/gameplay/data/map_buffs_v1.json), [`map_objects.py`](../server/bangbang/gameplay/maps/map_objects.py))**:
  - Added competitive pickups & buffs: `494 → 30111` Fury (`+15%` outgoing dmg, 8s), `495 → 30112` Protection (`20%` incoming DR, 8s), `496 → 30113` Haste (`15%` CDR, 10s).
  - `30%` crate drops, `60s` supply drops with **5s pre-spawn warning** via `S1501 (requestId=0, errorId=3996)` `"[x,y]"`, `30s` pickup expiry, symmetric `fair_air_drops` on maps `14`, `21`, `35`, death clearing, and preserved `414` (Red Star) / `417` (Stealth).

---

## 4. Stage 2 Kaggle B/S/P Calibration Summary & Caveats

Canonical dataset artifacts live in `tools/balance/results/` (`b_calibration_*`, `s_diagnostics_*`, `p_evaluation_summary.json`, `p_matches.jsonl`, `pilot_benchmark.json`) and populate `B | S | P` columns across all 91 tanks in [`TANK_ROLE_INVENTORY.md`](TANK_ROLE_INVENTORY.md).

- **B (Base Balance — `44` configs, `1,408` matches, `864,041` ticks)**: `simple_linear` (`test RMSE = 15.1395, R² = 0.5956`) anchored on active `PHYSICAL_CARRIER_ID = 10000019` (Gundam). *Known caveats for M10B*: anchoring on Gundam (`450ms` interval, `B0=155.1`) lowers intercept to `57.55` vs `100.0` (future pass should anchor on synthetic `B0=100` median), and `log_proj_speed_ratio` is confounded by the two legacy projectile speeds (`686` physical vs `565` energy).
- **S (Skill Balance — `91` tanks, `1,680,000` ticks)** & **P (Performance — `448` matches, `358,400` ticks)**: Marksmen read negatively under scripted bots (`-23.61`) because slow skill casts interrupt fast basic attacks; `15` tanks diverge `>= 0.25` between `legacy` and `elite_v1`. Bot-policy refinement is needed before numeric tuning.
