# Bang Bang — Rework Batch 01: Saiyan Evolution & Gear/Haki

Songoku V2 is implemented in M12.1 with provisional tuning. Luffy remains at the approved design stage.
**Scope:** M10B, first rework batch. Preserve existing game engine, 2D renderer, PvP/PvE separation and M10A global combat rules.

## 1. Decisions and scope

| Tank | ID | Decision |
|---|---|---|
| Teddy Bear | 10000032 | **Retired in M10 — planned rework cancelled.** |
| Bọt Biển (Sponge) | 10000045 | Retain current kit. Do not add Soap Slide R. |
| Superman | 10000053 | **Retired in M10 — planned rework cancelled.** |
| Iron Man | 10000001 | **Retired in M10 — planned rework cancelled.** |
| Apocalypse / Strike | 10000072 | **Retired in M10 — planned rework cancelled.** |
| Songoku | 10000042 | M12.1 implements persistent in-match Saiyan Evolution, Kamehameha, and stage-dependent visuals. |
| Luffy | 10000046 | Rework specification approved (pending implementation): two-stage E, Gear progression, contextual Haki R, stage-dependent visuals. |

In M10 Task 1, Teddy Bear (`10000032`), Superman (`10000053`), Iron Man (`10000001`), and Apocalypse / Strike (`10000072`) were retired from the active 81-tank roster and all planned reworks for them were cancelled. Sponge (`10000045`) retains its current kit without adding Soap Slide R.

## 2. Songoku — Saiyan Evolution

**Identity:** Energy-based fighter with teleportation, escalating in-match power and increasingly large energy projectiles. No new mana system.

### 2.1 Original baseline

Source: [songoku_actions.py](https://github.com/VuongGiaKayn98/BangBang_Offline/blob/main/server/songoku_actions.py), original `main`, plus `data/xmlpack/BuffTemplate_table.xml`. Re-audit migrated local code before implementation.

- Basic attack: energy damage; existing form-dependent damage multiplier.
- Passive: +20/40/60% attack speed with 1/2/3 nearby enemy tanks within 432 while not transformed.
- E: teleport to ally or enemy within 432 after 1s; enemy hit 200% effective EATK and stun 1s; CD 6s.
- Space: 200% effective EATK in radius 144, push enemies 144 units, transform for 12s based on enemy count at cast time. Existing SSJ1–4 total outgoing power factors 2.0/2.1/2.3/2.5; reductions 10/20/40/60%; move speed +10/20/40/60%.
- No R.

### 2.2 Target kit

| Slot | Design |
|---|---|
| Passive | Retain nearby-enemy attack-speed identity. Recalibrate magnitude and interaction with permanent forms; do not disable it for the rest of the match inadvertently. |
| Basic | Ki projectile; increase visible size and collision width by form, subject to calibration. |
| E | Instant Transmission: teleport to ally/enemy; preserve targeting and valid destination rules. Existing damage/CD/stun serve as initial baseline. Candidate preparation 0.6s instead of 1s (not final). |
| Space | Kamehameha: charged directional beam, multi-target, interruptible during preparation. |
| R | Saiyan Evolution: unlock next eligible SSJ form in sequence; persistent until match ends. Move the old transformation burst to R as a candidate, with separately calibrated damage/push. |

### 2.3 Evolution rules

| Form | Non-level map (elapsed match time) | Level-enabled map (in-match level) |
|---|---:|---:|
| Base | Start | 1 |
| SSJ1 | 1 min | 4 |
| SSJ2 | 3 min | 8 |
| SSJ3 | 5 min | 12 |
| SSJ4 | 7 min | 16 |

- These thresholds are proposed, not finalized. Match time starts at battle start, not lobby creation.
- Select progression rule based on map/mode before battle. Use **in-match** level, not garage/account level. No external PvP advantage.
- R advances one eligible form at a time; display current/next form and eligibility. Prevent repeated activation farming the transformation burst. Exact evolution lockout and combat restrictions to settle during implementation design.
- Keep acquired forms across death; reset at next match. Reconnect/checkpoint must preserve current form and progression.
- Permanent forms require smaller power bonuses than original temporary 2–2.5x multipliers. Do not carry original form multipliers unchanged into this kit. Exact basic damage, armor, movement, E power and passive interaction await B/S/P.
- SSJ1–4 only for this batch. Blue, Ultra Instinct and other forms deferred.

### 2.4 Kamehameha (Space): candidate parameters

| Form | Beam width | Range | Raw damage coefficient |
|---|---:|---:|---:|
| Base | 72 | 480 | 220% EATK |
| SSJ1 | 96 | 528 | 250% EATK |
| SSJ2 | 120 | 576 | 280% EATK |
| SSJ3 | 144 | 624 | 320% EATK |
| SSJ4 | 168 | 672 | 360% EATK |

All values provisional. Use ordinary energy armor and damage pipeline. Do not double-count form scaling (beam coefficients already scale with form; explicitly define EATK reference and any other modifiers). Charged cast, interruptible by applicable hard CC; one damage application per target per cast unless a separately approved channel design replaces it. Initial candidate preparation 0.65s; cooldown to tune (current Space baseline 20s). Decide wall interaction explicitly, with consistent preview and collision. No final global cooldown reduction exemption.

### 2.5 Visual evolution (required)

| Form | Character/tank presentation | Basic Ki / Kamehameha |
|---|---|---|
| Base | Original tank appearance, subtle Ki glow | Small blue-white projectile and beam |
| SSJ1 | Golden aura / gold-accented form sprite | Larger projectile and golden-edged energy effects |
| SSJ2 | Stronger golden aura, intermittent lightning | Wider beam, lightning accents |
| SSJ3 | Distinct silhouette/form artwork, dense golden aura | Stronger charge, wider and longer beam |
| SSJ4 | Distinct red/black Saiyan-inspired form, red-gold aura | Largest beam, distinctive red/gold outer energy with readable core |

Visual choices are candidate art direction, not claims about existing assets. Use available form sprites if they exist; otherwise create compatible original tank sprites/overlays. Transform animation, aura, charge, projectile, impact, sound, ability icon and HUD should reflect current form. Show truthful beam width and range; no cosmetic size mismatch with hit detection. E teleport can use stage-colored energy trails without changing movement rules.

### 2.6 M12.1 implementation

- **Saiyan Rage** grants 20% attack speed per enemy tank within 432, up to three stacks and subject to the global attack-speed cap. The passive works at every stage.
- **Ki Blast** uses the original projectile. Base through SSJ4 apply width scales of 1.00, 1.12, 1.25, 1.40, and 1.55 to the visible 28-pixel width and collision. Damage is 100%, 104%, 108%, 112%, and 116% EATK. Evolution grants these basic-attack bonuses independently of E, Space, and R damage.
- **Instant Transmission** has 432 range, 0.6s preparation, and a 6s base cooldown. Enemy targets take 200% EATK and 1s stun. Allied targets take neither effect.
- **Kamehameha** uses the table in §2.4, with 0.65s interruptible charge and a 20s base cooldown. The golden beam starts at the selected appearance's muzzle. Its centerline stops at solid and water walls. Combat checks target centers against the resulting strip once, at release.
- **Saiyan Evolution** uses the thresholds in §2.3. R advances one stage and has a 1s base lockout. The burst deals 75% EATK within 144 and pushes targets by up to 72. The stage lasts through death, round resets, and reconnect within the match. SSJ4 has no further activation.

Install the local artwork with `python tools/tank_sdk/import_songoku_v2.py`. The command verifies the supplied `assets/tanks/New version/songoku_v2.zip` and installs its V2 additions under the existing organized Songoku directory. The private archive and artwork follow the repository's asset provenance rules. `BB_ORGANIZED_ASSETS_MODE=off` disables the V2 artwork override. To roll back the full rework, revert the combat commit and then the asset integration commit.

## 3. Luffy — Gear & Haki

**Identity:** Physical fighter with rubber mobility, positional knockback, stage-dependent attacks and temporary Haki combat enhancement. Progression is an in-match game design, not a claim that the anime requires Gear levels to unlock Haki.

### 3.1 Original baseline

Source: [luffy_actions.py](https://github.com/VuongGiaKayn98/BangBang_Offline/blob/main/server/luffy_actions.py), original `main`, plus buff XML.

- Basic attack: 100% ATK.
- Passive: taking HP loss that leaves HP below 40%, if ready, sets HP floor to 1 for trigger hit and applies original immunity buff (3s); internal cooldown 30s.
- E: 124% ATK in strip length 360/width parameter 72; push 240; collision with wall/tank adds damage equal to 5% max HP of pushed target and 1s stun via buff, bounded collision handling; CD 8s.
- Space: five 91% ATK hits over 1s (455% total), cone length 360, angle parameter 60, root effects; stationary channel, interruptible according to existing rules; CD 25s.
- No R.

### 3.2 Target kit

| Slot | Design |
|---|---|
| Passive | Retain rubber-body survival identity. Existing 3s immunity and 30s ICD are baseline, not guaranteed final values; validate against expanded kit. |
| Basic | Rubber punches, visibly change with Gear and Haki. |
| E | Rubber Rush: E1 fast dash, E2 rubber punch/knockback. |
| Space | Barrage: retain five-hit concept; Gear changes cadence/reach/area as appropriate. |
| R | Out of combat: Gear evolution. In combat: Haki activation. |

### 3.3 E — Rubber Rush

- E1: fast directional dash, candidate distance 336, can be used to engage, evade or retreat. Respect map bounds and collision; no automatic immunity or wall traversal.
- E2: recast within 3s to launch extended punch; preserve knockback and bounded wall/tank collision mechanism from original E. Start with existing punch coefficient/collision damage for testing.
- Initial CD candidate 8s after E2 or recast expiry. No repeated free dash. Recast expiry/death/interrupt behavior must be explicit.
- Gear-specific visual and mechanical variations below. Exact dash speed/range, punch width/range and recovery timing need calibration.

### 3.4 Contextual R

When R is pressed, resolve state server-side:

- **Out of combat:** advance one Gear if eligible; otherwise show requirement and do not consume the ability. Use elapsed battle time on non-level maps and in-match level on level maps as a proposed progression policy; exact Luffy thresholds not yet agreed. Acquired Gear persists in this match (candidate, consistent with progression direction), survives death, and resets on match end.
- **In combat:** activate Haki tier appropriate to current Gear, if ready. Candidate duration 6s and CD 18s.
- Candidate combat predicate: dealt or received qualifying hostile damage in past 4s, OR team-visible enemy tank within 480. Do not reveal hidden enemy presence via R mode. Distinguish NPC/objects/periodic damage consistently with mode rules; finalize predicate and behavior during combat-state changes.
- Maintain distinct evolution eligibility and Haki cooldown state so mode switching cannot bypass cooldowns. HUD shows which action R will perform and why it is unavailable. Form/Haki state and timers are authoritative and persist correctly across reconnect.

### 3.5 Gear progression

| Stage | Distinct identity | Candidate skill change | Required visible distinction |
|---|---|---|---|
| Base / Gear 1 (game label) | Basic rubber fighter | E1 dash + E2 punch; standard barrage | Original appearance, elastic arm effects |
| Gear 2 | Speed | Longer/faster E1, faster Space hits | Red/pink glow, steam, speed streaks, rapid punches |
| Gear 3 | Strength | Enlarged E2 fist, stronger positional knockback | Giant fist projectile/impact and heavier animation |
| Gear 4 | Strength + mobility | Fast approach, wider E2 punch/area | Distinct Boundman-inspired silhouette, Haki patterns, rebound effects |
| Gear 5 | Future expansion | Out of scope | Out of scope |

Gear 1 is a convenience label for ordinary Luffy, not a formal anime transformation. Gear 2–4 effects replace earlier stage profiles, not indiscriminately stack every stat. Keep a meaningful weakness and counterplay per stage. Do not add separate mana or a complex skill tree. Gear 5 deferred. Candidate faster barrage for Gear 2: 5 hits in 0.75s, no automatic damage increase; final tuning pending.

### 3.6 Haki progression

| Stage eligibility | Haki effect (provisional) | Visual effect |
|---|---|---|
| Base / Gear 1–2 | Armament Haki: +20% physical penetration (percentage penetration, not flat 20), 15% physical damage reduction | Black-coated fist, black highlights |
| Gear 3 | Advanced Armament: +30% physical penetration replaces +20%; E2 and Space damage enhancement, coefficient TBD | Black coating with colored aura, stronger impact |
| Gear 4 | Armament plus Conqueror's Haki: one activation pulse, radius 216, stun 0.75s; retain appropriate Armament tier | Black/red lightning, visible activation shockwave and empowered punches |

- No repeated Conqueror stun per hit. Respect CC immunity, targeting and damage-reduction rules.
- Haki is temporary, Gear is persistent; visuals must layer correctly and clear at Haki expiry. Do not unintentionally lose Gear on Haki expiry or death.
- Armor penetration cannot create or worsen negative armor per M10A rules. Respect shared mitigation/CDR/speed/fire-rate/healing/shield caps.
- Exact advanced Haki bonuses, stacking and cooldowns are not final. No automatic all-damage immunity from Haki.

## 4. Shared implementation and art requirements

- Reuse existing TankActions, registry, event queue, buff/skill XML, projectile, collision, renderer, animation, cooldown and NPC/bot interfaces where suitable. R is slot 10 in existing protocol; allocate collision-free skill/buff/effect IDs via actual catalog audit. Do not invent IDs in this design file.
- Keep stable tank IDs, inventories, skins and ownership; preserve external contracts and public URLs. Do not remove retained tanks.
- Stage changes must be visible to all clients: tank sprite/overlay, aura, projectile and hit effect, icons, tooltip, sound and HUD. Clearly display evolution progress and R availability. Reuse sprites/atlases and existing effects before making new assets. Avoid a second renderer, real-time 3D migration, new framework or universal evolution DSL. New 3D art may be rendered offline to compatible 2D assets if actually needed.
- Cosmetic effects must not alter combat independently. Visible hitboxes, timing and server-side geometry must match. Respect low-quality graphics settings without hiding critical telegraphs. Ensure sprites and assets work in garage/shop and battle; no unnecessary large asset payload.
- Same authoritative battle engine for human play, bot play and headless simulation. Bots need legal actions, form-aware decision policy, and proper R context; no omniscient detection of stealth.
- Calibrate with B/S/P after M10A; B remains base stats, S/P capture progression and skills. Evaluate early/mid/late game separately, elapsed match length, level modes, skill usability, damage/healing/mitigation, role contribution and counterplay. Do not infer balance from form counts alone. Avoid permanent power creep.
- Use targeted regression tests and actual browser playtests: evolution eligibility and ordering, map-specific progression, death/respawn/reconnect, Haki state transitions, E recast/expiry, no hidden-information leak, wall/collision rules, caps, multi-hit budget, visual/audio cleanup, input/HUD, bot competence, deterministic headless parity, asset validity and performance.
- Before implementation, re-audit current migrated local repository and M10A status. No production deployment or unapproved changes implied by this document.

## 5. Open decisions for numerical balancing

1. Final Songoku form thresholds, permanent stat multipliers and evolution-burst behavior.
2. Final beam charge/cooldown, exact wall rules and stage-dependent basic projectile hitbox widths.
3. Luffy Gear eligibility thresholds, evolution restrictions, exact per-stage E/Space profiles and Gear persistence semantics confirmation.
4. Haki cooldown/duration, advanced damage coefficients, combat-state edges and passive survival tuning.
5. Exact art assets available in the original/migrated repository; new art/animation only if needed.

**User-approved direction:** Rework only Songoku and Luffy in Batch 01; both must visibly change effects as they upgrade. Teddy Bear (`10000032`), Superman (`10000053`), Iron Man (`10000001`), and Apocalypse / Strike (`10000072`) were retired in M10 and their reworks cancelled; Bọt Biển (`10000045`) stays as-is. Numerical balance follows simulation and human playtests.
