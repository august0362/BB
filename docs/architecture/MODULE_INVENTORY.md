# BangBang HTML5 Offline — Complete Module Inventory

Generated directly from repository AST/file inspection. Every file in `server/`, `server/native/`, `www/html5/`, `www/admin/`, `data/`, `runtime/`, and deployment root is accounted for.

## 1. Repository Overview

| Subsystem | File Count | Total Size / LOC | Notes |
|---|---:|---:|---|
| Python Backend (`server/*.py`) | 236 | 56,168 LOC / 2.77 MB | Flat layout; 93 `*_actions.py`, 20 `bot_ai*.py`, 32 `pve_*.py` |
| Server JSON Configs (`server/*.json`) | 5 | 286.1 KB | Shop, PvE balance, Bot cosmetics, World Boss |
| Native C++ (`server/native/*`) | 7 | 3.13 MB | `bb_geometry.dll`, `_bb_checkpoint.pyd`, `.so`, `.cpp`, manifest |
| Frontend JS (`www/html5/*.js`) | 175 | 30,112 LOC / 1.92 MB | 152 of 175 files milestone-prefixed (`m*`) |
| Frontend CSS (`www/html5/*.css`) | 34 | 1,618 LOC / 185.8 KB | 26 loaded via `index.html`, others dynamically/unused |
| Frontend JSON Catalogs (`www/html5/*.json`) | 48 | 153.35 MB | Largest: `m81314_assets_catalog.json` (60.44 MB) |
| Admin Buff UI (`www/admin/*`) | 5 | 60.4 KB | Loopback gift-mail & account management |
| Bundled Runtime (`runtime/`) | 36 | 20.35 MB | Portable CPython 3.13.15 x64 + `state/ready.json` |
| Database & Keys (`data/`) | 4 | 13.18 MB | `bangbang.sqlite3` (WAL) + `admin_buff.key` |
| Deployment Root | 4 | 12.7 KB | `Choi_Ngay.bat`, `README.md`, `.gitignore`, `.gitattributes` |

## 2. Python Backend Modules (`server/*.py` — 236 Modules)

### 2.1 Entrypoints & Boot (3 files, 576 LOC)

| Path | LOC | Responsibility | Key Local Dependencies | Proposed Owner |
|---|---:|---|---|---|
| `server/admin_buff_launcher.py` | 56 | Explicit Windows local-admin launcher; never grants or bypasses startup checks. | `app` | `server/bangbang/application/` |
| `server/app.py` | 365 | Bang Bang Private — HTTP + login + static + start policy/socket threads. | `admin_buff, auth_store, bot_setup, capi, character_info, characters...` | `server/bangbang/application/` |
| `server/portable_launcher.py` | 155 | Portable entry point. Run with the bundled interpreter; no global Python/pip. | `app, cpp_backend` | `server/bangbang/application/` |

### 2.2 Network & HTTP/WS/TCP Transport (6 files, 3,375 LOC)

| Path | LOC | Responsibility | Key Local Dependencies | Proposed Owner |
|---|---:|---|---|---|
| `server/admin_buff.py` | 471 | Explicitly enabled, same-origin loopback-only offline gift-mail admin API. | `admin_accounts, mail_rewards, offline_mail, server_logging, storage` | `server/bangbang/network/` |
| `server/capi.py` | 90 | Replay netzone /capi HTTP bootstrap. Combat is still TCP :49119. | `character_info, cosmetic_shop, guild_protocol, normal_shop, storage` | `server/bangbang/network/` |
| `server/html5_bridge.py` | 763 | HTML5 browser transport for the existing Bang Bang AUTH/GATE/CHAT server. | `characters, economy_actions, multiplayer_rooms, normal_shop, offline_mail, pve_catalog...` | `server/bangbang/network/` |
| `server/policy.py` | 53 | Flash socket policy — ports 843 and 41843 (xmlsocket://host:41843). | `server_logging` | `server/bangbang/network/` |
| `server/server_logging.py` | 67 | Optional diagnostic files, controlled by the authenticated local admin. | `—` | `server/bangbang/network/` |
| `server/sixcube_server.py` | 1931 | Sixcube Full TCP Server for Bang Bang Private. | `battle_entry, battle_persistence, battle_runtime, boosters, bot_cosmetics, bot_policy...` | `server/bangbang/network/` |

### 2.3 Persistence & Database (4 files, 884 LOC)

| Path | LOC | Responsibility | Key Local Dependencies | Proposed Owner |
|---|---:|---|---|---|
| `server/auth_store.py` | 97 | Existing local web login semantics, persisted transactionally in SQLite. | `account_lifecycle, storage` | `server/bangbang/persistence/` |
| `server/battle_persistence.py` | 474 | Versioned data-only checkpoints; no pickle, sockets or executable callbacks. | `base_mode, battle_levels, battle_participants, battle_runtime, borrowed_e, combat_math...` | `server/bangbang/persistence/` |
| `server/storage.py` | 162 | SQLite persistence. Legacy files are import sources, never runtime fallbacks. | `—` | `server/bangbang/persistence/` |
| `server/storage_import.py` | 151 | Transactional, one-time import of the existing local server data. | `storage` | `server/bangbang/persistence/` |

### 2.4 Native C++ Acceleration (1 files, 326 LOC)

| Path | LOC | Responsibility | Key Local Dependencies | Proposed Owner |
|---|---:|---|---|---|
| `server/cpp_backend.py` | 326 | Optional, verified C++ accelerators for the live gameplay server. | `—` | `server/bangbang/native/` |

### 2.5 Core Combat Engine & Geometry (12 files, 3,894 LOC)

| Path | LOC | Responsibility | Key Local Dependencies | Proposed Owner |
|---|---:|---|---|---|
| `server/battle_entry.py` | 207 | Initial battle snapshot for the existing local map-101 test room. | `combat_data, death_mode, guild_combat, map_portals, occupy_rules, pk_rules...` | `server/bangbang/engine/` |
| `server/battle_levels.py` | 111 | Battle-only progression for approved base mode; garage levels stay separate. | `battle_participants, bot_loadouts, combat_data, combat_math, crystal_combat, guild_combat...` | `server/bangbang/engine/` |
| `server/battle_map.py` | 311 | Immutable, cached geometry per arena; source maps are imported into SQLite. | `combat_data, combat_geometry, cpp_backend, pve_catalog, storage, world_boss_data` | `server/bangbang/engine/` |
| `server/battle_participants.py` | 57 | Human ownership and recipient metadata at the native combat boundary. | `—` | `server/bangbang/engine/` |
| `server/battle_runtime.py` | 1779 | Shared local arena: actor state, event order, projectiles and two-way damage. | `angel_actions, apocalypse_actions, aquaman_actions, assassin_actions, athena_actions, base_mode...` | `server/bangbang/engine/` |
| `server/combat_data.py` | 91 | Read the existing client tables without substituting provisional V1 values. | `storage, world_boss_data` | `server/bangbang/engine/` |
| `server/combat_geometry.py` | 144 | Geometry for the local map-101 combat checkpoint. | `storage` | `server/bangbang/engine/` |
| `server/combat_math.py` | 443 | Shared combat arithmetic, provisionally using the balance team's V1 rules. | `—` | `server/bangbang/engine/` |
| `server/combat_protocol.py` | 103 | Battle packet layouts verified against the original AS3 client. | `—` | `server/bangbang/engine/` |
| `server/map_objects.py` | 413 | Native destructible map objects. They never count as tank kills or respawn. | `battle_levels, battle_persistence, battle_runtime, combat_data, combat_geometry, combat_math...` | `server/bangbang/engine/` |
| `server/map_portals.py` | 118 | Map35's approved one-way portals; native S1589 visuals and instant snaps. | `combat_geometry, combat_protocol` | `server/bangbang/engine/` |
| `server/melee_common.py` | 117 | Geometry and piercing contact shared by the approved batch10 melee kits. | `combat_geometry, combat_protocol` | `server/bangbang/engine/` |

### 2.6 Multiplayer Coordination (3 files, 2,659 LOC)

| Path | LOC | Responsibility | Key Local Dependencies | Proposed Owner |
|---|---:|---|---|---|
| `server/multiplayer_battle.py` | 914 | One authoritative native arena per shared room (M37). | `battle_entry, battle_map, battle_participants, battle_persistence, battle_runtime, bot_ai...` | `server/bangbang/services/multiplayer/` |
| `server/multiplayer_gate.py` | 710 | Authenticated GATE adapter for shared rooms and one shared native arena. | `battle_runtime, boosters, bot_setup, cosmetic_shop, crystals, guild_combat...` | `server/bangbang/services/multiplayer/` |
| `server/multiplayer_rooms.py` | 1035 | Authoritative small-server room membership and HTML5 rooms-v1 protocol. | `—` | `server/bangbang/services/multiplayer/` |

### 2.7 Bot AI, Navigation & Loadouts (33 files, 7,317 LOC)

| Path | LOC | Responsibility | Key Local Dependencies | Proposed Owner |
|---|---:|---|---|---|
| `server/bot_ai.py` | 1128 | Shared mode strategy and tank policies driven by delayed observations. | `base_mode, battle_participants, battle_runtime, bot_ai01, bot_ai02, bot_ai03...` | `server/bangbang/ai/` |
| `server/bot_ai01.py` | 110 | Decisions for AI01. Enemy information is restricted to delayed observations. | `combat_geometry` | `server/bangbang/ai/` |
| `server/bot_ai02.py` | 169 | AI02 support choices. Enemy inputs are delayed, shared observations only. | `bot_ai01, combat_geometry` | `server/bangbang/ai/` |
| `server/bot_ai03.py` | 105 | AI03 combos use observed marks; movement and damage remain native casts. | `bot_ai01, combat_geometry` | `server/bangbang/ai/` |
| `server/bot_ai04.py` | 119 | AI04 frontliners: native mobility, paid auras and delayed enemy sightings. | `bot_ai01, combat_geometry, melee_common` | `server/bangbang/ai/` |
| `server/bot_ai05.py` | 145 | AI05 uses native recasts and delayed aim, never live enemy coordinates. | `bot_ai01, bot_ai04, combat_geometry, melee_common` | `server/bangbang/ai/` |
| `server/bot_ai06.py` | 138 | AI06 casters: delayed sightings, native charges and cancellable fields. | `bot_ai01, bot_ai02, bot_ai04, bot_ai05, combat_geometry` | `server/bangbang/ai/` |
| `server/bot_ai07.py` | 120 | AI07: delayed aim, native channels, fixed volleys and owned orb combos. | `bot_ai01, bot_ai04, bot_ai05, combat_geometry, simayi_actions` | `server/bangbang/ai/` |
| `server/bot_ai08.py` | 159 | AI08: native hooks, charged release, carry and delayed reflection aim. | `bot_ai01, bot_ai04, bot_ai05, combat_geometry, melee_common` | `server/bangbang/ai/` |
| `server/bot_ai09.py` | 119 | AI09: stealth approach/escape and native follow-ups from delayed sightings. | `bot_ai01, bot_ai04, bot_ai05, combat_geometry, melee_common` | `server/bangbang/ai/` |
| `server/bot_ai10.py` | 102 | AI10: native rescue forms and HP costs, using delayed enemy observations. | `bot_ai01, bot_ai04, bot_ai05, melee_common` | `server/bangbang/ai/` |
| `server/bot_ai11.py` | 164 | AI11: native forms, changing buttons and resources; delayed enemy samples. | `bot_ai01, bot_ai04, melee_common` | `server/bangbang/ai/` |
| `server/bot_ai12.py` | 129 | AI12: native forms, shared/banked cooldowns and delayed enemy sightings. | `bot_ai01, bot_ai04, bot_ai11` | `server/bangbang/ai/` |
| `server/bot_ai13.py` | 116 | AI13: observed marks, native ammunition and fixed-direction charged casts. | `bot_ai01, bot_ai04, bot_ai11, melee_common` | `server/bangbang/ai/` |
| `server/bot_ai14.py` | 143 | AI14: native stationary bonuses, resource modes and placed summons. | `bot_ai01, bot_ai04, bot_ai13, combat_geometry` | `server/bangbang/ai/` |
| `server/bot_ai15.py` | 120 | AI15: native wards, sustain, earned bursts and dog/three-phase recasts. | `bot_ai01, bot_ai04, bot_ai05, bot_ai11, combat_geometry` | `server/bangbang/ai/` |
| `server/bot_ai16.py` | 197 | AI16: safe returns, native attachment and deliberate allied rescue. | `bot_ai01, bot_ai04, bot_ai05, bot_ai11, combat_geometry, melee_common` | `server/bangbang/ai/` |
| `server/bot_ai17.py` | 141 | AI17: healing, deliberate HP exchange and native damage/charge windows. | `bot_ai01, bot_ai04, bot_ai05, bot_ai11, bot_ai16, combat_geometry...` | `server/bangbang/ai/` |
| `server/bot_ai18.py` | 100 | Gia Cat Luong: deliberate native weather cycling with a real mana budget. | `bot_ai01, bot_ai04, bot_ai05` | `server/bangbang/ai/` |
| `server/bot_ai19.py` | 212 | Kakashi: choose a visible donor, reuse its E policy, execute only on the host. | `borrowed_e, bot_ai, bot_ai01, bot_ai04, bot_ai05, bot_ai08...` | `server/bangbang/ai/` |
| `server/bot_ai20.py` | 88 | Last three native kits; decisions use delayed observations and allied state. | `bot_ai01, bot_ai04, bot_ai05, timegoddess_actions` | `server/bangbang/ai/` |
| `server/bot_cosmetics.py` | 55 | Per-match virtual-bot looks. Never reads/writes a player's inventory. | `tank_halos` | `server/bangbang/ai/` |
| `server/bot_elite.py` | 1113 | PRO tactics over the existing native tank executors. | `base_mode, bot_ai, bot_engagement, bot_execution, bot_pro_hazards, bot_teamwork...` | `server/bangbang/ai/` |
| `server/bot_engagement.py` | 109 | PRO contact commitment, using old sightings and communicated allied state. | `bot_ai, bot_elite, bot_execution, bot_policy` | `server/bangbang/ai/` |
| `server/bot_execution.py` | 117 | PRO V2 held-fire input, separate from perception and tactical decisions. | `bot_ai, bot_elite, bot_policy` | `server/bangbang/ai/` |
| `server/bot_guild_ai.py` | 67 | Guild decisions after the existing kit AI, on its delayed observations. | `bot_ai, combat_math, guild_combat` | `server/bangbang/ai/` |
| `server/bot_loadouts.py` | 126 | Optional, match-frozen virtual bot equipment from the native templates. | `combat_data, combat_math, crystals, guilds, military_rank, ranked_matches...` | `server/bangbang/ai/` |
| `server/bot_obstacles.py` | 78 | Observed breakable cover at a blocked native walk step, across game modes. | `battle_map, battle_runtime, combat_geometry` | `server/bangbang/ai/` |
| `server/bot_policy.py` | 58 | Explicit, frozen PvP controller selection for ranked and unranked rooms. | `bot_setup` | `server/bangbang/ai/` |
| `server/bot_pro_hazards.py` | 217 | Coarse PRO movement around an already published, visible warning. | `bot_policy, death_mode` | `server/bangbang/ai/` |
| `server/bot_pro_navigation.py` | 231 | PRO navigation with native-step recovery for off-grid waypoint clipping. | `battle_runtime` | `server/bangbang/ai/` |
| `server/bot_setup.py` | 197 | Next-match settings, separate from the active room's durable snapshot. | `battle_entry, bot_cosmetics, bot_loadouts, bot_policy, ranked_matches, storage` | `server/bangbang/ai/` |
| `server/bot_teamwork.py` | 1125 | Elite V1 team orders, built only from friendly state and delayed reports. | `base_mode, battle_participants, bot_ai, bot_policy, escort_mode, lightning_map...` | `server/bangbang/ai/` |

### 2.8 PvP Modes & Map Mechanics (12 files, 1,773 LOC)

| Path | LOC | Responsibility | Key Local Dependencies | Proposed Owner |
|---|---:|---|---|---|
| `server/base_mode.py` | 187 | Approved map50 base rules, authored Robot waves and visible-information goals. | `bot_ai, combat_geometry, combat_math, combat_protocol, robo_actions` | `server/bangbang/gameplay/modes/pvp/` |
| `server/cow_objectives.py` | 153 | Fixed-route escorts: map20 cows and map36 mine carts share approved rules. | `battle_participants, battle_runtime, combat_geometry, combat_math, combat_protocol, pk_rules` | `server/bangbang/gameplay/modes/pvp/` |
| `server/death_city.py` | 124 | Map40 rules approved 08/10; temporary schedules, original visual templates. | `combat_math, combat_protocol, death_mode, quicksand_map` | `server/bangbang/gameplay/modes/pvp/` |
| `server/death_mode.py` | 200 | Approved one-life rounds; map-specific environmental rules stay separate. | `battle_entry, battle_participants, combat_math, combat_protocol, death_city, map_portals...` | `server/bangbang/gameplay/modes/pvp/` |
| `server/escort_mode.py` | 184 | Map70: approved two-team escort race, damageable carts and public routes. | `battle_participants, battle_runtime, bot_ai, combat_geometry, combat_math, combat_protocol...` | `server/bangbang/gameplay/modes/pvp/` |
| `server/fastfood_map.py` | 56 | Map17 KFC mascots: authored patrols and approved provisional healing. | `battle_runtime, combat_geometry, combat_math, combat_protocol, robo_actions` | `server/bangbang/gameplay/modes/pvp/` |
| `server/lightning_map.py` | 144 | Map21: approved provisional energy objectives and home lightning defenses. | `combat_geometry, combat_math, combat_protocol, totem_objectives` | `server/bangbang/gameplay/modes/pvp/` |
| `server/maya_map.py` | 140 | Map1 objectives and approved provisional native-script replacements. | `combat_geometry, combat_math, combat_protocol, map_objects, pk_rules, quicksand_map...` | `server/bangbang/gameplay/modes/pvp/` |
| `server/occupy_rules.py` | 164 | Capture maps: authoritative ownership, native UI and fair bot goals. | `battle_participants, pk_rules` | `server/bangbang/gameplay/modes/pvp/` |
| `server/pk_rules.py` | 210 | Shared PK score/time rules and native settlement packets. No rewards. | `combat_data, death_mode, escort_mode, maya_map, pve_catalog, pve_rules...` | `server/bangbang/gameplay/modes/pvp/` |
| `server/quicksand_map.py` | 138 | Approved map170 hazards. Authored routes; no hidden enemy information for AI. | `battle_runtime, combat_math, combat_protocol` | `server/bangbang/gameplay/modes/pvp/` |
| `server/totem_objectives.py` | 73 | Map18 stationary objectives: native stats, approved 30s respawn, no drops. | `battle_runtime, combat_data, combat_math, combat_protocol` | `server/bangbang/gameplay/modes/pvp/` |

### 2.9 World Boss Mode & Store (3 files, 724 LOC)

| Path | LOC | Responsibility | Key Local Dependencies | Proposed Owner |
|---|---:|---|---|---|
| `server/world_boss_data.py` | 70 | Pinned, read-only World Boss additions; never migrate user template tables. | `—` | `server/bangbang/gameplay/modes/world_boss/` |
| `server/world_boss_mode.py` | 441 | Reviewed first World Boss: private arena, authoritative shared HP ledger. | `bot_ai, combat_geometry, combat_math, combat_protocol, map_objects, melee_common...` | `server/bangbang/gameplay/modes/world_boss/` |
| `server/world_boss_store.py` | 213 | Shared event ledger. All writes use the existing GATE save transaction. | `boosters, cosmetic_shop, crystals, inventory, pve_progress, storage...` | `server/bangbang/gameplay/modes/world_boss/` |

### 2.10 PvE Chapters, Bosses & Progression (32 files, 6,071 LOC)

| Path | LOC | Responsibility | Key Local Dependencies | Proposed Owner |
|---|---:|---|---|---|
| `server/pve_balance.py` | 192 | Versioned PvE-only map-quality stats; no tank, PvP or player-save migration. | `combat_data, combat_math, pve_catalog` | `server/bangbang/gameplay/modes/pve/` |
| `server/pve_bio.py` | 67 | Reviewed biological NPC attacks; temporary formulas recorded with PVE05. | `combat_math, combat_protocol, pve_shots` | `server/bangbang/gameplay/modes/pve/` |
| `server/pve_bomb_puzzles.py` | 117 | Source-pinned PvE timed-bomb barriers (M28 offline rule). | `pve_chapter1, pve_rules` | `server/bangbang/gameplay/modes/pve/` |
| `server/pve_boss_tactics.py` | 288 | Versioned local chapter-nine encounters, using native movement and actors. | `battle_runtime, bot_ai, combat_geometry, combat_math, combat_protocol, pve_balance...` | `server/bangbang/gameplay/modes/pve/` |
| `server/pve_boss_tactics_v2.py` | 267 | Opt-in decisions for the remaining native chapter-two to eight bosses. | `bot_ai, combat_math, pve_balance, pve_movement, pve_tactics` | `server/bangbang/gameplay/modes/pve/` |
| `server/pve_bosses.py` | 120 | Explicit offline final-boss attack, not a recovered Flash AI script. | `combat_math, combat_protocol, pve_balance, pve_boss_tactics, pve_shots` | `server/bangbang/gameplay/modes/pve/` |
| `server/pve_catalog.py` | 70 | Canonical solo layouts and the source CityTemplate hard-mode aliases. | `—` | `server/bangbang/gameplay/modes/pve/` |
| `server/pve_chapter1.py` | 247 | Reviewed chapter-one stages. Native records remain data, not executable scripts. | `bot_ai, combat_math, combat_protocol, map_objects, pve_balance, pve_movement...` | `server/bangbang/gameplay/modes/pve/` |
| `server/pve_chapter2.py` | 239 | User-reviewed chapter two. Missing server scripts are explicit local rules. | `bot_ai, combat_math, combat_protocol, map_objects, pve_balance, pve_boss_tactics_v2...` | `server/bangbang/gameplay/modes/pve/` |
| `server/pve_chapter3.py` | 204 | User-reviewed chapter-three objectives. Not enabled until assets are published. | `bot_ai, combat_math, map_objects, pve_balance, pve_boss_tactics_v2, pve_chapter1...` | `server/bangbang/gameplay/modes/pve/` |
| `server/pve_chapter4.py` | 225 | Reviewed chapter-four progression. Geometry/assets must be published separately. | `bot_ai, combat_math, pve_balance, pve_boss_tactics_v2, pve_chapter1, pve_chapter2...` | `server/bangbang/gameplay/modes/pve/` |
| `server/pve_chapter5.py` | 304 | Chapter five: reviewed solo objectives and source-authored encounter triggers. | `bot_ai, combat_geometry, combat_math, combat_protocol, map_portals, pve_balance...` | `server/bangbang/gameplay/modes/pve/` |
| `server/pve_chapter6.py` | 327 | Chapter-six solo progression; missing boss scripts remain explicit exceptions. | `bot_ai, combat_geometry, combat_math, combat_protocol, pve_balance, pve_boss_tactics_v2...` | `server/bangbang/gameplay/modes/pve/` |
| `server/pve_chapter7.py` | 181 | Normal chapter seven: authored ambush zones and explicit solo objectives. | `bot_ai, combat_math, pve_balance, pve_boss_tactics_v2, pve_chapter1, pve_chapter2...` | `server/bangbang/gameplay/modes/pve/` |
| `server/pve_chapter8_9.py` | 239 | Normal chapters eight-nine: authored ambush zones and explicit solo objectives. | `bot_ai, combat_math, combat_protocol, pve_balance, pve_boss_tactics, pve_boss_tactics_v2...` | `server/bangbang/gameplay/modes/pve/` |
| `server/pve_dooku.py` | 267 | Predictable local Dooku phases using the recovered native weapons/buffs. | `bot_ai, combat_data, combat_geometry, combat_math, combat_protocol, melee_common...` | `server/bangbang/gameplay/modes/pve/` |
| `server/pve_factory505.py` | 43 | One explicit local birth outlet for505/901; no authored route is invented. | `combat_geometry, pve_local_mechanics` | `server/bangbang/gameplay/modes/pve/` |
| `server/pve_final_attacks.py` | 45 | Reviewed chapter-eight/nine attacks; unknown boss-script skills stay deferred. | `bot_ai, combat_math, combat_protocol, pve_shots` | `server/bangbang/gameplay/modes/pve/` |
| `server/pve_hazards.py` | 62 | Approved one-shot PvE hazards; checkpointed state. | `combat_geometry, combat_math, death_city, death_mode, pve_bomb_puzzles` | `server/bangbang/gameplay/modes/pve/` |
| `server/pve_local_late.py` | 361 | Versioned local completion of the late PvE interaction scripts. | `bot_ai, combat_geometry, combat_math, combat_protocol, map_objects, pve_chapter1...` | `server/bangbang/gameplay/modes/pve/` |
| `server/pve_local_mechanics.py` | 33 | Opt-in contract for the reviewed M42 offline PvE mechanics. | `—` | `server/bangbang/gameplay/modes/pve/` |
| `server/pve_movement.py` | 147 | PvE-only authored patrol continuity; shared combat/PvP walking is unchanged. | `battle_runtime, bot_ai, combat_protocol, pve_chapter1, pve_rules` | `server/bangbang/gameplay/modes/pve/` |
| `server/pve_npc.py` | 277 | Reviewed chapter-one NPCs; all damage/control use TankActions. | `battle_runtime, bot_ai, combat_data, combat_geometry, combat_math, combat_protocol...` | `server/bangbang/gameplay/modes/pve/` |
| `server/pve_progress.py` | 159 | Per-character solo chapter-one progress; rewards share the world-save transaction. | `boosters, cosmetic_shop, crystals, inventory, pve_balance, pve_catalog...` | `server/bangbang/gameplay/modes/pve/` |
| `server/pve_rules.py` | 232 | Approved solo map201 controller. No PvP scoring, battle EXP or pet actor. | `bot_ai, combat_math, combat_protocol, map_objects, pve_balance, pve_catalog...` | `server/bangbang/gameplay/modes/pve/` |
| `server/pve_scoring.py` | 213 | M29 offline PvE grading, using native five-byte result fields. | `combat_data, combat_math` | `server/bangbang/gameplay/modes/pve/` |
| `server/pve_shots.py` | 231 | Approved chapter-one projectile variants, using the shared damage pipeline. | `combat_data, combat_geometry, combat_math, combat_protocol, melee_common, pve_bio...` | `server/bangbang/gameplay/modes/pve/` |
| `server/pve_spawn_exits.py` | 56 | Two explicit local chapter-six spawn exits; never a movement exception. | `combat_geometry, pve_local_mechanics` | `server/bangbang/gameplay/modes/pve/` |
| `server/pve_stamina.py` | 116 | Persistent native C78 stamina purchase: 1 Xu (COIN_CASH) buys 100 thew. | `cosmetic_shop, storage` | `server/bangbang/gameplay/modes/pve/` |
| `server/pve_support.py` | 87 | Reviewed NPC support abilities and one-shot explosions for chapter four. | `combat_geometry, combat_math, pve_shots` | `server/bangbang/gameplay/modes/pve/` |
| `server/pve_tactics.py` | 346 | Opt-in local tactics for mobile hostile PvE combatants. | `battle_runtime, bot_ai, combat_geometry, pve_balance, pve_boss_tactics_v2, pve_catalog...` | `server/bangbang/gameplay/modes/pve/` |
| `server/pve_transport_traps.py` | 309 | Bounded local transport for the reviewed chapter-five/maze emitters. | `combat_data, combat_geometry, combat_protocol, map_portals, pve_local_mechanics` | `server/bangbang/gameplay/modes/pve/` |

### 2.11 Account, Economy, Guild, Mail & Cosmetics Services (30 files, 6,468 LOC)

| Path | LOC | Responsibility | Key Local Dependencies | Proposed Owner |
|---|---:|---|---|---|
| `server/account_lifecycle.py` | 48 | Small account lifecycle guards shared by HTTP auth and local administration. | `storage` | `server/bangbang/services/` |
| `server/admin_accounts.py` | 339 | Confirmed local account administration; passwords never enter receipts. | `account_lifecycle, auth_store, characters, mail_rewards, storage` | `server/bangbang/services/` |
| `server/boosters.py` | 352 | Native helper progression and frozen PvE-only bonuses (PVE01/PVE03). | `combat_math, cosmetic_shop, crystals, inventory, pve_catalog, storage` | `server/bangbang/services/` |
| `server/character_info.py` | 231 | Read-only native character inspection and the implemented rank lists. | `guilds, military_rank, ranked_matches, storage` | `server/bangbang/services/` |
| `server/character_rename.py` | 77 | Native C75 character rename. Identity/login and all ownership stay unchanged. | `cosmetic_shop, inventory, storage` | `server/bangbang/services/` |
| `server/characters.py` | 214 | Account-owned characters and native AUTH/GATE identity. | `account_lifecycle, auth_store, cosmetic_shop, crystals, inventory, military_rank...` | `server/bangbang/services/` |
| `server/cosmetic_shop.py` | 199 | Native avatar/background shop. One permanent item for 100 silver, SQLite atomicity. | `inventory, storage` | `server/bangbang/services/` |
| `server/crystal_combat.py` | 65 | Frozen player / opted-in bot crystals; native combat rules stay authoritative. | `battle_levels, bot_loadouts, combat_math, military_rank` | `server/bangbang/services/` |
| `server/crystals.py` | 337 | Native crystal ownership, boards and crafting; no live-battle writes. | `cosmetic_shop, inventory, storage, storage_import` | `server/bangbang/services/` |
| `server/display_locale.py` | 33 | M31 display-only Vietnamese labels shared with the HTML5 client. | `—` | `server/bangbang/services/` |
| `server/guild_combat.py` | 260 | Frozen player / opted-in bot Guild skills. No database writes in combat. | `bot_ai, bot_loadouts, combat_data, combat_geometry, combat_math, combat_protocol...` | `server/bangbang/services/` |
| `server/guild_protocol.py` | 275 | Native Guild packets, HTTP views and delivery to authenticated online peers. | `characters, cosmetic_shop, guilds, storage` | `server/bangbang/services/` |
| `server/guilds.py` | 680 | Native Guild persistence. All mutations run under one SQLite transaction. | `characters, cosmetic_shop, inventory, storage` | `server/bangbang/services/` |
| `server/inventory.py` | 119 | Persistent native item containers; captured inventory is only the initial seed. | `storage` | `server/bangbang/services/` |
| `server/mail_rewards.py` | 293 | M29 mail rewards: explicit catalog, native limits, no implicit unlocks. | `bot_setup, cosmetic_shop, crystals, display_locale, inventory, skin_catalog_overrides...` | `server/bangbang/services/` |
| `server/military_rank.py` | 142 | Native military stars derived from permanent garage tanks; frozen per battle. | `battle_participants, bot_loadouts, combat_math, storage` | `server/bangbang/services/` |
| `server/normal_shop.py` | 388 | M45 source-priced shop-v1; legacy cosmetic/Guild C250 stays unchanged. | `cosmetic_shop, crystals, economy_actions, inventory, mail_rewards, shop_boxes...` | `server/bangbang/services/` |
| `server/offline_mail.py` | 580 | Durable offline gift mail and the explicit HTML5 mail-v1 GATE extension. | `account_lifecycle, mail_rewards, storage` | `server/bangbang/services/` |
| `server/player_settings.py` | 55 | Persist native C79/C88 character preferences, independent of battle resets. | `storage` | `server/bangbang/services/` |
| `server/prebattle_selection.py` | 60 | Native select/lock packets; the Garage primary UUID never changes here. | `—` | `server/bangbang/services/` |
| `server/ranked_matches.py` | 556 | Local ranked play, durable settlement and bounded match history (M8.13). | `bot_cosmetics, bot_loadouts, bot_policy, bot_setup, storage` | `server/bangbang/services/` |
| `server/shop_boxes.py` | 100 | M45 explicitly reviewed boxes; no native Drop table is inferred. | `economy_actions, mail_rewards, storage` | `server/bangbang/services/` |
| `server/skin_catalog_m34.py` | 69 | M34's source-closed Hai Linh skin; no static migration or item grants. | `—` | `server/bangbang/services/` |
| `server/skin_catalog_m35.py` | 239 | M35 reviewed cosmetics: code-only catalog overlay, never a DB migration. | `—` | `server/bangbang/services/` |
| `server/skin_catalog_overrides.py` | 154 | M33's three source-verified cosmetic unlocks, without a static DB migration. | `skin_catalog_m34, skin_catalog_m35` | `server/bangbang/services/` |
| `server/skin_effects.py` | 139 | Presentation-only ID translation for verified skins; combat keeps base IDs. | `combat_protocol, skin_catalog_overrides` | `server/bangbang/services/` |
| `server/starter_appearance.py` | 116 | Native Ash starter outfit; explicit offline migration, never a login regrant. | `cosmetic_shop, inventory, storage` | `server/bangbang/services/` |
| `server/tank_halos.py` | 80 | Native C210/S1160: cosmetic-only halo selection, scoped to the owner. | `cosmetic_shop, inventory, storage` | `server/bangbang/services/` |
| `server/tank_skins.py` | 128 | Native C207 appearance changes. Combat continues to use the base tank kit. | `inventory, skin_catalog_overrides, storage, storage_import` | `server/bangbang/services/` |
| `server/tank_upgrade.py` | 140 | UI1 tank progression: C204 strengthens, C203 advances one tank level. | `combat_data, inventory, military_rank, storage, storage_import` | `server/bangbang/services/` |

### 2.12 Tank Action Handlers (91 Tanks + Borrowing) (97 files, 22,101 LOC)

| Path | LOC | Responsibility | Key Local Dependencies | Proposed Owner |
|---|---:|---|---|---|
| `server/angel_actions.py` | 184 | Angel: native form slots, shared cooldowns and one bounded holy bounce. | `battle_runtime, bot_ai, combat_data, combat_geometry, combat_math, combat_protocol...` | `server/bangbang/gameplay/tanks/` |
| `server/apocalypse_actions.py` | 170 | Apocalypse: bounded pellet budget, timed bursts and non-lethal recovery. | `battle_runtime, combat_data, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/aquaman_actions.py` | 227 | Aquaman: third-shot current, landing whirlpool and charged shield burst. | `battle_runtime, combat_data, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/assassin_actions.py` | 377 | Assassin: Space roll/recast stab, stealth and caster-owned marks. | `battle_runtime, bot_ai, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/athena_actions.py` | 170 | Athena base kit; Q83 and the user-approved three-second death floor. | `battle_runtime, bot_ai, combat_math, combat_protocol` | `server/bangbang/gameplay/tanks/` |
| `server/baymax_actions.py` | 303 | Baymax: teammate tether and intercept flight, with original client buffs. | `battle_runtime, combat_geometry, combat_math, combat_protocol` | `server/bangbang/gameplay/tanks/` |
| `server/borrowed_e.py` | 218 | Run a canonical E on Kakashi's actor with a separate, persistent cast state. | `battle_runtime, borrowed_e_rules, combat_math, combat_protocol` | `server/bangbang/gameplay/tanks/` |
| `server/borrowed_e_rules.py` | 188 | Explicit boundaries between a donor E and its independent passive kit. | `battle_runtime, combat_math` | `server/bangbang/gameplay/tanks/` |
| `server/caocao_actions.py` | 199 | Cao Cao: one aura clock, explicit hostage ownership and one-way damage split. | `battle_runtime, bot_ai, combat_data, combat_geometry, combat_math, combat_protocol...` | `server/bangbang/gameplay/tanks/` |
| `server/captain_actions.py` | 192 | Captain base kit; charge refund and R duration are user-approved overrides. | `battle_runtime, combat_geometry, combat_math, combat_protocol` | `server/bangbang/gameplay/tanks/` |
| `server/chopper_actions.py` | 164 | Chopper: original skill chain, Q01 shield and agreed wave collision rules. | `battle_runtime, combat_data, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/chudu_actions.py` | 404 | Chu Du: bounded contagion, untargeted fire orbs and a server-clock channel. | `battle_runtime, bot_ai, combat_data, combat_geometry, combat_math, combat_protocol...` | `server/bangbang/gameplay/tanks/` |
| `server/daredevil_actions.py` | 249 | Daredevil records post-shield damage and adjusted healing in one fixed ledger. | `battle_runtime, combat_data, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/darkknight_actions.py` | 185 | Dark Knight: ending-based stealth cooldown, five darts and versioned poison. | `battle_runtime, combat_data, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/deadpool_actions.py` | 215 | Deadpool: one rescue per R window and deduplicated continuous knockback. | `battle_runtime, bot_ai, combat_data, combat_geometry, combat_math, combat_protocol...` | `server/bangbang/gameplay/tanks/` |
| `server/diaochan_actions.py` | 258 | Diao Chan: nonrecursive marks, charm and returning native fan projectiles. | `battle_runtime, bot_ai, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/doraemon_actions.py` | 221 | Doraemon: non-stacking traps, paired reactions and one-use portals. | `battle_runtime, combat_data, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/dracula_actions.py` | 283 | Dracula keeps damage, healing, stat loans and HP-ratio changes separate. | `battle_runtime, bot_ai, combat_data, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/economy_actions.py` | 401 | M32 opt-in HTML5 economy-v1 extension; native Flash C156 is unchanged. | `boosters, combat_math, cosmetic_shop, crystals, display_locale, inventory...` | `server/bangbang/gameplay/tanks/` |
| `server/edwina_actions.py` | 187 | Edwina: paid mobile E, projectile ward R and a persistent sword field. | `battle_runtime, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/elsa_actions.py` | 181 | Elsa: marked hits, capped incoming attacks and five cancellable waves. | `battle_runtime, combat_data, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/erlang_actions.py` | 161 | Duong Tien: one travelling dog, three manual Space phases and Q40 marks. | `battle_runtime, combat_data, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/falcon_actions.py` | 204 | Falcon: ammunition, precision armor reversal and four marked explosions. | `battle_runtime, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/firegod_actions.py` | 308 | Fire God: one burn clock, finite lava trails and three native melee slots. | `battle_runtime, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/fox_actions.py` | 214 | Nine-tailed Fox: independent per-wave/per-target decay and finite foxfire. | `battle_runtime, bot_ai, combat_geometry, combat_math, combat_protocol` | `server/bangbang/gameplay/tanks/` |
| `server/ghost_actions.py` | 238 | Ghost Rider: lethal-damage form is distinct from an actual tank death. | `battle_runtime, bot_ai, combat_data, combat_geometry, combat_math, combat_protocol...` | `server/bangbang/gameplay/tanks/` |
| `server/gilgamesh_actions.py` | 146 | Gilgamesh: ten field ticks and forty individually colliding weapons. | `battle_runtime, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/giong_actions.py` | 180 | Thanh Giong: shot-count replacement, radial bamboo and interceptable homing. | `battle_runtime, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/groot_actions.py` | 235 | Groot: mobile drain/borrow and a fixed field; provisional rules in HienTai. | `battle_runtime, combat_geometry, combat_math, combat_protocol` | `server/bangbang/gameplay/tanks/` |
| `server/gundam_actions.py` | 174 | Gundam base skills. User decisions/provisional rules: HienTaiBangbang.md. | `battle_runtime, combat_data, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/hades_actions.py` | 202 | Hades: independent E banks, native melee slots and a fixed fear domain. | `battle_runtime, bot_ai, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/hikari_actions.py` | 251 | Hikari: projectile wards, finite wind marks and three mobile Space pulses. | `battle_runtime, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/hulk_actions.py` | 137 | Hulk: finite rage ticks, missing-health healing and a bounded leap. | `battle_runtime, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/hulu_actions.py` | 232 | Hồ Lô: finite healing areas, conversion of remaining shield, native NPC20017. | `battle_runtime, combat_geometry, combat_math, combat_protocol` | `server/bangbang/gameplay/tanks/` |
| `server/ichigo_actions.py` | 234 | Ichigo: three-step reserves, Bankai slots and four generation-bound cuts. | `battle_runtime, bot_ai, combat_data, combat_geometry, combat_math, combat_protocol...` | `server/bangbang/gameplay/tanks/` |
| `server/ironman_actions.py` | 228 | Iron Man base kit; original packets/data and provisional V1 arithmetic. | `battle_participants, battle_runtime, combat_data, combat_geometry, combat_math, combat_protocol...` | `server/bangbang/gameplay/tanks/` |
| `server/joker_actions.py` | 212 | Joker family451; native shadow NPC and distance-based soul tear. | `battle_runtime, combat_geometry, combat_math, combat_protocol, hulu_actions` | `server/bangbang/gameplay/tanks/` |
| `server/kakashi_actions.py` | 375 | Kakashi's own kit. Borrowed E execution is isolated from donor passives. | `battle_runtime, combat_data, combat_geometry, combat_math, combat_protocol, kakashi_borrowing...` | `server/bangbang/gameplay/tanks/` |
| `server/kakashi_borrowing.py` | 222 | Kakashi's copied button and the still-live effects of earlier E casts. | `battle_runtime, borrowed_e, bot_ai, combat_math, combat_protocol` | `server/bangbang/gameplay/tanks/` |
| `server/kaneki_actions.py` | 112 | Kaneki: explicit HP costs, healing stacks and one cap per logical hit. | `battle_runtime, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/kirito_actions.py` | 266 | Kirito: lethal-hit rejection, carried dash and a divided fifteen-cut burst. | `battle_runtime, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/kurumi_actions.py` | 288 | Kurumi: cast-counted E, snapshot clones and launch-time bullet slowing. | `battle_runtime, bot_ai, combat_data, combat_geometry, combat_math, combat_protocol...` | `server/bangbang/gameplay/tanks/` |
| `server/laclongquan_actions.py` | 252 | Lac Long Quan: two safe dashes, two independent shields and water form. | `battle_runtime, bot_ai, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/legolas_actions.py` | 224 | Legolas: consumable marks, piercing E and original scene-item fields. | `battle_runtime, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/lubu_actions.py` | 191 | Lu Bu: per-cast shields, bounded E recast and one reward per basic volley. | `battle_runtime, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/luffy_actions.py` | 166 | Luffy has no native R: one collision per push and five Space punches. | `battle_runtime, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/magneto_actions.py` | 164 | Magneto's original kit, with the explicitly approved global storm policy. | `battle_runtime, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/medusa_actions.py` | 257 | Medusa: bounded bouncing snakes and a paid, interruptible channel. | `battle_runtime, bot_ai, combat_data, combat_geometry, combat_math, combat_protocol...` | `server/bangbang/gameplay/tanks/` |
| `server/mermaid_actions.py` | 149 | Mermaid: delayed geyser, one mark proc per skill hit, and a piercing wave. | `battle_runtime, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/mikasa_actions.py` | 237 | Mikasa: wall-only hook, bounded travel and separate E/Space reserves. | `battle_runtime, combat_data, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/minion_actions.py` | 245 | Minion: owner-only component drops, two reserves and persistent native NPCs. | `battle_runtime, borrowed_e, bot_ai, combat_geometry, combat_math, combat_protocol...` | `server/bangbang/gameplay/tanks/` |
| `server/mulan_actions.py` | 251 | Hoa Moc Lan: carried sweeps, persistent sword field and charged rectangle. | `battle_runtime, bot_ai, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/naruto_actions.py` | 248 | Naruto: chakra, four piercing attacks, Rasengan and a persistent vortex. | `battle_runtime, combat_data, combat_geometry, combat_math, combat_protocol, medusa_actions...` | `server/bangbang/gameplay/tanks/` |
| `server/natsu_actions.py` | 195 | Natsu: three stored casts, native enhanced slots and a moving 500 ms aura. | `battle_runtime, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/nezha_actions.py` | 263 | Na Tra: returning rings, finite root propagation and the base three-head form. | `battle_runtime, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/nightwing_actions.py` | 274 | Night Wing: impact distance, counted dodge, bounded wounds and return darts. | `battle_runtime, bot_ai, combat_data, combat_geometry, combat_math, combat_protocol...` | `server/bangbang/gameplay/tanks/` |
| `server/noel_actions.py` | 248 | Noel's gifts, mixed-team projectiles and native rescue box. | `battle_runtime, combat_data, combat_geometry, combat_math, combat_protocol, hulu_actions...` | `server/bangbang/gameplay/tanks/` |
| `server/optimus_actions.py` | 176 | Optimus base 819xxx: live rage, independent sword area and timed melee form. | `battle_runtime, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/ox_actions.py` | 268 | Ox King: damage thresholds, shield conversion and a bounded carrying dash. | `battle_runtime, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/panda_actions.py` | 227 | Panda base kit. Q09/Q84 math; provisional contact rules documented in DOCS. | `battle_runtime, combat_data, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/panther_actions.py` | 409 | Black Panther: two-stage carry, mouse-aimed bombs and one Space finale. | `battle_runtime, bot_ai, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/pea_actions.py` | 298 | Pea Shooter: resource, traps, carried bombs and player-driven Gatling mode. | `battle_participants, battle_runtime, bot_ai, combat_geometry, combat_math, combat_protocol` | `server/bangbang/gameplay/tanks/` |
| `server/pegasus_actions.py` | 248 | Pegasus: counted wards, timed disappearance and per-victim meteor decay. | `battle_runtime, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/phoenix_actions.py` | 237 | Phoenix: finite trails, one burn clock and shield-gated rebirth. | `battle_runtime, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/pikachu_actions.py` | 195 | Pikachu: marks, mobile contact aura and the approved five-second Space. | `battle_runtime, combat_geometry, combat_math, combat_protocol` | `server/bangbang/gameplay/tanks/` |
| `server/pumpkin_actions.py` | 276 | Pumpkin: consumable traps, finite soul volleys and native NPC20001 ghosts. | `battle_runtime, bot_ai, combat_data, combat_geometry, combat_math, combat_protocol...` | `server/bangbang/gameplay/tanks/` |
| `server/quanvu_actions.py` | 214 | Quan Vu mechanics; shared movement/damage/events are in battle_runtime. | `battle_runtime, combat_data, combat_geometry, combat_math, combat_protocol` | `server/bangbang/gameplay/tanks/` |
| `server/quanvu_hint.py` | 69 | Optional local-player presentation. Never stored in combat buffs or stats. | `battle_participants, combat_math` | `server/bangbang/gameplay/tanks/` |
| `server/robo_actions.py` | 80 | Map19 Robo: native stats/route, user-approved provisional AI and fixed shot. | `battle_runtime, combat_math, combat_protocol` | `server/bangbang/gameplay/tanks/` |
| `server/saitama_actions.py` | 272 | Saitama: finite serious mode and a manually released charged punch. | `battle_runtime, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/sasuke_actions.py` | 325 | Sasuke: bounded Amaterasu chains, substitution and counted direct-hit wards. | `battle_runtime, bot_ai, combat_data, combat_geometry, combat_math, combat_protocol...` | `server/bangbang/gameplay/tanks/` |
| `server/scorpion_actions.py` | 222 | Scorpion: one poison clock per target, consumed once by Space. | `battle_runtime, combat_geometry, combat_math, combat_protocol` | `server/bangbang/gameplay/tanks/` |
| `server/shadowblade_actions.py` | 335 | Shadowblade: energy snapshots, bounded bounces, breakable links and a field. | `battle_runtime, bot_ai, combat_data, combat_geometry, combat_math, combat_protocol...` | `server/bangbang/gameplay/tanks/` |
| `server/simayi_actions.py` | 245 | Sima Yi: finite orb objects, bounded push contacts and per-target volleys. | `battle_runtime, borrowed_e, bot_ai, combat_geometry, combat_math, combat_protocol...` | `server/bangbang/gameplay/tanks/` |
| `server/sniper_actions.py` | 292 | Sniper: stationary aiming, persistent mines and three finite special shots. | `battle_participants, battle_runtime, combat_data, combat_geometry, combat_math, combat_protocol...` | `server/bangbang/gameplay/tanks/` |
| `server/songoku_actions.py` | 121 | Songoku: target teleport and a twelve-second, cast-time enemy-count form. | `battle_runtime, bot_ai, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/sontinh_actions.py` | 277 | Son Tinh: shared scatter hits, separate form HP and persistent curses. | `battle_runtime, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/spider_actions.py` | 354 | Spider Man base kit; web timing/anchor and pull geometry are user decisions. | `battle_runtime, combat_geometry, combat_math, combat_protocol` | `server/bangbang/gameplay/tanks/` |
| `server/sponge_actions.py` | 131 | Sponge: placed bubbles and one persistent soap pickup per damaging cast. | `battle_runtime, combat_geometry, combat_math, combat_protocol` | `server/bangbang/gameplay/tanks/` |
| `server/starlord_actions.py` | 271 | Star Lord: replaceable two-tick burns, mobile sweep and a bounded jump. | `battle_runtime, combat_geometry, combat_math, combat_protocol` | `server/bangbang/gameplay/tanks/` |
| `server/stonegod_actions.py` | 291 | Stone God: buried recovery, an annular storm and native host attachment. | `battle_runtime, combat_data, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/strange_actions.py` | 314 | Doctor Strange: native exile, cast reveal and a non-recursive shield burst. | `battle_runtime, combat_math, combat_protocol, hulu_actions, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/superman_actions.py` | 156 | Superman has no R slot in the original base template. | `battle_runtime, bot_ai, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/swordgod_actions.py` | 167 | Kiem Than: movement energy, cast snapshots and delayed E-mark consumption. | `battle_runtime, combat_data, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/teddy_actions.py` | 90 | Teddy has E/Space only; basic slow and split Space radii are user decisions. | `battle_runtime, combat_data, combat_geometry, combat_math, combat_protocol` | `server/bangbang/gameplay/tanks/` |
| `server/thachsanh_actions.py` | 183 | Thach Sanh: per-target arrow budget, critical basics and extended Space. | `battle_runtime, combat_data, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/thor_actions.py` | 199 | Thor: original packets; 04B wall/Space choices are recorded in HienTaiBangbang. | `battle_runtime, combat_geometry, combat_math, combat_protocol` | `server/bangbang/gameplay/tanks/` |
| `server/thuytinh_actions.py` | 272 | Thuy Tinh: five marks, one reward per freeze and native NPC water walls. | `battle_runtime, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/timegoddess_actions.py` | 192 | Time Goddess: energy ammunition, sleep, life-bound rewind and guardians. | `battle_runtime, combat_geometry, combat_math, combat_protocol, hulu_actions, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/timehunter_actions.py` | 244 | Time Hunter: absolute rewind, one wormhole explosion and interruptible pulses. | `battle_runtime, combat_data, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/transformer_actions.py` | 165 | Transformer: scoped E/R reactions and charged piercing shots. | `battle_runtime, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/tsubasa_actions.py` | 252 | Tsubasa: bounded bounces, one-shot reflection and catch-only rewards. | `battle_participants, battle_runtime, bot_ai, combat_data, combat_geometry, combat_math...` | `server/bangbang/gameplay/tanks/` |
| `server/wolf_actions.py` | 222 | Werewolf: separate passive clocks and server-owned taunt attacks. | `battle_runtime, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/wukong_actions.py` | 164 | Wukong: one empowered sweep per cast and one reactive shield per E. | `battle_runtime, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/zhaoyun_actions.py` | 265 | Zhao Yun: separate charge clocks, real-HP rage and a damage-free Space. | `battle_participants, battle_runtime, combat_geometry, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/zhuge_actions.py` | 233 | Gia Cat Luong's independent weather kits and one-use fog counter. | `battle_participants, battle_runtime, combat_data, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |
| `server/zoro_actions.py` | 191 | Zoro: Oni marks, three-shot scatter and native S1590/C510 reflection aim. | `battle_participants, battle_runtime, combat_math, combat_protocol, melee_common` | `server/bangbang/gameplay/tanks/` |

## 3. Server Configs & Native C++ (`server/*.json`, `server/native/*`)

| Path | Size (KB) | Responsibility | Proposed Owner |
|---|---:|---|---|
| `server/normal_shop_catalog.json` | 251.0 | Normal shop item catalog and pricing | `server/bangbang/gameplay/data/` |
| `server/world_boss_map_40002.json` | 23.9 | World Boss map 40002 geometry & spawn config | `server/bangbang/gameplay/data/` |
| `server/world_boss_template_changes.json` | 5.6 | World Boss template deltas | `server/bangbang/gameplay/data/` |
| `server/bot_cosmetic_catalog.json` | 3.8 | Bot cosmetic skins/halos pool | `server/bangbang/ai/data/` |
| `server/pve_balance_config.json` | 1.8 | PvE balance multipliers & difficulty knobs | `server/bangbang/gameplay/data/` |
| `server/native/_bb_checkpoint.abi3.so` | 31.1 | Linux x64 compiled checkpoint C extension | `server/bangbang/native/` |
| `server/native/_bb_checkpoint.pyd` | 690.8 | Windows x64 compiled checkpoint C extension | `server/bangbang/native/` |
| `server/native/bb_geometry.dll` | 2422.9 | Windows x64 compiled geometry library | `server/bangbang/native/` |
| `server/native/build_manifest.json` | 4.7 | SHA-256 build fingerprints & compiler flags verified at startup | `server/bangbang/native/` |
| `server/native/checkpoint.cpp` | 13.8 | C++17 Py_LIMITED_API VERSION 1 reference-graph encoder (ABI 1) | `server/bangbang/native/` |
| `server/native/geometry.cpp` | 12.4 | C++17 192px spatial bin + slab rectangle contact solver (ABI 1) | `server/bangbang/native/` |
| `server/native/libbb_geometry.so` | 32.7 | Linux x64 compiled geometry library | `server/bangbang/native/` |

## 4. Frontend HTML5 JavaScript Modules (`www/html5/*.js` — 175 Modules)

### 4.1 Application Bootstrap (1 files, 311 LOC)

| Path | LOC | Classes / Role | Key Imports | Proposed Owner |
|---|---:|---|---|---|
| `www/html5/app.js` | 311 | Module helpers/UI | `battle_view.js, m6_control_contract.js, m81337_connection.js, m8_assets.js, m8_ui.js` | `www/html5/src/application/` |

### 4.2 Networking & Protocol Stack (26 files, 3,350 LOC)

| Path | LOC | Classes / Role | Key Imports | Proposed Owner |
|---|---:|---|---|---|
| `www/html5/combat_protocol.js` | 213 | M4 combat wire schemas from current Python + native AS3, 2026-10-21. | `protocol.js, sixcube.js` | `www/html5/src/network/` |
| `www/html5/m3.js` | 361 | M3Connection(LobbyConnection) | `net.js, room_protocol.js, scene_protocol.js` | `www/html5/src/network/` |
| `www/html5/m4.js` | 155 | M4Connection(M3Connection) | `combat_protocol.js, combat_state.js, m3.js` | `www/html5/src/network/` |
| `www/html5/m81314_connection.js` | 137 | M81314Connection(M8Connection) | `m81314_protocol.js, m81314_state.js, m8_connection.js, room_protocol.js` | `www/html5/src/network/` |
| `www/html5/m81314_protocol.js` | 80 | Native Booster/Chapter wire contracts from the supplied Python handlers and | `protocol.js, sixcube.js` | `www/html5/src/network/` |
| `www/html5/m81329_connection.js` | 44 | M81329Connection(M81314Connection) | `m81314_connection.js, m81329_mail_protocol.js` | `www/html5/src/network/` |
| `www/html5/m81329_mail_protocol.js` | 97 | Versioned HTML5/offline mailbox extension, NOT an invented native Flash | `protocol.js, sixcube.js` | `www/html5/src/network/` |
| `www/html5/m81330_connection.js` | 54 | M81330Connection(M81329Connection) | `m81329_connection.js, m81330_protocol.js, m81330_state.js` | `www/html5/src/network/` |
| `www/html5/m81330_protocol.js` | 60 | World Boss native packets from the user's stable Flash package. The timer | `protocol.js, sixcube.js` | `www/html5/src/network/` |
| `www/html5/m81332_economy_connection.js` | 131 | M81332Connection(M81330Connection) | `m81330_connection.js, m81332_economy_protocol.js` | `www/html5/src/network/` |
| `www/html5/m81332_economy_protocol.js` | 99 | M32 explicit HTML5 economy-v1. Native C151/C156/C162 and Flash stay intact. | `protocol.js, sixcube.js` | `www/html5/src/network/` |
| `www/html5/m81337_connection.js` | 106 | M81337Connection(M81332Connection) | `m81332_economy_connection.js, m81337_rooms_protocol.js` | `www/html5/src/network/` |
| `www/html5/m81337_rooms_protocol.js` | 104 | Versioned small-server room extension. Native room/scene packets continue | `protocol.js, sixcube.js` | `www/html5/src/network/` |
| `www/html5/m81345_shop_protocol.js` | 96 | Explicit shop-v1 transport. Legacy C250 cosmetic/Guild purchases stay intact. | `protocol.js, sixcube.js` | `www/html5/src/network/` |
| `www/html5/m8_account_protocol.js` | 92 | Native schemas: server/guild_protocol.py, server/guilds.py, | `protocol.js, sixcube.js` | `www/html5/src/network/` |
| `www/html5/m8_connection.js` | 274 | M8Connection(M4Connection) | `m4.js, m810_modes.js, m81345_shop_transactions.js, m81_guild_ack.js, m8_account_protocol.js...` | `www/html5/src/network/` |
| `www/html5/m8_crystal_protocol.js` | 96 | Native crystal transport. Source: server/crystals.py and the 2026-10-14 | `protocol.js, sixcube.js` | `www/html5/src/network/` |
| `www/html5/m8_meta_protocol.js` | 139 | Native outside-battle packets, read against the current Python handlers and | `protocol.js, sixcube.js` | `www/html5/src/network/` |
| `www/html5/net.js` | 369 | NativeChannel, LobbyConnection | `protocol.js, protocol_m8.js, sixcube.js` | `www/html5/src/network/` |
| `www/html5/protocol.js` | 271 | Writer, Reader — M2 payload schemas from the 2026-10-21 Python server and extracted AS3. | `sixcube.js` | `www/html5/src/network/` |
| `www/html5/protocol_m3.js` | 17 | Native legacy S1724 in C72 may have a retained suffix. Only the session | `protocol.js, room_protocol.js, scene_protocol.js` | `www/html5/src/network/` |
| `www/html5/protocol_m4.js` | 12 | Unknown packets still follow the proven M2/M3 stream path. Every newly | `combat_protocol.js, protocol_m3.js` | `www/html5/src/network/` |
| `www/html5/protocol_m8.js` | 14 | Module helpers/UI | `m81314_protocol.js, m81329_mail_protocol.js, m81330_protocol.js, m81332_economy_protocol.js, m81337_rooms_protocol.js...` | `www/html5/src/network/` |
| `www/html5/room_protocol.js` | 164 | M3 room/prebattle wire schemas from the current Python server and native AS3. | `protocol.js, sixcube.js` | `www/html5/src/network/` |
| `www/html5/scene_protocol.js` | 118 | M3 scene wire schemas from the 2026-10-21 Python server and native AS3. | `protocol.js, sixcube.js` | `www/html5/src/network/` |
| `www/html5/sixcube.js` | 47 | SixcubeStream — Bang Bang HTML5 M1 transport: records the original wire protocol, not gameplay. | `—` | `www/html5/src/network/` |

### 4.3 Game State & Input (9 files, 2,393 LOC)

| Path | LOC | Classes / Role | Key Imports | Proposed Owner |
|---|---:|---|---|---|
| `www/html5/battle_geometry.js` | 213 | Client prediction mirrors the authoritative 72px walking footprint. | `combat_state.js` | `www/html5/src/gameplay/` |
| `www/html5/battle_input.js` | 649 | BattleInput | `combat_state.js, m6_control_contract.js, m81_input_options.js` | `www/html5/src/gameplay/` |
| `www/html5/combat_state.js` | 1148 | M4/M5 presentation state for the current Python battle server. | `m7_body_motion.js` | `www/html5/src/gameplay/` |
| `www/html5/m6_control_contract.js` | 165 | Generated by evidence/controls/extract_control_contract.py. Do not infer a kit from IDs. | `—` | `www/html5/src/gameplay/` |
| `www/html5/m810_targeting.js` | 64 | SelfTank.showSkillRange; ranges are presentation metadata, never hit tests. | `battle_effects.js, combat_state.js` | `www/html5/src/gameplay/` |
| `www/html5/m81_input_options.js` | 36 | Native action identities from SystemSetModel, separate from DOM event codes. | `—` | `www/html5/src/gameplay/` |
| `www/html5/m81_native_keycaps.js` | 2 | Generated from current packed fileList by build_m81_panel_assets.py; verified embedded native bitmap | `—` | `www/html5/src/gameplay/` |
| `www/html5/spectator.js` | 68 | SpectatorCamera — Camera-only death spectating. Source: NormalScrollManager.onTankDead, | `—` | `www/html5/src/gameplay/` |
| `www/html5/team_hud_state.js` | 48 | Module helpers/UI | `combat_state.js` | `www/html5/src/gameplay/` |

### 4.4 Rendering & Visual Presentation (36 files, 6,905 LOC)

| Path | LOC | Classes / Role | Key Imports | Proposed Owner |
|---|---:|---|---|---|
| `www/html5/battle_effects.js` | 425 | BattleEffects | `combat_state.js, m6_announcer.js, m6_visuals.js, m81314_file_timeline.js, m81314_protocol.js...` | `www/html5/src/rendering/` |
| `www/html5/battle_team.js` | 113 | BattleTeamHud | `team_hud_state.js` | `www/html5/src/rendering/` |
| `www/html5/battle_timeline.js` | 51 | NativeBodyTimeline — Root-cannon frame scripts jump to idle before displaying the jump frame. | `battle_effects.js` | `www/html5/src/rendering/` |
| `www/html5/battle_view.js` | 1263 | BattleView | `battle_effects.js, battle_geometry.js, battle_input.js, battle_team.js, battle_timeline.js...` | `www/html5/src/rendering/` |
| `www/html5/m6_announcer.js` | 95 | NativeAnnouncerQueue — Current BattleUI VIBtlMultiKillTipProxy, zh_CN DiffConfig profile. | `—` | `www/html5/src/rendering/` |
| `www/html5/m6_visuals.js` | 119 | NativeScreenShake — Exact distance frame selection used by LinkBulletView and LinkBuffView. | `—` | `www/html5/src/rendering/` |
| `www/html5/m71_body_display.js` | 119 | nor, NativeBodyDisplay, change, PNG | `battle_timeline.js, m7_body_motion.js` | `www/html5/src/rendering/` |
| `www/html5/m71_kill_banner.js` | 95 | Current BattleUI VIBtlMultiKillTipProxy/MultiKillTipCom presentation only. | `m81338_level_looks.js` | `www/html5/src/rendering/` |
| `www/html5/m72_cannon_presentation.js` | 209 | NativeCannonPresentation — Match IronManActions.bot_beam_dest's shortest arc, including its -180 | `m72_status_presentation.js` | `www/html5/src/rendering/` |
| `www/html5/m72_speed_trail.js` | 192 | NativeSpeedTrail | `m72_status_presentation.js, m7_body_motion.js` | `www/html5/src/rendering/` |
| `www/html5/m72_sprite_filters.js` | 268 | NativeColorFilterRenderer — Native ColorMatrixFilter presentation for already-composited sprite groups. | `—` | `www/html5/src/rendering/` |
| `www/html5/m72_status_presentation.js` | 172 | never, NativeStatusPresentation, changes — Presentation only: current TankLib BuffTool, CTank/TankBodyBase/Tan | `—` | `www/html5/src/rendering/` |
| `www/html5/m7_body_motion.js` | 220 | NativeBodyTurn, NativeBitmapBodyTimeline — Native tank-body presentation only. This module never moves actors, | `—` | `www/html5/src/rendering/` |
| `www/html5/m7_robo_camera.js` | 118 | RoboCamera — Presentation-only camera for the current native Robo scene. | `—` | `www/html5/src/rendering/` |
| `www/html5/m7_robo_floats.js` | 81 | Native bitmap damage/cure presentation; no damage is calculated here. | `—` | `www/html5/src/rendering/` |
| `www/html5/m7_robo_hud.js` | 964 | RoboHud | `combat_state.js, m71_kill_banner.js, m810_objectives.js, m811_death.js, m81338_level_looks.js...` | `www/html5/src/rendering/` |
| `www/html5/m7_robo_world.js` | 293 | RoboWorld | `battle_effects.js, combat_state.js, m7_robo_floats.js, m81331_locale.js, tank_appearance.js` | `www/html5/src/rendering/` |
| `www/html5/m7_skill_names.js` | 77 | M7SkillNames — EffectLayer.showSkillName, using original named SWF timelines. This does not | `—` | `www/html5/src/rendering/` |
| `www/html5/m7_skill_presentation.js` | 62 | Presentation-only transforms from the current Flash CTank/ObjThrowProxy. | `—` | `www/html5/src/rendering/` |
| `www/html5/m810_objectives.js` | 73 | Display only. Ownership, capture seconds and score are S1565/S1731/S1732. | `battle_effects.js, combat_state.js, m811_death.js` | `www/html5/src/rendering/` |
| `www/html5/m811_death.js` | 77 | Native Sinh Tử map resources and round presentation; no client combat rules. | `—` | `www/html5/src/rendering/` |
| `www/html5/m812_halos.js` | 65 | Module helpers/UI | `m81_native_panel.js, m81_num_paging.js, m8_ui_helpers.js` | `www/html5/src/rendering/` |
| `www/html5/m81314_companion_render.js` | 39 | CTank.initTankEquip -> TankApparatusView: one local-origin MovieClip plus | `battle_effects.js, m81314_protocol.js, m81330_protocol.js` | `www/html5/src/rendering/` |
| `www/html5/m81314_file_timeline.js` | 117 | Plain CLoader movies, unlike CMovieClipLite, own their root playback state. | `—` | `www/html5/src/rendering/` |
| `www/html5/m81315_pve_hud.js` | 108 | PveBossGroups, PveBossHud(PveBossGroups) | `m81314_protocol.js, tank_appearance.js` | `www/html5/src/rendering/` |
| `www/html5/m81323_pve_effects.js` | 350 | OfflinePveEffects — Explicit OFFLINE presentation, not an extracted Flash effect. The native | `combat_state.js, m81314_protocol.js` | `www/html5/src/rendering/` |
| `www/html5/m81330_worldboss_hud.js` | 32 | Module helpers/UI | `m81330_protocol.js, m81330_state.js` | `www/html5/src/rendering/` |
| `www/html5/m81332_visual_fixes.js` | 34 | M32 source-pinned presentation fixes. Original atlases remain byte-identical. | `—` | `www/html5/src/rendering/` |
| `www/html5/m81336_magneto_fx.js` | 98 | Restore the source two-bar R removal movie without changing the native | `m81333_skins.js` | `www/html5/src/rendering/` |
| `www/html5/m81336_timegoddess_fx.js` | 122 | Only the supplied Time Goddess presentation changes. Native skill IDs, | `m81333_skins.js` | `www/html5/src/rendering/` |
| `www/html5/m83_battle_halo.js` | 107 | CTank/TankShadow.initBuff and CTank.addBuffSwf. This module only adds | `m83_effect_timeline.js` | `www/html5/src/rendering/` |
| `www/html5/m83_effect_timeline.js` | 50 | NativeEffectClock — The served TankLoader/TankLib stage runs at 24 fps. CMovieClipLite registers | `—` | `www/html5/src/rendering/` |
| `www/html5/m88_tank_level_fx.js` | 152 | M88TankLevelEffect — UI1 PrositTankUpView. Native pixels and the audited light.swf AS2 script. | `m83_tank_presentation.js` | `www/html5/src/rendering/` |
| `www/html5/scene_items.js` | 160 | SceneItemRenderer — BattleObjectTool.getObjectType and TankActions.add_object: top six bits are | `combat_state.js, m81330_assets.js` | `www/html5/src/rendering/` |
| `www/html5/sprite_surface.js` | 311 | SpriteSurface — A small textured-quad renderer; it has no game or collision logic. | `m72_sprite_filters.js` | `www/html5/src/rendering/` |
| `www/html5/tank_appearance.js` | 74 | CTank.changeTankOutlook presentation only. Native packets own buff changes. | `m81338_level_looks.js` | `www/html5/src/rendering/` |

### 4.5 Audio (2 files, 216 LOC)

| Path | LOC | Classes / Role | Key Imports | Proposed Owner |
|---|---:|---|---|---|
| `www/html5/m6_audio.js` | 153 | NativeBattleAudio — SoundManager.getPanning/getVol + ScrollDefine constants, current Flash. | `—` | `www/html5/src/audio/` |
| `www/html5/m82_menu_audio.js` | 63 | M82MenuAudio — SettingsAudioProxy defaults; SystemSetModel keeps these preferences locally. | `—` | `www/html5/src/audio/` |

### 4.6 Resources & Catalog Loaders (22 files, 3,309 LOC)

| Path | LOC | Classes / Role | Key Imports | Proposed Owner |
|---|---:|---|---|---|
| `www/html5/battle_assets.js` | 188 | BattleAssets — Resolves only assets extracted from the current source pack. Missing resources | `—` | `www/html5/src/resources/` |
| `www/html5/m6_assets.js` | 520 | M6Assets(BattleAssets) | `battle_assets.js, m810_modes.js, m811_death.js, m81314_assets.js, m81319_tanks.js...` | `www/html5/src/resources/` |
| `www/html5/m7_assets.js` | 354 | M7Assets(M6Assets) | `m6_assets.js, m810_modes.js, m81314_assets.js, m81314_presentation.js, m81314_protocol.js...` | `www/html5/src/resources/` |
| `www/html5/m81314_assets.js` | 112 | Share the immutable source document between outside menus and the battle | `m81314_file_timeline.js, m81314_protocol.js, m81330_protocol.js` | `www/html5/src/resources/` |
| `www/html5/m81314_presentation.js` | 70 | Overlay only verified presentation fields. The 88-tank roster and all combat | `—` | `www/html5/src/resources/` |
| `www/html5/m81318_crystal_art.js` | 58 | Exact 100x100 PNGs from the 02/11 Flash supplement, selected by nItemId | `—` | `www/html5/src/resources/` |
| `www/html5/m81318_pve_art.js` | 44 | StartGame_t.swf (InstanceFrame.swfStartGame), audited from the original | `—` | `www/html5/src/resources/` |
| `www/html5/m81319_tanks.js` | 180 | M81319's three explicitly approved native kits. This sidecar supplies art | `m81314_file_timeline.js` | `www/html5/src/resources/` |
| `www/html5/m81328_icons.js` | 75 | Visual-only repairs found by the complete native Skill/Item icon audit. | `—` | `www/html5/src/resources/` |
| `www/html5/m81330_assets.js` | 154 | Module helpers/UI | `m81314_file_timeline.js, m81330_protocol.js` | `www/html5/src/resources/` |
| `www/html5/m81331_locale.js` | 93 | M31 exact Vietnamese display overrides. Never translate player names, | `—` | `www/html5/src/resources/` |
| `www/html5/m81333_lac_skin.js` | 133 | Exact source-complete cosmetic pack. Native Lạc Long Quân keeps its387 kit; | `m81333_skins.js` | `www/html5/src/resources/` |
| `www/html5/m81333_skins.js` | 159 | The supplied November source already contains this art. M33 completes only | `—` | `www/html5/src/resources/` |
| `www/html5/m81334_skins.js` | 162 | Only the source-complete Hải Linh cosmetic is enabled. The five other | `m81333_skins.js` | `www/html5/src/resources/` |
| `www/html5/m81335_icons.js` | 83 | Reviewed item artwork only. No item/skin is added or unlocked by this module. | `—` | `www/html5/src/resources/` |
| `www/html5/m81335_skins.js` | 130 | Cosmetic presentation only, pinned to exact M34. This module has no network | `m81333_skins.js` | `www/html5/src/resources/` |
| `www/html5/m81338_level_looks.js` | 126 | Source artwork only. M40 makes these appearances explicit level-unlocked | `m81333_skins.js` | `www/html5/src/resources/` |
| `www/html5/m82_menu_animation.js` | 118 | M82MenuAnimations — Movie roots without animated children use lossless browser image playback. | `m82_swf_player.js, m8_ui_helpers.js` | `www/html5/src/resources/` |
| `www/html5/m82_swf_player.js` | 147 | M82OriginalMenuMovie — Pinned offline Ruffle is used for original menu artwork. | `—` | `www/html5/src/resources/` |
| `www/html5/m85_settings_assets.js` | 2 | Generated by build_m85_settings_assets.py from the active packed fileList. | `—` | `www/html5/src/resources/` |
| `www/html5/m88_guild_assets.js` | 69 | Additional native Guild art. No gameplay values or ownership are created. | `—` | `www/html5/src/resources/` |
| `www/html5/m8_assets.js` | 332 | M8BattleAssets(M7Assets), M8UIAssets | `m6_assets.js, m7_assets.js, m7_robo_hud.js, m81314_assets.js, m81314_presentation.js...` | `www/html5/src/resources/` |

### 4.7 Feature UI & Outside-Battle Modules (78 files, 13,556 LOC)

| Path | LOC | Classes / Role | Key Imports | Proposed Owner |
|---|---:|---|---|---|
| `www/html5/m810_modes.js` | 86 | Module helpers/UI | `m811_death.js, m81314_protocol.js, m81330_protocol.js, m89_pk_maps.js` | `www/html5/src/features/` |
| `www/html5/m81314_companion_math.js` | 220 | Read-only HelperTool / server.boosters formulas. No inventory mutation or RNG. | `—` | `www/html5/src/features/` |
| `www/html5/m81314_companions.js` | 897 | M81314Companions | `m81314_companion_math.js, m81315_companion_feedback.js, m81316_panel_art.js, m81317_companion_tooltip.js, m81332_economy_ui.js...` | `www/html5/src/features/` |
| `www/html5/m81314_pve.js` | 842 | M81314Pve | `m81314_companion_math.js, m81314_protocol.js, m81314_state.js, m81316_panel_art.js, m81317_pve_tip_data.js...` | `www/html5/src/features/` |
| `www/html5/m81314_result.js` | 232 | Module helpers/UI | `battle_effects.js, m81314_protocol.js, m81314_state.js, m81316_result_art.js, m83_chrome.js...` | `www/html5/src/features/` |
| `www/html5/m81314_state.js` | 33 | Detached, reply-only companion/PvE presentation. Inventory stays in M8. | `—` | `www/html5/src/features/` |
| `www/html5/m81315_companion_feedback.js` | 208 | M81315CompanionFeedback — ItemManager.onNotifyBoosterResult -> PrositHelperUpView / UILayer. The | `m82_menu_audio.js` | `www/html5/src/features/` |
| `www/html5/m81316_panel_art.js` | 358 | Original Flash PNGs, copied byte-for-byte; see panel_art_source_manifest.json. | `—` | `www/html5/src/features/` |
| `www/html5/m81316_result_art.js` | 62 | Original embedded Flash bitmaps; see result_art_source_manifest.json. | `—` | `www/html5/src/features/` |
| `www/html5/m81317_companion_tooltip.js` | 319 | M81317TooltipLayer — All values come from the native item/booster tables and the current item | `m81314_companion_math.js, m81316_panel_art.js, m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m81317_pve_tip_data.js` | 99 | Display-only MapDropTemplate preview. InstanceView.refreshRewardBox uses | `—` | `www/html5/src/features/` |
| `www/html5/m81327_pve_room.js` | 482 | PveRoomView, is — RoomFrame.PVE / RoomPlayerFrame / RoomTipsFrame, native 1018×618. | `m81314_companion_math.js, m81314_state.js, m81327_pve_room_art.js, m81330_room_layout.js, m81_native_panel.js...` | `www/html5/src/features/` |
| `www/html5/m81327_pve_room_art.js` | 198 | Original Flash PvE-room art, recovered without resizing or redraw. | `—` | `www/html5/src/features/` |
| `www/html5/m81329_mail_ui.js` | 154 | M81329Mailbox | `m81_native_panel.js, m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m8132_selection_preview.js` | 29 | These three legacy head aliases are direction/animation sprite sheets, | `m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m81330_crystal_chrome.js` | 62 | The audited reward movie needs its full, exact craft backdrop for native | `—` | `www/html5/src/features/` |
| `www/html5/m81330_room_layout.js` | 97 | Shared room-only geometry. Native logical pixels; the stage owns scaling. | `m83_chrome.js` | `www/html5/src/features/` |
| `www/html5/m81330_state.js` | 59 | Module helpers/UI | `m81330_protocol.js` | `www/html5/src/features/` |
| `www/html5/m81330_worldboss_ui.js` | 122 | M81330WorldBoss | `m81330_state.js, m81_native_panel.js, m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m81332_economy_ui.js` | 127 | M81332EconomyDialog | `m81332_economy_protocol.js, m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m81337_rooms_ui.js` | 162 | Module helpers/UI | `m81330_room_layout.js, m81337_rooms_protocol.js, m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m81343_guild_skills.js` | 271 | M43 native Guild skill presentation. ClanSkillFrame/ClanSkillItemFrame | `m81_native_panel.js, m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m81345_shop_transactions.js` | 140 | NormalShopTransactions | `m81345_shop_protocol.js` | `www/html5/src/features/` |
| `www/html5/m81345_shop_ui.js` | 236 | Module helpers/UI | `m81345_shop_protocol.js, m81_native_panel.js, m84_character.js, m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m813_ranked.js` | 74 | Local ranked matches: server-owned rating, season, history and map selection. | `m810_modes.js, m81337_rooms_ui.js, m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m81_account_paging.js` | 79 | Separate native account pagers, NOT Garage NumPaging or crystal II controls. | `m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m81_crystal_view.js` | 28 | CrystalTool.getSchemeAttrDesc/getCrystalSchemeTotalLevel: sum by (type,valueType), | `—` | `www/html5/src/features/` |
| `www/html5/m81_flow_layout.js` | 7 | Literal SelectTankFrameNew + BattleLoadingView.initPvpCell / loading MXML. | `—` | `www/html5/src/features/` |
| `www/html5/m81_garage_wizard.js` | 136 | Readonly TankWizardPanel. Geometry/art from the native garage, data from the | `m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m81_guild_ack.js` | 32 | Postconditions prevent unrelated guild broadcasts from completing a mutation. | `—` | `www/html5/src/features/` |
| `www/html5/m81_guild_applications.js` | 39 | ClanApplyListFrame MANAGE / ClanApplyItemRenderer, guild_20261015. | `m81_native_panel.js, m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m81_guild_create.js` | 49 | CreateCorpsFrame 398×326 / CreateClanFrame 358×230, original guild source. | `m81_native_panel.js, m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m81_guild_donation.js` | 67 | CorpsDonateFrame (398×326) + CorpsMemberDonateView. UI displays contribution; | `m81_native_panel.js, m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m81_guild_invite.js` | 28 | ClanInviteFrame 358×258; the selected native team belongs to the caller. | `m81_native_panel.js, m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m81_guild_management.js` | 107 | Native guilds.py management; Flash CorpsRecruitSettingProxy / GUILD_SETTING_BIT. | `m81_guild_applications.js, m81_guild_recruitment.js, m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m81_guild_member_options.js` | 18 | ClanMemberOptionFrame: native 180×320 VBox and LinkButton palette. | `m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m81_guild_members.js` | 55 | Read-only ClanMemberListFrame (489×320), MyCorpsListItemRenderer and | `m81_native_panel.js, m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m81_guild_move.js` | 60 | TeamChooseJoinView → ClanChooseJoinFrame / TeamExchangeView → ClanExchangeFrame. | `m81_native_panel.js, m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m81_guild_recruitment.js` | 31 | CorpsRecruitSettingFrame: native 472×359, exact embedded bitmap skins. | `m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m81_guild_team_info.js` | 57 | Read-only TeamInfoFrame/ClanMemberRender, guild_20261015 native source. | `m81_guild_members.js, m81_native_panel.js, m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m81_guild_view.js` | 96 | Presentation only. Source: guild_20261015/mxml/clan/CorpsFrame.as: | `m81343_guild_skills.js, m81_guild_management.js, m81_native_panel.js, m8_account_state.js, m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m81_military.js` | 108 | Native source: military_rank_20261015/decompiled/scripts/II/{mxml,view}/tank/militaryRank. | `m82_account_shell.js, m8_account_state.js, m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m81_native_panel.js` | 104 | Geometry transcribed from mxml/common/Box1.as, Box2.as (as3_tanklib_full), | `—` | `www/html5/src/features/` |
| `www/html5/m81_num_paging.js` | 41 | NumPaging.as + NumPagingProxy.as: 34px pitch, four visible pages in Garage. | `m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m81_profile.js` | 96 | Module helpers/UI | `m81_account_paging.js, m81_military.js, m81_native_panel.js, m84_character.js, m84_profile.js...` | `www/html5/src/features/` |
| `www/html5/m81_selection_info.js` | 84 | Readonly TankInfoFrame / TankInfoProxy (prebattle_select_20261017). | `m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m81_settings.js` | 419 | M81Settings | `m81_input_options.js, m81_native_panel.js, m83_chrome.js, m85_settings_assets.js, m8_ui_helpers.js...` | `www/html5/src/features/` |
| `www/html5/m81_shop_confirmation.js` | 46 | AvatarBuyAskFrame native geometry. Only the current permanent cosmetic offer | `m81_native_panel.js, m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m82_account_shell.js` | 74 | Shell geometry from the served CharModuleFactory CharFrame/PackageComponent | `m81_native_panel.js, m83_chrome.js, m84_character.js, m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m82_common_ask.js` | 81 | Module helpers/UI | `m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m82_leaderboard.js` | 165 | Native public lists: RankModuleFactory CorpsRankProxy / TeamRankProxy, | `m81_account_paging.js, m81_native_panel.js, m81_profile.js, m84_character.js, m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m82_selection_extras.js` | 90 | SelectionExtras — Native SelectExtraFuncProxy / SelectTankWindow / CorpsSkillSelectProxy. | `m81_native_panel.js, m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m83_chrome.js` | 127 | CoinProxy's active vi_VN "silver" state: cash, gift(m_iSilver), gold(m_iGolden). | `m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m83_flash_layout.js` | 22 | Game360MainFrame: stretch the sea backdrop, center an unscaled 1000x600 | `—` | `www/html5/src/features/` |
| `www/html5/m83_tank_presentation.js` | 52 | Current TankLib InitTankAvatarProxy + AvatarLite. A missing custom halo is | `—` | `www/html5/src/features/` |
| `www/html5/m84_character.js` | 120 | Literal native geometry comes from CharAvatarFrame and PlayerInfoFrame. The | `m83_chrome.js, m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m84_crystal_reward.js` | 208 | M84CrystalReward | `m82_swf_player.js, m83_effect_timeline.js, m84_crystal_reward_data.js, m88_crystal_reward_layout.js` | `www/html5/src/features/` |
| `www/html5/m84_crystal_reward_data.js` | 51 | Data-only binding for the two audited crystal reward movies. | `—` | `www/html5/src/features/` |
| `www/html5/m84_crystal_view.js` | 80 | VICrystalRmdLstProxy / TankUtil.getTankInstTheBest. A recommendation is | `m81_crystal_view.js` | `www/html5/src/features/` |
| `www/html5/m84_flow.js` | 309 | Module helpers/UI | `m810_modes.js, m81330_room_layout.js, m81337_rooms_ui.js, m813_ranked.js, m81_native_panel.js...` | `www/html5/src/features/` |
| `www/html5/m84_inventory.js` | 90 | Module helpers/UI | `m84_character.js, m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m84_profile.js` | 170 | Module helpers/UI | `m81316_panel_art.js, m81317_companion_tooltip.js, m81_native_panel.js, m82_leaderboard.js, m84_character.js...` | `www/html5/src/features/` |
| `www/html5/m84_shop.js` | 107 | Module helpers/UI | `m81345_shop_ui.js, m81_native_panel.js, m84_character.js, m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m85_settings_host.js` | 32 | A single settings surface for the lobby and battle. It lives outside the | `—` | `www/html5/src/features/` |
| `www/html5/m85_tank_ui.js` | 173 | Active Flash TankSkinAttrView and MouseHintBase presentation helpers. | `m81338_level_looks.js, m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m86_loading.js` | 216 | M86LoadingView — Native NewBattlePlayerLoadingFrame / PlayerLoadingProxy presentation. | `m81314_protocol.js, m81316_result_art.js, m81330_protocol.js, m81_flow_layout.js, m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m86_postmatch.js` | 696 | PostmatchFlow, M86Postmatch | `m81314_result.js, m83_chrome.js, m8_assets.js, m8_ui_helpers.js` | `www/html5/src/features/` |
| `www/html5/m88_crystal_reward_layout.js` | 26 | Native VICrystalMakeView centers its1200×800 content, not its1230×870 | `—` | `www/html5/src/features/` |
| `www/html5/m89_pk_maps.js` | 96 | The existing native PK modes, not a client-side game-rule implementation. | `—` | `www/html5/src/features/` |
| `www/html5/m8_account_state.js` | 50 | Only accepted native packets update this view. It contains no combat rules. | `—` | `www/html5/src/features/` |
| `www/html5/m8_account_ui.js` | 487 | M8AccountUI | `m81332_economy_ui.js, m81345_shop_ui.js, m81_account_paging.js, m81_guild_create.js, m81_guild_donation.js...` | `www/html5/src/features/` |
| `www/html5/m8_crystal_state.js` | 128 | Pure native crystal view state and local draft validation. The authoritative | `—` | `www/html5/src/features/` |
| `www/html5/m8_crystals.js` | 880 | M8Crystals | `m81330_crystal_chrome.js, m81_crystal_view.js, m81_native_panel.js, m82_common_ask.js, m84_crystal_reward.js...` | `www/html5/src/features/` |
| `www/html5/m8_flow_state.js` | 181 | Outside-battle presentation from the current native room protocol. | `—` | `www/html5/src/features/` |
| `www/html5/m8_garage.js` | 694 | M8Garage | `m812_halos.js, m81330_room_layout.js, m81_garage_wizard.js, m81_num_paging.js, m83_tank_presentation.js...` | `www/html5/src/features/` |
| `www/html5/m8_meta_state.js` | 209 | Pure native meta-state reducer. Nothing is optimistically granted or deducted. | `—` | `www/html5/src/features/` |
| `www/html5/m8_ui.js` | 538 | M8UI | `m810_modes.js, m81314_pve.js, m81330_protocol.js, m81330_worldboss_ui.js, m81337_rooms_ui.js...` | `www/html5/src/features/` |
| `www/html5/m8_ui_helpers.js` | 48 | Small DOM helpers. Native/user text is always textContent, never HTML. | `—` | `www/html5/src/features/` |

### 4.8 Diagnostics & Recovery (1 files, 72 LOC)

| Path | LOC | Classes / Role | Key Imports | Proposed Owner |
|---|---:|---|---|---|
| `www/html5/m84_battle_recovery.js` | 72 | BattleRenderRecovery — Renderer recovery remains available even when RoboHud never initialized. | `—` | `www/html5/src/diagnostics/` |

## 5. Frontend CSS, JSON Catalogs, Admin UI, Database & Deployment

### 5.1 Stylesheets (`www/html5/*.css` — 34 files, 1618 LOC)

`www/html5/battle.css` (20 LOC), `www/html5/m7_battle.css` (20 LOC), `www/html5/m7_robo_hud.css` (185 LOC), `www/html5/m8.css` (169 LOC), `www/html5/m81314_companions.css` (152 LOC), `www/html5/m81314_pve.css` (73 LOC), `www/html5/m81314_result.css` (23 LOC), `www/html5/m81317_companion_tooltip.css` (27 LOC), `www/html5/m81327_pve_room.css` (57 LOC), `www/html5/m81329_mail.css` (50 LOC), `www/html5/m81330_room.css` (14 LOC), `www/html5/m81330_worldboss.css` (21 LOC), `www/html5/m81332_economy.css` (7 LOC), `www/html5/m81337_rooms_ui.css` (31 LOC), `www/html5/m81345_shop.css` (23 LOC), `www/html5/m813_ranked.css` (15 LOC), `www/html5/m81_garage_wizard.css` (14 LOC), `www/html5/m81_guild_view.css` (121 LOC), `www/html5/m81_military.css` (17 LOC), `www/html5/m81_native_panel.css` (10 LOC), `www/html5/m81_selection_info.css` (25 LOC), `www/html5/m81_settings.css` (55 LOC), `www/html5/m81_shop_confirmation.css` (17 LOC), `www/html5/m82_account_shell.css` (35 LOC), `www/html5/m82_common_ask.css` (10 LOC), `www/html5/m82_leaderboard.css` (61 LOC), `www/html5/m82_selection_extras.css` (15 LOC), `www/html5/m84_account_panels.css` (66 LOC), `www/html5/m84_flow.css` (19 LOC), `www/html5/m86_loading.css` (31 LOC), `www/html5/m86_postmatch.css` (60 LOC), `www/html5/m8_account.css` (71 LOC), `www/html5/m8_garage.css` (97 LOC), `www/html5/style.css` (7 LOC)

### 5.2 Top-Level JSON Asset Catalogs (`www/html5/*.json` — 48 files, 153.35 MB)

| Catalog Path | Size | Role | Proposed Target |
|---|---:|---|---|
| `www/html5/m81314_assets_catalog.json` | 60.44 MB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m6_asset_catalog.json` | 43.53 MB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m7_robo_ui_catalog.json` | 17.29 MB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m8_garage_catalog.json` | 8.08 MB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m81331_locale_catalog.json` | 5.97 MB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m810_modes_catalog.json` | 2.74 MB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m81335_skins_catalog.json` | 2.41 MB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m81333_lac_skin_catalog.json` | 1.76 MB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m89_pk_catalog.json` | 1.59 MB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m81319_tanks_catalog.json` | 1.43 MB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m81_panel_catalog.json` | 1.0 MB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m81334_skins_catalog.json` | 0.97 MB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m82_animation_catalog.json` | 0.73 MB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m81330_worldboss_catalog.json` | 0.71 MB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m83_presentation_catalog.json` | 0.62 MB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m84_panels_catalog.json` | 0.52 MB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m8_ui_catalog.json` | 0.45 MB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m811_death_catalog.json` | 0.42 MB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m81338_level_looks_catalog.json` | 0.37 MB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m88_guild_catalog.json` | 0.31 MB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m86_loading_catalog.json` | 0.28 MB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m84_flow_catalog.json` | 0.26 MB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m83_chrome_catalog.json` | 0.25 MB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m8_account_catalog.json` | 0.19 MB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m72_buff_texts.json` | 0.16 MB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m3_asset_catalog.json` | 0.12 MB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m86_postmatch_catalog.json` | 88.1 KB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m81335_icons_catalog.json` | 79.5 KB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m85_tank_catalog.json` | 69.3 KB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m8_crystal_catalog.json` | 65.7 KB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m81314_presentation_catalog.json` | 64.1 KB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m81336_timegoddess_fx_catalog.json` | 62.8 KB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m83_battle_halo_catalog.json` | 56.1 KB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m84_crystal_catalog.json` | 55.0 KB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m82_shell_catalog.json` | 54.3 KB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m81315_pve_hud_catalog.json` | 40.7 KB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m81333_skins_catalog.json` | 38.6 KB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m71_skill_name_catalog.json` | 36.1 KB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m81330_crystal_reward_catalog.json` | 24.3 KB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m81336_magneto_fx_catalog.json` | 14.3 KB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m71_kill_banner_catalog.json` | 9.4 KB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m81342_local_pve_catalog.json` | 7.7 KB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m72_status_catalog.json` | 6.3 KB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/tank_catalog.json` | 4.0 KB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m812_halo_catalog.json` | 3.4 KB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m82_audio_catalog.json` | 2.4 KB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m88_tank_level_catalog.json` | 1.9 KB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |
| `www/html5/m81328_icons_catalog.json` | 1.8 KB | Runtime asset/localization/balance catalog | `www/html5/assets_catalogs/` (chunked + precompressed) |

### 5.3 Admin UI (`www/admin/`), Database (`data/`), Runtime (`runtime/`) & Deployment

| Path | Size | Responsibility | Proposed Owner |
|---|---:|---|---|
| `www/admin/buff/accounts.css` | 1.8 KB | Local gift-mail & account admin portal | `www/admin/` |
| `www/admin/buff/accounts.js` | 14.1 KB | Local gift-mail & account admin portal | `www/admin/` |
| `www/admin/buff/admin.css` | 8.9 KB | Local gift-mail & account admin portal | `www/admin/` |
| `www/admin/buff/admin.js` | 24.0 KB | Local gift-mail & account admin portal | `www/admin/` |
| `www/admin/buff/index.html` | 11.6 KB | Local gift-mail & account admin portal | `www/admin/` |
| `data/bangbang.sqlite3` | 13.15 MB | SQLite WAL DB (98 `client_*` tables + 27 runtime tables) | `data/bangbang.sqlite3` |
| `data/admin_buff.key` | 64 B | Loopback-only 256-bit admin secret key | `data/admin_buff.key` |
| `runtime/python/*` | 20.35 MB | Portable CPython 3.13.15 x64 interpreter & stdlib | `runtime/python/` |
| `Choi_Ngay.bat` | 483 B | Windows one-click portable launcher | `Choi_Ngay.bat` |
| `README.md` | 11.7 KB | Player guide, controls, Web Buff & LAN constraints | `README.md` |
| `www/index.html` | 212 B | Minimal redirect to `/html5/` | `www/index.html` |