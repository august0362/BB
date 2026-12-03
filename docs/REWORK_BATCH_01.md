# Bang Bang — Rework Batch 01: Saiyan Evolution & Gear/Haki

Songoku V2 (`10000042`) and Luffy M12 (`10000046`) are implemented locally with provisional tuning, preserving M10A PvP/PvE separation, global combat caps, and post-chain organized artwork overrides.

## 1. Scope & Decisions

| Tank | ID | Decision |
|---|---|---|
| Teddy Bear | 10000032 | Retired in M10 — planned rework cancelled |
| Bọt Biển (Sponge) | 10000045 | Retain current kit (no Soap Slide R) |
| Superman | 10000053 | Retired in M10 — planned rework cancelled |
| Iron Man | 10000001 | Retired in M10 — planned rework cancelled |
| Apocalypse / Strike | 10000072 | Retired in M10 — planned rework cancelled |
| Songoku | 10000042 | **M12.1 active locally**: persistent Saiyan Evolution, Kamehameha, stage visuals |
| Luffy | 10000046 | **M12 active locally**: 2-stage E, Gear progression, contextual Haki R, V2 visuals |

---

## 2. Songoku — Saiyan Evolution

**Identity:** Energy fighter with Instant Transmission teleportation, escalating persistent forms, and larger Ki attacks (no new mana system).

### 2.1 Original Baseline (Pre-Rework Reference)
- Basic: energy damage, form multiplier; Passive: `+20/40/60%` attack speed with 1/2/3 enemies within `432` while untransformed; E: 1s prep teleport within `432`, `200%` EATK + 1s stun, 6s CD; Space: 12s SSJ1–4 transform burst (`144` radius, `200%` EATK, push `144`, `2.0–2.5×` power); no R.

### 2.2 Active M12.1 Kit & Evolution Rules
| Slot / Form | Specification |
|---|---|
| **Passive (Saiyan Rage)** | `+20%` attack speed per enemy tank within `432` (up to 3 stacks, subject to global AS cap); active at every stage. |
| **Basic (Ki Blast)** | Visible `28px` width & collision scale `1.00 / 1.12 / 1.25 / 1.40 / 1.55`; damage `100% / 104% / 108% / 112% / 116%` EATK across Base → SSJ4. |
| **E (Instant Transmission)** | `432` range, `0.6s` prep, `6s` base CD. Enemy targets take `200%` EATK + `1s` stun; allied targets take neither. |
| **Space (Kamehameha)** | `0.65s` interruptible charge, `20s` base CD, beam stops at solid/water walls; single damage check per target along the strip at release (table below). |
| **R (Saiyan Evolution)** | Unlocks next stage once elapsed time reaches threshold (`1s` base lockout; burst `75%` EATK within `144` radius, push up to `72`). Persists through death, rounds & reconnect; SSJ4 has no further activation. |

| Form | Elapsed Time | Kamehameha Width | Range | Raw Damage | Visual Evolution |
|---|---:|---:|---:|---:|---|
| **Base** | Start | 72 | 480 | 220% EATK | Subtle Ki glow, small blue-white beam |
| **SSJ1** | 15 s | 96 | 528 | 250% EATK | Golden aura/accents, larger Ki & beam |
| **SSJ2** | 35 s | 120 | 576 | 280% EATK | Stronger golden aura + lightning sparks |
| **SSJ3** | 60 s | 144 | 624 | 320% EATK | Distinct silhouette/aura, dense wide charge |
| **SSJ4** | 90 s | 168 | 672 | 360% EATK | Red/black form & red-gold aura/beam |

- **Artwork Install:** `python tools/tank_sdk/import_songoku_v2.py` verifies `assets/tanks/New version/songoku_v2.zip` and installs stage visuals under `assets/tanks/songoku/` (`BB_ORGANIZED_ASSETS_MODE=off` disables the override).

---

## 3. Luffy — Gear & Haki

**Identity:** Physical fighter with rubber dash/knockback mobility, sustained energy-bar gatling barrage, and contextual Haki / Gear evolution.

### 3.1 Original Baseline (Pre-Rework Reference)
- Basic: `100%` ATK; Passive: lethal HP-below-40% survival floor to 1 HP + 3s immunity (`30s` internal CD); E: `124%` ATK strip (`360×72`), push `240` + 5% target max-HP collision bonus & 1s stun, 8s CD; Space: 5 hits × `91%` ATK (`455%` total) over 1s, 25s CD; no R.

### 3.2 Active M12 Kit & Rules
| Slot | Design & Runtime Rules |
|---|---|
| **Passive** | Rubber survival identity: `3s` immunity, `30s` internal cooldown. |
| **Basic** | Rubber punches scaled in speed, damage & visuals by active Gear and Haki. |
| **E (Rubber Rush)** | **E1**: directional dash (no immunity, stops at bounds/blockers). **E2** (`3s` recast window): rubber punch/knockback with end stun; wall/tank collisions deal bonus damage + `1s` stun. `8s` CD starts when E2 fires, expires, or death closes recast. |
| **Space (Gatling)** | Hold to root Luffy and consume a 100-pt energy bar (`20/s` regen outside barrage, `25s` CD); punch reach and cone fan out as hold continues, with micro-gaps in root. |
| **R (Gear / Haki)** | Starts as **Haki** (`6s` duration, `18s` base CD continues running) and switches to **Gear Evolution** at time milestones (usable in combat, persists across death/rounds/reconnect; at Gear 4 stays Haki). |

| Gear | Elapsed Time | Walk Mult | Basic Speed / Dmg | E1 Dist / Speed | E2 Reach / Width / Push | E2 Dmg / Stun | Full Space (Duration, Hits × ATK) |
|---|---:|---:|---:|---:|---:|---|---:|
| **Base** | Start | 1.00 | 1.00 / 1.00 | 336 / 1050 | 360 / 72 / 240 | 144% ATK / 300 ms | 2.80 s, 14 × 32.5% |
| **Gear 2** | 30 s | 1.12 | 1.25 / 1.00 | 380 / 1540 | 375 / 80 / 220 | 150% ATK / 280 ms | 2.24 s, 16 × 32.5% |
| **Gear 3** | 1 min 10 s | 0.96 | 0.90 / 1.12 | 336 / 875 | 400 / 118 / 285 | 180% ATK / 480 ms | 2.52 s, 14 × 44% |
| **Gear 4** | 2 min | 1.16 | 1.40 / 1.16 | 408 / 1730 | 420 / 104 / 265 | 168% ATK / 400 ms | 2.00 s, 20 × 38% |

| Haki Tier | Effect (Provisional) | Visual Effect |
|---|---|---|
| **Base / Gear 1–2** | Armament: `+20%` % physical pen (never creates negative armor), `15%` physical DR | Black-coated fists & highlights |
| **Gear 3** | Advanced Armament: `+30%` % physical pen, `15%` physical DR | Black coating + colored aura, stronger impact |
| **Gear 4** | Armament + Conqueror's: 1 activation pulse (`216` radius, `0.75s` stun; respects CC immunity) + `+30%` % pen & `15%` DR | Black/red lightning, activation shockwave |

- Provisional profiles live in [`luffy_data.py`](../server/bangbang/gameplay/tanks/luffy_data.py).
- **Artwork Install:** `python tools/tank_sdk/import_luffy_v2.py` verifies `assets/tanks/New version/luffy_v2.zip` and activates V2 form bindings under `assets/tanks/luffy/` (`BB_ORGANIZED_ASSETS_MODE=off` disables the override).

---

## 4. Shared Engine Constraints & Open Numerical Decisions

- Reuse `TankActions`, `REGISTRY`, packet slots (`R = slot 10`), global combat caps (mitigation/CDR/speed/attack-speed/healing/shield/non-negative armor pen), checkpoint/reconnect persistence, identical bot/headless rules (no stealth leaks), and truthful server vs client hitboxes.
- **Open items for final B/S/P & playtest tuning:**
  1. Final Songoku evolution thresholds, permanent multipliers, and burst values.
  2. Final Kamehameha charge/cooldown, exact wall rules, and per-stage Ki hitbox widths.
  3. Luffy Gear time milestones, evolution lockouts, and per-stage E/Space profiles.
  4. Haki cooldown/duration, Conqueror's values, and passive survival edge tuning.
  5. Final art polish/replacement scope once live playtest feedback is collected.
