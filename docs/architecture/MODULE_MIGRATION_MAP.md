# BangBang HTML5 Offline — Module Migration Map

Complete old-to-target path mapping for every module in `server/`, `server/native/`, `www/html5/`, and `www/admin/`.

> **Compatibility Rule**: During Phases 1–2, top-level shim modules in `server/*.py` and `www/html5/index.html` import maps preserve existing entrypoints (`Choi_Ngay.bat`, `server/portable_launcher.py`, `server/app.py`, `/html5/`, `/admin/buff/`, `/api/*`, `/html5/ws`) with zero breaking URL or CLI changes.

## 1. Python Backend Migration Map (236 Modules)

### 1.1 Core, Services, AI, Modes, Network & Persistence

| Current Path | LOC | Target Path | Migration Notes |
|---|---:|---|---|
| `server/account_lifecycle.py` | 48 | `server/bangbang/services/account_lifecycle.py` | Account lock & deletion checks |
| `server/admin_accounts.py` | 339 | `server/bangbang/services/admin_accounts.py` | Admin account CRUD |
| `server/admin_buff.py` | 471 | `server/bangbang/network/admin_routes.py` | Loopback gift-mail admin API |
| `server/admin_buff_launcher.py` | 56 | `server/bangbang/application/admin_buff_launcher.py` | CLI helper shim if invoked directly |
| `server/app.py` | 365 | `server/bangbang/network/http_server.py` | Keep thin server/app.py entrypoint calling bangbang.application.main() |
| `server/auth_store.py` | 97 | `server/bangbang/services/auth_service.py` | Session & password auth via AccountRepo |
| `server/base_mode.py` | 187 | `server/bangbang/gameplay/modes/pvp/base_mode.py` | Base turret destruction mode |
| `server/battle_entry.py` | 207 | `server/bangbang/services/battle_entry.py` | Build entry snapshot packets |
| `server/battle_levels.py` | 111 | `server/bangbang/gameplay/modifiers/battle_levels.py` | Pass template provider instead of storage |
| `server/battle_map.py` | 311 | `server/bangbang/engine/geometry.py` | Inject TemplateProvider instead of importing storage |
| `server/battle_participants.py` | 57 | `server/bangbang/engine/viewers.py` | Viewer visibility & private packet scoping |
| `server/battle_persistence.py` | 474 | `server/bangbang/engine/snapshot.py` | Pure graph codec; DB I/O moved to persistence/checkpoint_writer.py |
| `server/battle_runtime.py` | 1779 | `server/bangbang/engine/world.py + engine/actor.py` | Extract SimulationWorld + ActorBase; remove tank registry cycle |
| `server/boosters.py` | 352 | `server/bangbang/services/booster_service.py` | Battle booster cards |
| `server/borrowed_e.py` | 218 | `server/bangbang/gameplay/tanks/borrowing/borrowed_e.py` | Borrowed-E registry |
| `server/borrowed_e_rules.py` | 188 | `server/bangbang/gameplay/tanks/borrowing/borrowed_e_rules.py` | Borrowed-E skill validation |
| `server/bot_ai.py` | 1128 | `server/bangbang/ai/navigation.py + ai/legacy/legacy_policy.py` | Separate NavigationGrid/A* from legacy bot policy |
| `server/bot_cosmetics.py` | 55 | `server/bangbang/ai/cosmetics.py` | Bot skin/halo assignment |
| `server/bot_elite.py` | 1113 | `server/bangbang/ai/elite/elite_policy.py` | ProV3 tactical AI |
| `server/bot_engagement.py` | 109 | `server/bangbang/ai/elite/engagement.py` | ProV3 target engagement |
| `server/bot_execution.py` | 117 | `server/bangbang/ai/elite/execution.py` | ProV3 execute heuristics |
| `server/bot_guild_ai.py` | 67 | `server/bangbang/ai/elite/guild_ai.py` | ProV3 guild skill AI |
| `server/bot_loadouts.py` | 126 | `server/bangbang/ai/loadouts.py` | Bot tank stats/crystals/ranked scaling |
| `server/bot_obstacles.py` | 78 | `server/bangbang/ai/obstacles.py` | Dynamic obstacle extraction |
| `server/bot_policy.py` | 58 | `server/bangbang/ai/policy.py` | BotPolicy Protocol & match policy selection |
| `server/bot_pro_hazards.py` | 217 | `server/bangbang/ai/elite/pro_hazards.py` | ProV3 hazard avoidance |
| `server/bot_pro_navigation.py` | 231 | `server/bangbang/ai/elite/pro_navigation.py` | ProV3 hazard-aware pathing |
| `server/bot_setup.py` | 197 | `server/bangbang/services/bot_setup_service.py` | Bot room setup persistence |
| `server/bot_teamwork.py` | 1125 | `server/bangbang/ai/elite/teamwork.py` | ProV3 team coordination |
| `server/capi.py` | 90 | `server/bangbang/network/capi_routes.py` | Legacy /capi router |
| `server/character_info.py` | 231 | `server/bangbang/network/character_capi.py` | Public character/rank HTTP routes |
| `server/character_rename.py` | 77 | `server/bangbang/services/character_rename.py` | Character rename transaction |
| `server/characters.py` | 214 | `server/bangbang/services/character_service.py` | Character creation, login payload, locks |
| `server/combat_data.py` | 91 | `server/bangbang/persistence/template_repo.py` | Implements TemplateProvider Port |
| `server/combat_geometry.py` | 144 | `server/bangbang/engine/collision.py` | Pure segment/circle/rect collision |
| `server/combat_math.py` | 443 | `server/bangbang/engine/combat_math.py` | Pure Decimal combat math |
| `server/combat_protocol.py` | 103 | `server/bangbang/network/combat_codecs.py` | Binary scene/move/skill packet encoders |
| `server/cosmetic_shop.py` | 199 | `server/bangbang/services/cosmetic_shop_service.py` | Avatar/skin shop |
| `server/cow_objectives.py` | 153 | `server/bangbang/gameplay/modes/pvp/cow_objectives.py` | Cow escort map objectives |
| `server/cpp_backend.py` | 326 | `server/bangbang/native/accel.py` | Keep C++ ABI 1 loader & self-test |
| `server/crystal_combat.py` | 65 | `server/bangbang/gameplay/modifiers/crystal_combat.py` | In-battle crystal stat/regen hooks |
| `server/crystals.py` | 337 | `server/bangbang/services/crystal_service.py` | Crystal boards & synthesis |
| `server/death_city.py` | 124 | `server/bangbang/gameplay/maps/death_city.py` | Death city map rules |
| `server/death_mode.py` | 200 | `server/bangbang/gameplay/modes/pvp/death_mode.py` | Deathmatch round collapse mode |
| `server/display_locale.py` | 33 | `server/bangbang/services/display_locale.py` | Read from persistence/data instead of www/html5 |
| `server/escort_mode.py` | 184 | `server/bangbang/gameplay/modes/pvp/escort_mode.py` | Escort bomb mode |
| `server/fastfood_map.py` | 56 | `server/bangbang/gameplay/maps/fastfood_map.py` | Fastfood map triggers |
| `server/guild_combat.py` | 260 | `server/bangbang/gameplay/modifiers/guild_combat.py` | Guild active/passive battle skills |
| `server/guild_protocol.py` | 275 | `server/bangbang/network/guild_codecs.py` | Guild packets & HTTP routes |
| `server/guilds.py` | 680 | `server/bangbang/services/guild_service.py` | Guild CRUD & membership |
| `server/html5_bridge.py` | 763 | `server/bangbang/network/ws_bridge.py` | Re-export in server/html5_bridge.py during Phase 1-2 |
| `server/inventory.py` | 119 | `server/bangbang/services/inventory_service.py` | Item bag loading/saving |
| `server/kakashi_borrowing.py` | 222 | `server/bangbang/gameplay/tanks/borrowing/kakashi_borrowing.py` | Borrowed-E coordinator |
| `server/lightning_map.py` | 144 | `server/bangbang/gameplay/maps/lightning_map.py` | Lightning hazard map |
| `server/mail_rewards.py` | 293 | `server/bangbang/services/mail_rewards.py` | Reward validation for admin & mail |
| `server/map_objects.py` | 413 | `server/bangbang/gameplay/maps/map_objects.py` | Map props, ammo pickups, barriers |
| `server/map_portals.py` | 118 | `server/bangbang/gameplay/maps/map_portals.py` | Map portal teleports |
| `server/maya_map.py` | 140 | `server/bangbang/gameplay/maps/maya_map.py` | Maya map mechanics |
| `server/melee_common.py` | 117 | `server/bangbang/gameplay/tanks/_melee_common.py` | Shared melee tank helpers |
| `server/military_rank.py` | 142 | `server/bangbang/services/military_rank.py` | Military stars & leaderboards |
| `server/multiplayer_battle.py` | 914 | `server/bangbang/services/match_coordinator.py` | Unify shared & solo match loop; async checkpoint writer |
| `server/multiplayer_gate.py` | 710 | `server/bangbang/network/multiplayer_gate.py` | GATE adapter for shared rooms |
| `server/multiplayer_rooms.py` | 1035 | `server/bangbang/services/room_service.py` | RoomHub seat/invite/queue coordinator |
| `server/normal_shop.py` | 388 | `server/bangbang/services/normal_shop_service.py` | C60008 normal shop |
| `server/occupy_rules.py` | 164 | `server/bangbang/gameplay/modes/pvp/occupy_rules.py` | Capture point mode |
| `server/offline_mail.py` | 580 | `server/bangbang/services/mail_service.py` | C60000 offline mail delivery & claims |
| `server/pk_rules.py` | 210 | `server/bangbang/gameplay/modes/pvp/pk_rules.py` | PK kill/respawn/settlement rules |
| `server/player_settings.py` | 55 | `server/bangbang/misc/player_settings.py` | Review during Phase 1 |
| `server/policy.py` | 53 | `server/bangbang/network/policy.py` | Socket policy server |
| `server/portable_launcher.py` | 155 | `server/bangbang/application/portable_launcher.py` | Keep thin server/portable_launcher.py shim for Choi_Ngay.bat |
| `server/prebattle_selection.py` | 60 | `server/bangbang/services/prebattle_selection.py` | 60s tank pick phase |
| `server/quanvu_hint.py` | 69 | `server/bangbang/gameplay/tanks/borrowing/quanvu_hint.py` | QuanVu execute hint helper |
| `server/quicksand_map.py` | 138 | `server/bangbang/gameplay/maps/quicksand_map.py` | Quicksand map mechanics |
| `server/ranked_matches.py` | 556 | `server/bangbang/services/ranked_service.py` | Ranked seasons, ELO, match history |
| `server/server_logging.py` | 67 | `server/bangbang/application/logging_config.py` | Central logging & packet log toggle |
| `server/shop_boxes.py` | 100 | `server/bangbang/services/shop_boxes.py` | Loot box opening |
| `server/sixcube_server.py` | 1931 | `server/bangbang/network/sixcube_transport.py + services/match_coordinator.py` | Split transport framing from match loop |
| `server/skin_catalog_m34.py` | 69 | `server/bangbang/gameplay/modifiers/skin_catalog_extra_a.py` | Retire m34 milestone suffix |
| `server/skin_catalog_m35.py` | 239 | `server/bangbang/gameplay/modifiers/skin_catalog_extra_b.py` | Retire m35 milestone suffix |
| `server/skin_catalog_overrides.py` | 154 | `server/bangbang/gameplay/modifiers/skin_catalog_overrides.py` | Skin override definitions |
| `server/skin_effects.py` | 139 | `server/bangbang/gameplay/modifiers/skin_effects.py` | Skin effect packet decoration |
| `server/starter_appearance.py` | 116 | `server/bangbang/services/starter_appearance.py` | New character default avatar grant |
| `server/storage.py` | 162 | `server/bangbang/persistence/database.py + repositories.py` | Pool connections; remove implicit ContextVar from engine |
| `server/storage_import.py` | 151 | `server/bangbang/persistence/legacy_import.py` | One-time XML/capture DB bootstrap |
| `server/tank_halos.py` | 80 | `server/bangbang/services/tank_halos.py` | Halo equip |
| `server/tank_skins.py` | 128 | `server/bangbang/services/tank_skins.py` | Skin equip & level looks |
| `server/tank_upgrade.py` | 140 | `server/bangbang/services/tank_upgrade.py` | Tank level & strengthen upgrades |
| `server/totem_objectives.py` | 73 | `server/bangbang/gameplay/modes/pvp/totem_objectives.py` | Totem objective rules |
| `server/world_boss_data.py` | 70 | `server/bangbang/gameplay/modes/world_boss/data.py` | Inject config loader |
| `server/world_boss_mode.py` | 441 | `server/bangbang/gameplay/modes/world_boss/mode.py` | World Boss battle rules |
| `server/world_boss_store.py` | 213 | `server/bangbang/services/world_boss_service.py` | World Boss rounds & SQLite rewards |

### 1.2 PvE Modules (`server/pve_*.py` — 32 Modules)

| Current Path | LOC | Target Path | Migration Notes |
|---|---:|---|---|
| `server/pve_balance.py` | 192 | `server/bangbang/gameplay/modes/pve/pve_balance.py` | Group PvE chapters, tactics, NPCs, hazards |
| `server/pve_bio.py` | 67 | `server/bangbang/gameplay/modes/pve/pve_bio.py` | Group PvE chapters, tactics, NPCs, hazards |
| `server/pve_bomb_puzzles.py` | 117 | `server/bangbang/gameplay/modes/pve/pve_bomb_puzzles.py` | Group PvE chapters, tactics, NPCs, hazards |
| `server/pve_boss_tactics.py` | 288 | `server/bangbang/gameplay/modes/pve/pve_boss_tactics.py` | Group PvE chapters, tactics, NPCs, hazards |
| `server/pve_boss_tactics_v2.py` | 267 | `server/bangbang/gameplay/modes/pve/pve_boss_tactics_v2.py` | Group PvE chapters, tactics, NPCs, hazards |
| `server/pve_bosses.py` | 120 | `server/bangbang/gameplay/modes/pve/pve_bosses.py` | Group PvE chapters, tactics, NPCs, hazards |
| `server/pve_catalog.py` | 70 | `server/bangbang/gameplay/modes/pve/pve_catalog.py` | Group PvE chapters, tactics, NPCs, hazards |
| `server/pve_chapter1.py` | 247 | `server/bangbang/gameplay/modes/pve/pve_chapter1.py` | Group PvE chapters, tactics, NPCs, hazards |
| `server/pve_chapter2.py` | 239 | `server/bangbang/gameplay/modes/pve/pve_chapter2.py` | Group PvE chapters, tactics, NPCs, hazards |
| `server/pve_chapter3.py` | 204 | `server/bangbang/gameplay/modes/pve/pve_chapter3.py` | Group PvE chapters, tactics, NPCs, hazards |
| `server/pve_chapter4.py` | 225 | `server/bangbang/gameplay/modes/pve/pve_chapter4.py` | Group PvE chapters, tactics, NPCs, hazards |
| `server/pve_chapter5.py` | 304 | `server/bangbang/gameplay/modes/pve/pve_chapter5.py` | Group PvE chapters, tactics, NPCs, hazards |
| `server/pve_chapter6.py` | 327 | `server/bangbang/gameplay/modes/pve/pve_chapter6.py` | Group PvE chapters, tactics, NPCs, hazards |
| `server/pve_chapter7.py` | 181 | `server/bangbang/gameplay/modes/pve/pve_chapter7.py` | Group PvE chapters, tactics, NPCs, hazards |
| `server/pve_chapter8_9.py` | 239 | `server/bangbang/gameplay/modes/pve/pve_chapter8_9.py` | Group PvE chapters, tactics, NPCs, hazards |
| `server/pve_dooku.py` | 267 | `server/bangbang/gameplay/modes/pve/pve_dooku.py` | Group PvE chapters, tactics, NPCs, hazards |
| `server/pve_factory505.py` | 43 | `server/bangbang/gameplay/modes/pve/pve_factory505.py` | Group PvE chapters, tactics, NPCs, hazards |
| `server/pve_final_attacks.py` | 45 | `server/bangbang/gameplay/modes/pve/pve_final_attacks.py` | Group PvE chapters, tactics, NPCs, hazards |
| `server/pve_hazards.py` | 62 | `server/bangbang/gameplay/modes/pve/pve_hazards.py` | Group PvE chapters, tactics, NPCs, hazards |
| `server/pve_local_late.py` | 361 | `server/bangbang/gameplay/modes/pve/pve_local_late.py` | Group PvE chapters, tactics, NPCs, hazards |
| `server/pve_local_mechanics.py` | 33 | `server/bangbang/gameplay/modes/pve/pve_local_mechanics.py` | Group PvE chapters, tactics, NPCs, hazards |
| `server/pve_movement.py` | 147 | `server/bangbang/gameplay/modes/pve/pve_movement.py` | Group PvE chapters, tactics, NPCs, hazards |
| `server/pve_npc.py` | 277 | `server/bangbang/gameplay/modes/pve/pve_npc.py` | Group PvE chapters, tactics, NPCs, hazards |
| `server/pve_progress.py` | 159 | `server/bangbang/services/pve_progress.py` | Separate progression DB writes from rules |
| `server/pve_rules.py` | 232 | `server/bangbang/gameplay/modes/pve/pve_rules.py` | Group PvE chapters, tactics, NPCs, hazards |
| `server/pve_scoring.py` | 213 | `server/bangbang/gameplay/modes/pve/pve_scoring.py` | Group PvE chapters, tactics, NPCs, hazards |
| `server/pve_shots.py` | 231 | `server/bangbang/gameplay/modes/pve/pve_shots.py` | Group PvE chapters, tactics, NPCs, hazards |
| `server/pve_spawn_exits.py` | 56 | `server/bangbang/gameplay/modes/pve/pve_spawn_exits.py` | Group PvE chapters, tactics, NPCs, hazards |
| `server/pve_stamina.py` | 116 | `server/bangbang/services/pve_stamina.py` | Separate progression DB writes from rules |
| `server/pve_support.py` | 87 | `server/bangbang/gameplay/modes/pve/pve_support.py` | Group PvE chapters, tactics, NPCs, hazards |
| `server/pve_tactics.py` | 346 | `server/bangbang/gameplay/modes/pve/pve_tactics.py` | Group PvE chapters, tactics, NPCs, hazards |
| `server/pve_transport_traps.py` | 309 | `server/bangbang/gameplay/modes/pve/pve_transport_traps.py` | Group PvE chapters, tactics, NPCs, hazards |

### 1.3 Legacy Tank Bot Splits (`server/bot_ai01..20.py` — 20 Modules)

| Current Path | LOC | Target Path | Migration Notes |
|---|---:|---|---|
| `server/bot_ai01.py` | 110 | `server/bangbang/ai/legacy/tanks/bot_ai01.py` | Move into legacy tank policy package |
| `server/bot_ai02.py` | 169 | `server/bangbang/ai/legacy/tanks/bot_ai02.py` | Move into legacy tank policy package |
| `server/bot_ai03.py` | 105 | `server/bangbang/ai/legacy/tanks/bot_ai03.py` | Move into legacy tank policy package |
| `server/bot_ai04.py` | 119 | `server/bangbang/ai/legacy/tanks/bot_ai04.py` | Move into legacy tank policy package |
| `server/bot_ai05.py` | 145 | `server/bangbang/ai/legacy/tanks/bot_ai05.py` | Move into legacy tank policy package |
| `server/bot_ai06.py` | 138 | `server/bangbang/ai/legacy/tanks/bot_ai06.py` | Move into legacy tank policy package |
| `server/bot_ai07.py` | 120 | `server/bangbang/ai/legacy/tanks/bot_ai07.py` | Move into legacy tank policy package |
| `server/bot_ai08.py` | 159 | `server/bangbang/ai/legacy/tanks/bot_ai08.py` | Move into legacy tank policy package |
| `server/bot_ai09.py` | 119 | `server/bangbang/ai/legacy/tanks/bot_ai09.py` | Move into legacy tank policy package |
| `server/bot_ai10.py` | 102 | `server/bangbang/ai/legacy/tanks/bot_ai10.py` | Move into legacy tank policy package |
| `server/bot_ai11.py` | 164 | `server/bangbang/ai/legacy/tanks/bot_ai11.py` | Move into legacy tank policy package |
| `server/bot_ai12.py` | 129 | `server/bangbang/ai/legacy/tanks/bot_ai12.py` | Move into legacy tank policy package |
| `server/bot_ai13.py` | 116 | `server/bangbang/ai/legacy/tanks/bot_ai13.py` | Move into legacy tank policy package |
| `server/bot_ai14.py` | 143 | `server/bangbang/ai/legacy/tanks/bot_ai14.py` | Move into legacy tank policy package |
| `server/bot_ai15.py` | 120 | `server/bangbang/ai/legacy/tanks/bot_ai15.py` | Move into legacy tank policy package |
| `server/bot_ai16.py` | 197 | `server/bangbang/ai/legacy/tanks/bot_ai16.py` | Move into legacy tank policy package |
| `server/bot_ai17.py` | 141 | `server/bangbang/ai/legacy/tanks/bot_ai17.py` | Move into legacy tank policy package |
| `server/bot_ai18.py` | 100 | `server/bangbang/ai/legacy/tanks/bot_ai18.py` | Move into legacy tank policy package |
| `server/bot_ai19.py` | 212 | `server/bangbang/ai/legacy/tanks/bot_ai19.py` | Move into legacy tank policy package |
| `server/bot_ai20.py` | 88 | `server/bangbang/ai/legacy/tanks/bot_ai20.py` | Move into legacy tank policy package |

### 1.4 Tank Action Classes (`server/*_actions.py` — 93 Modules)

| Current Path | LOC | Target Path | Migration Notes |
|---|---:|---|---|
| `server/angel_actions.py` | 184 | `server/bangbang/gameplay/tanks/angel.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/apocalypse_actions.py` | 170 | `server/bangbang/gameplay/tanks/apocalypse.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/aquaman_actions.py` | 227 | `server/bangbang/gameplay/tanks/aquaman.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/assassin_actions.py` | 377 | `server/bangbang/gameplay/tanks/assassin.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/athena_actions.py` | 170 | `server/bangbang/gameplay/tanks/athena.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/baymax_actions.py` | 303 | `server/bangbang/gameplay/tanks/baymax.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/caocao_actions.py` | 199 | `server/bangbang/gameplay/tanks/caocao.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/captain_actions.py` | 192 | `server/bangbang/gameplay/tanks/captain.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/chopper_actions.py` | 164 | `server/bangbang/gameplay/tanks/chopper.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/chudu_actions.py` | 404 | `server/bangbang/gameplay/tanks/chudu.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/daredevil_actions.py` | 249 | `server/bangbang/gameplay/tanks/daredevil.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/darkknight_actions.py` | 185 | `server/bangbang/gameplay/tanks/darkknight.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/deadpool_actions.py` | 215 | `server/bangbang/gameplay/tanks/deadpool.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/diaochan_actions.py` | 258 | `server/bangbang/gameplay/tanks/diaochan.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/doraemon_actions.py` | 221 | `server/bangbang/gameplay/tanks/doraemon.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/dracula_actions.py` | 283 | `server/bangbang/gameplay/tanks/dracula.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/economy_actions.py` | 401 | `server/bangbang/services/economy_service.py` | C60004 item sell/economy transactions |
| `server/edwina_actions.py` | 187 | `server/bangbang/gameplay/tanks/edwina.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/elsa_actions.py` | 181 | `server/bangbang/gameplay/tanks/elsa.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/erlang_actions.py` | 161 | `server/bangbang/gameplay/tanks/erlang.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/falcon_actions.py` | 204 | `server/bangbang/gameplay/tanks/falcon.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/firegod_actions.py` | 308 | `server/bangbang/gameplay/tanks/firegod.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/fox_actions.py` | 214 | `server/bangbang/gameplay/tanks/fox.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/ghost_actions.py` | 238 | `server/bangbang/gameplay/tanks/ghost.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/gilgamesh_actions.py` | 146 | `server/bangbang/gameplay/tanks/gilgamesh.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/giong_actions.py` | 180 | `server/bangbang/gameplay/tanks/giong.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/groot_actions.py` | 235 | `server/bangbang/gameplay/tanks/groot.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/gundam_actions.py` | 174 | `server/bangbang/gameplay/tanks/gundam.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/hades_actions.py` | 202 | `server/bangbang/gameplay/tanks/hades.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/hikari_actions.py` | 251 | `server/bangbang/gameplay/tanks/hikari.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/hulk_actions.py` | 137 | `server/bangbang/gameplay/tanks/hulk.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/hulu_actions.py` | 232 | `server/bangbang/gameplay/tanks/hulu.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/ichigo_actions.py` | 234 | `server/bangbang/gameplay/tanks/ichigo.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/ironman_actions.py` | 228 | `server/bangbang/gameplay/tanks/ironman.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/joker_actions.py` | 212 | `server/bangbang/gameplay/tanks/joker.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/kakashi_actions.py` | 375 | `server/bangbang/gameplay/tanks/kakashi.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/kaneki_actions.py` | 112 | `server/bangbang/gameplay/tanks/kaneki.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/kirito_actions.py` | 266 | `server/bangbang/gameplay/tanks/kirito.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/kurumi_actions.py` | 288 | `server/bangbang/gameplay/tanks/kurumi.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/laclongquan_actions.py` | 252 | `server/bangbang/gameplay/tanks/laclongquan.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/legolas_actions.py` | 224 | `server/bangbang/gameplay/tanks/legolas.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/lubu_actions.py` | 191 | `server/bangbang/gameplay/tanks/lubu.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/luffy_actions.py` | 166 | `server/bangbang/gameplay/tanks/luffy.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/magneto_actions.py` | 164 | `server/bangbang/gameplay/tanks/magneto.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/medusa_actions.py` | 257 | `server/bangbang/gameplay/tanks/medusa.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/mermaid_actions.py` | 149 | `server/bangbang/gameplay/tanks/mermaid.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/mikasa_actions.py` | 237 | `server/bangbang/gameplay/tanks/mikasa.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/minion_actions.py` | 245 | `server/bangbang/gameplay/tanks/minion.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/mulan_actions.py` | 251 | `server/bangbang/gameplay/tanks/mulan.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/naruto_actions.py` | 248 | `server/bangbang/gameplay/tanks/naruto.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/natsu_actions.py` | 195 | `server/bangbang/gameplay/tanks/natsu.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/nezha_actions.py` | 263 | `server/bangbang/gameplay/tanks/nezha.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/nightwing_actions.py` | 274 | `server/bangbang/gameplay/tanks/nightwing.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/noel_actions.py` | 248 | `server/bangbang/gameplay/tanks/noel.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/optimus_actions.py` | 176 | `server/bangbang/gameplay/tanks/optimus.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/ox_actions.py` | 268 | `server/bangbang/gameplay/tanks/ox.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/panda_actions.py` | 227 | `server/bangbang/gameplay/tanks/panda.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/panther_actions.py` | 409 | `server/bangbang/gameplay/tanks/panther.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/pea_actions.py` | 298 | `server/bangbang/gameplay/tanks/pea.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/pegasus_actions.py` | 248 | `server/bangbang/gameplay/tanks/pegasus.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/phoenix_actions.py` | 237 | `server/bangbang/gameplay/tanks/phoenix.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/pikachu_actions.py` | 195 | `server/bangbang/gameplay/tanks/pikachu.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/pumpkin_actions.py` | 276 | `server/bangbang/gameplay/tanks/pumpkin.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/quanvu_actions.py` | 214 | `server/bangbang/gameplay/tanks/quanvu.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/robo_actions.py` | 80 | `server/bangbang/gameplay/tanks/robo.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/saitama_actions.py` | 272 | `server/bangbang/gameplay/tanks/saitama.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/sasuke_actions.py` | 325 | `server/bangbang/gameplay/tanks/sasuke.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/scorpion_actions.py` | 222 | `server/bangbang/gameplay/tanks/scorpion.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/shadowblade_actions.py` | 335 | `server/bangbang/gameplay/tanks/shadowblade.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/simayi_actions.py` | 245 | `server/bangbang/gameplay/tanks/simayi.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/sniper_actions.py` | 292 | `server/bangbang/gameplay/tanks/sniper.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/songoku_actions.py` | 121 | `server/bangbang/gameplay/tanks/songoku.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/sontinh_actions.py` | 277 | `server/bangbang/gameplay/tanks/sontinh.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/spider_actions.py` | 354 | `server/bangbang/gameplay/tanks/spider.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/sponge_actions.py` | 131 | `server/bangbang/gameplay/tanks/sponge.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/starlord_actions.py` | 271 | `server/bangbang/gameplay/tanks/starlord.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/stonegod_actions.py` | 291 | `server/bangbang/gameplay/tanks/stonegod.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/strange_actions.py` | 314 | `server/bangbang/gameplay/tanks/strange.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/superman_actions.py` | 156 | `server/bangbang/gameplay/tanks/superman.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/swordgod_actions.py` | 167 | `server/bangbang/gameplay/tanks/swordgod.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/teddy_actions.py` | 90 | `server/bangbang/gameplay/tanks/teddy.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/thachsanh_actions.py` | 183 | `server/bangbang/gameplay/tanks/thachsanh.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/thor_actions.py` | 199 | `server/bangbang/gameplay/tanks/thor.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/thuytinh_actions.py` | 272 | `server/bangbang/gameplay/tanks/thuytinh.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/timegoddess_actions.py` | 192 | `server/bangbang/gameplay/tanks/timegoddess.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/timehunter_actions.py` | 244 | `server/bangbang/gameplay/tanks/timehunter.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/transformer_actions.py` | 165 | `server/bangbang/gameplay/tanks/transformer.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/tsubasa_actions.py` | 252 | `server/bangbang/gameplay/tanks/tsubasa.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/wolf_actions.py` | 222 | `server/bangbang/gameplay/tanks/wolf.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/wukong_actions.py` | 164 | `server/bangbang/gameplay/tanks/wukong.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/zhaoyun_actions.py` | 265 | `server/bangbang/gameplay/tanks/zhaoyun.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/zhuge_actions.py` | 233 | `server/bangbang/gameplay/tanks/zhuge.py` | Register via TankRegistry; drop circular battle_runtime import |
| `server/zoro_actions.py` | 191 | `server/bangbang/gameplay/tanks/zoro.py` | Register via TankRegistry; drop circular battle_runtime import |

## 2. Server Configs & Native C++ (`server/*.json`, `server/native/*`)

| Current Path | Target Path | Notes |
|---|---|---|
| `server/normal_shop_catalog.json` | `server/bangbang/gameplay/data/normal_shop_catalog.json` | Loaded via `TemplateProvider` / `ConfigLoader` |
| `server/world_boss_map_40002.json` | `server/bangbang/gameplay/data/world_boss_map_40002.json` | Loaded via `TemplateProvider` / `ConfigLoader` |
| `server/world_boss_template_changes.json` | `server/bangbang/gameplay/data/world_boss_template_changes.json` | Loaded via `TemplateProvider` / `ConfigLoader` |
| `server/pve_balance_config.json` | `server/bangbang/gameplay/data/pve_balance_config.json` | Loaded via `TemplateProvider` / `ConfigLoader` |
| `server/bot_cosmetic_catalog.json` | `server/bangbang/ai/data/bot_cosmetic_catalog.json` | Loaded via `ConfigLoader` |
| `server/native/_bb_checkpoint.abi3.so` | `server/bangbang/native/_bb_checkpoint.abi3.so` | Keep ABI 1 & SHA-256 verification intact |
| `server/native/_bb_checkpoint.pyd` | `server/bangbang/native/_bb_checkpoint.pyd` | Keep ABI 1 & SHA-256 verification intact |
| `server/native/bb_geometry.dll` | `server/bangbang/native/bb_geometry.dll` | Keep ABI 1 & SHA-256 verification intact |
| `server/native/build_manifest.json` | `server/bangbang/native/build_manifest.json` | Keep ABI 1 & SHA-256 verification intact |
| `server/native/checkpoint.cpp` | `server/bangbang/native/checkpoint.cpp` | Keep ABI 1 & SHA-256 verification intact |
| `server/native/geometry.cpp` | `server/bangbang/native/geometry.cpp` | Keep ABI 1 & SHA-256 verification intact |
| `server/native/libbb_geometry.so` | `server/bangbang/native/libbb_geometry.so` | Keep ABI 1 & SHA-256 verification intact |

## 3. Frontend HTML5 JS Migration Map (175 Modules)

| Current Path | LOC | Target Path | Migration Notes |
|---|---:|---|---|
| `www/html5/app.js` | 311 | `www/html5/src/application/app.js` | Bootstrap & router; remove legacy DOM duplication once M8UI owns all screens |
| `www/html5/battle_assets.js` | 188 | `www/html5/src/resources/asset_store.js` | Merge 4-level BattleAssets->M8BattleAssets into composable AssetStore |
| `www/html5/battle_effects.js` | 425 | `www/html5/src/rendering/battle_effects.js` | Effect & projectile timeline pool |
| `www/html5/battle_geometry.js` | 213 | `www/html5/src/gameplay/battle_geometry.js` | Client geometry & LoS visibility |
| `www/html5/battle_input.js` | 649 | `www/html5/src/gameplay/battle_input.js` | Keyboard/mouse input & aim |
| `www/html5/battle_team.js` | 113 | `www/html5/src/rendering/team_hud.js` | Non-Robo team roster HUD |
| `www/html5/battle_timeline.js` | 51 | `www/html5/src/rendering/battle_timeline.js` | Body/cannon timeline math |
| `www/html5/battle_view.js` | 1263 | `www/html5/src/rendering/battle_renderer.js + application/battle_loop.js` | Separate pure rendering from HUD/input/diagnostics |
| `www/html5/combat_protocol.js` | 213 | `www/html5/src/network/codecs/combat_encoders.js` | Combat input packet encoders |
| `www/html5/combat_state.js` | 1148 | `www/html5/src/gameplay/combat_state.js` | Split packet reducer, interpolation, cooldowns |
| `www/html5/m3.js` | 361 | `www/html5/src/network/handlers/room_handler.js` | Replace M3Connection inheritance with RoomHandler plugin |
| `www/html5/m4.js` | 155 | `www/html5/src/network/handlers/combat_handler.js` | Replace M4Connection inheritance with CombatHandler plugin |
| `www/html5/m6_announcer.js` | 95 | `www/html5/src/rendering/announcer.js` | Killstreak announcer queue |
| `www/html5/m6_assets.js` | 520 | `www/html5/src/resources/battle_catalog_loader.js` | Share parsed catalogs with AssetRegistry |
| `www/html5/m6_audio.js` | 153 | `www/html5/src/audio/battle_audio.js` | Web Audio spatial battle sound engine |
| `www/html5/m6_control_contract.js` | 165 | `www/html5/src/gameplay/tank_registry.js` | Supported native tank IDs & control contract |
| `www/html5/m6_visuals.js` | 119 | `www/html5/src/rendering/visual_math.js` | Screen shake & distance frames |
| `www/html5/m71_body_display.js` | 119 | `www/html5/src/rendering/body_display.js` | Retire milestone prefix |
| `www/html5/m71_kill_banner.js` | 95 | `www/html5/src/rendering/kill_banner.js` | Retire milestone prefix |
| `www/html5/m72_cannon_presentation.js` | 209 | `www/html5/src/resources/loaders/cannon_presentation.js` | Unify into AssetRegistry loader |
| `www/html5/m72_speed_trail.js` | 192 | `www/html5/src/rendering/speed_trail.js` | Retire milestone prefix |
| `www/html5/m72_sprite_filters.js` | 268 | `www/html5/src/rendering/sprite_filters.js` | Retire milestone prefix |
| `www/html5/m72_status_presentation.js` | 172 | `www/html5/src/resources/loaders/status_presentation.js` | Unify into AssetRegistry loader |
| `www/html5/m7_assets.js` | 354 | `www/html5/src/resources/robo_ui_loader.js` | Robo HUD asset bindings |
| `www/html5/m7_body_motion.js` | 220 | `www/html5/src/rendering/body_motion.js` | Retire milestone prefix |
| `www/html5/m7_robo_camera.js` | 118 | `www/html5/src/rendering/robo_camera.js` | Retire milestone prefix |
| `www/html5/m7_robo_floats.js` | 81 | `www/html5/src/rendering/robo_floats.js` | Retire milestone prefix |
| `www/html5/m7_robo_hud.js` | 964 | `www/html5/src/rendering/robo_hud.js` | Retire milestone prefix |
| `www/html5/m7_robo_world.js` | 293 | `www/html5/src/rendering/robo_world.js` | Retire milestone prefix |
| `www/html5/m7_skill_names.js` | 77 | `www/html5/src/features/misc/skill_names.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m7_skill_presentation.js` | 62 | `www/html5/src/resources/loaders/skill_presentation.js` | Unify into AssetRegistry loader |
| `www/html5/m810_modes.js` | 86 | `www/html5/src/features/misc/modes.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m810_objectives.js` | 73 | `www/html5/src/rendering/objectives.js` | Retire milestone prefix |
| `www/html5/m810_targeting.js` | 64 | `www/html5/src/rendering/targeting_overlay.js` | Targeting indicators |
| `www/html5/m811_death.js` | 77 | `www/html5/src/rendering/death.js` | Retire milestone prefix |
| `www/html5/m812_halos.js` | 65 | `www/html5/src/rendering/halos.js` | Retire milestone prefix |
| `www/html5/m81314_assets.js` | 112 | `www/html5/src/resources/loaders/assets.js` | Unify into AssetRegistry loader |
| `www/html5/m81314_companion_math.js` | 220 | `www/html5/src/features/pve/companion_math.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81314_companion_render.js` | 39 | `www/html5/src/rendering/companion_render.js` | Retire milestone prefix |
| `www/html5/m81314_companions.js` | 897 | `www/html5/src/features/pve/companions.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81314_connection.js` | 137 | `www/html5/src/network/handlers/pve_handler.js` | Replace M81314Connection inheritance with PveHandler plugin |
| `www/html5/m81314_file_timeline.js` | 117 | `www/html5/src/rendering/file_timeline.js` | Retire milestone prefix |
| `www/html5/m81314_presentation.js` | 70 | `www/html5/src/resources/loaders/presentation.js` | Unify into AssetRegistry loader |
| `www/html5/m81314_protocol.js` | 80 | `www/html5/src/network/codecs/protocol.js` | Retire milestone prefix |
| `www/html5/m81314_pve.js` | 842 | `www/html5/src/features/pve/pve.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81314_result.js` | 232 | `www/html5/src/features/postmatch/result.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81314_state.js` | 33 | `www/html5/src/features/misc/state.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81315_companion_feedback.js` | 208 | `www/html5/src/features/pve/companion_feedback.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81315_pve_hud.js` | 108 | `www/html5/src/rendering/pve_hud.js` | Retire milestone prefix |
| `www/html5/m81316_panel_art.js` | 358 | `www/html5/src/features/misc/panel_art.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81316_result_art.js` | 62 | `www/html5/src/features/postmatch/result_art.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81317_companion_tooltip.js` | 319 | `www/html5/src/features/pve/companion_tooltip.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81317_pve_tip_data.js` | 99 | `www/html5/src/features/pve/pve_tip_data.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81318_crystal_art.js` | 58 | `www/html5/src/resources/loaders/crystal_art.js` | Unify into AssetRegistry loader |
| `www/html5/m81318_pve_art.js` | 44 | `www/html5/src/resources/loaders/pve_art.js` | Unify into AssetRegistry loader |
| `www/html5/m81319_tanks.js` | 180 | `www/html5/src/resources/loaders/tanks.js` | Unify into AssetRegistry loader |
| `www/html5/m81323_pve_effects.js` | 350 | `www/html5/src/rendering/pve_effects.js` | Retire milestone prefix |
| `www/html5/m81327_pve_room.js` | 482 | `www/html5/src/features/pve/pve_room.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81327_pve_room_art.js` | 198 | `www/html5/src/features/pve/pve_room_art.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81328_icons.js` | 75 | `www/html5/src/resources/loaders/icons.js` | Unify into AssetRegistry loader |
| `www/html5/m81329_connection.js` | 44 | `www/html5/src/network/handlers/mail_handler.js` | Replace M81329Connection inheritance with MailHandler plugin |
| `www/html5/m81329_mail_protocol.js` | 97 | `www/html5/src/network/codecs/mail_protocol.js` | Retire milestone prefix |
| `www/html5/m81329_mail_ui.js` | 154 | `www/html5/src/features/mail/mail_ui.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m8132_selection_preview.js` | 29 | `www/html5/src/features/rooms/selection_preview.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81330_assets.js` | 154 | `www/html5/src/resources/loaders/assets.js` | Unify into AssetRegistry loader |
| `www/html5/m81330_connection.js` | 54 | `www/html5/src/network/handlers/world_boss_handler.js` | Replace M81330Connection inheritance with WorldBossHandler plugin |
| `www/html5/m81330_crystal_chrome.js` | 62 | `www/html5/src/features/crystals/crystal_chrome.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81330_protocol.js` | 60 | `www/html5/src/network/codecs/protocol.js` | Retire milestone prefix |
| `www/html5/m81330_room_layout.js` | 97 | `www/html5/src/features/rooms/room_layout.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81330_state.js` | 59 | `www/html5/src/features/misc/state.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81330_worldboss_hud.js` | 32 | `www/html5/src/rendering/worldboss_hud.js` | Retire milestone prefix |
| `www/html5/m81330_worldboss_ui.js` | 122 | `www/html5/src/features/world_boss/worldboss_ui.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81331_locale.js` | 93 | `www/html5/src/resources/loaders/locale.js` | Unify into AssetRegistry loader |
| `www/html5/m81332_economy_connection.js` | 131 | `www/html5/src/network/handlers/economy_handler.js` | Replace M81332Connection inheritance with EconomyHandler plugin |
| `www/html5/m81332_economy_protocol.js` | 99 | `www/html5/src/network/codecs/economy_protocol.js` | Retire milestone prefix |
| `www/html5/m81332_economy_ui.js` | 127 | `www/html5/src/features/shop/economy_ui.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81332_visual_fixes.js` | 34 | `www/html5/src/rendering/visual_fixes.js` | Retire milestone prefix |
| `www/html5/m81333_lac_skin.js` | 133 | `www/html5/src/resources/loaders/lac_skin.js` | Unify into AssetRegistry loader |
| `www/html5/m81333_skins.js` | 159 | `www/html5/src/resources/loaders/skins.js` | Unify into AssetRegistry loader |
| `www/html5/m81334_skins.js` | 162 | `www/html5/src/resources/loaders/skins.js` | Unify into AssetRegistry loader |
| `www/html5/m81335_icons.js` | 83 | `www/html5/src/resources/loaders/icons.js` | Unify into AssetRegistry loader |
| `www/html5/m81335_skins.js` | 130 | `www/html5/src/resources/loaders/skins.js` | Unify into AssetRegistry loader |
| `www/html5/m81336_magneto_fx.js` | 98 | `www/html5/src/resources/loaders/magneto_fx.js` | Unify into AssetRegistry loader |
| `www/html5/m81336_timegoddess_fx.js` | 122 | `www/html5/src/resources/loaders/timegoddess_fx.js` | Unify into AssetRegistry loader |
| `www/html5/m81337_connection.js` | 106 | `www/html5/src/network/handlers/shared_rooms_handler.js` | Replace M81337Connection inheritance with SharedRoomsHandler plugin |
| `www/html5/m81337_rooms_protocol.js` | 104 | `www/html5/src/network/codecs/rooms_protocol.js` | Retire milestone prefix |
| `www/html5/m81337_rooms_ui.js` | 162 | `www/html5/src/features/rooms/rooms_ui.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81338_level_looks.js` | 126 | `www/html5/src/resources/loaders/level_looks.js` | Unify into AssetRegistry loader |
| `www/html5/m81343_guild_skills.js` | 271 | `www/html5/src/features/guild/guild_skills.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81345_shop_protocol.js` | 96 | `www/html5/src/network/codecs/shop_protocol.js` | Retire milestone prefix |
| `www/html5/m81345_shop_transactions.js` | 140 | `www/html5/src/features/shop/shop_transactions.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81345_shop_ui.js` | 236 | `www/html5/src/features/shop/shop_ui.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m813_ranked.js` | 74 | `www/html5/src/features/profile/ranked.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81_account_paging.js` | 79 | `www/html5/src/features/lobby/account_paging.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81_crystal_view.js` | 28 | `www/html5/src/features/crystals/crystal_view.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81_flow_layout.js` | 7 | `www/html5/src/features/rooms/flow_layout.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81_garage_wizard.js` | 136 | `www/html5/src/features/garage/garage_wizard.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81_guild_ack.js` | 32 | `www/html5/src/features/guild/guild_ack.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81_guild_applications.js` | 39 | `www/html5/src/features/guild/guild_applications.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81_guild_create.js` | 49 | `www/html5/src/features/guild/guild_create.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81_guild_donation.js` | 67 | `www/html5/src/features/guild/guild_donation.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81_guild_invite.js` | 28 | `www/html5/src/features/guild/guild_invite.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81_guild_management.js` | 107 | `www/html5/src/features/guild/guild_management.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81_guild_member_options.js` | 18 | `www/html5/src/features/guild/guild_member_options.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81_guild_members.js` | 55 | `www/html5/src/features/guild/guild_members.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81_guild_move.js` | 60 | `www/html5/src/features/guild/guild_move.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81_guild_recruitment.js` | 31 | `www/html5/src/features/guild/guild_recruitment.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81_guild_team_info.js` | 57 | `www/html5/src/features/guild/guild_team_info.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81_guild_view.js` | 96 | `www/html5/src/features/guild/guild_view.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81_input_options.js` | 36 | `www/html5/src/gameplay/input_options.js` | Custom keybinds & smartcast |
| `www/html5/m81_military.js` | 108 | `www/html5/src/features/profile/military.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81_native_keycaps.js` | 2 | `www/html5/src/rendering/keycaps_art.js` | Keycap sprite lookup |
| `www/html5/m81_native_panel.js` | 104 | `www/html5/src/features/lobby/native_panel.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81_num_paging.js` | 41 | `www/html5/src/features/lobby/num_paging.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81_profile.js` | 96 | `www/html5/src/features/profile/profile_view.js` | Break 3-way cycle with leaderboard via app event |
| `www/html5/m81_selection_info.js` | 84 | `www/html5/src/features/rooms/selection_info.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81_settings.js` | 419 | `www/html5/src/features/settings/settings.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m81_shop_confirmation.js` | 46 | `www/html5/src/features/shop/shop_confirmation.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m82_account_shell.js` | 74 | `www/html5/src/features/lobby/account_shell.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m82_common_ask.js` | 81 | `www/html5/src/features/lobby/common_ask.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m82_leaderboard.js` | 165 | `www/html5/src/features/leaderboard/leaderboard_view.js` | Break 3-way cycle with profile |
| `www/html5/m82_menu_animation.js` | 118 | `www/html5/src/features/misc/menu_animation.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m82_menu_audio.js` | 63 | `www/html5/src/audio/menu_audio.js` | Outside-battle UI audio |
| `www/html5/m82_selection_extras.js` | 90 | `www/html5/src/features/rooms/selection_extras.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m82_swf_player.js` | 147 | `www/html5/src/resources/swf_movie_host.js` | Pinned Ruffle 0.7.1 WASM host |
| `www/html5/m83_battle_halo.js` | 107 | `www/html5/src/rendering/battle_halo.js` | Retire milestone prefix |
| `www/html5/m83_chrome.js` | 127 | `www/html5/src/features/lobby/chrome.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m83_effect_timeline.js` | 50 | `www/html5/src/rendering/effect_timeline.js` | Retire milestone prefix |
| `www/html5/m83_flash_layout.js` | 22 | `www/html5/src/features/misc/flash_layout.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m83_tank_presentation.js` | 52 | `www/html5/src/resources/loaders/tank_presentation.js` | Unify into AssetRegistry loader |
| `www/html5/m84_battle_recovery.js` | 72 | `www/html5/src/diagnostics/battle_recovery.js` | WebGL loss / crash recovery overlay |
| `www/html5/m84_character.js` | 120 | `www/html5/src/features/lobby/character.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m84_crystal_reward.js` | 208 | `www/html5/src/features/crystals/crystal_reward.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m84_crystal_reward_data.js` | 51 | `www/html5/src/features/crystals/crystal_reward_data.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m84_crystal_view.js` | 80 | `www/html5/src/features/crystals/crystal_view.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m84_flow.js` | 309 | `www/html5/src/features/rooms/flow.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m84_inventory.js` | 90 | `www/html5/src/features/misc/inventory.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m84_profile.js` | 170 | `www/html5/src/features/profile/profile_panel.js` | Break 3-way cycle with leaderboard |
| `www/html5/m84_shop.js` | 107 | `www/html5/src/features/shop/shop.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m85_settings_assets.js` | 2 | `www/html5/src/resources/loaders/settings_assets.js` | Unify into AssetRegistry loader |
| `www/html5/m85_settings_host.js` | 32 | `www/html5/src/features/settings/settings_host.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m85_tank_ui.js` | 173 | `www/html5/src/features/garage/tank_ui.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m86_loading.js` | 216 | `www/html5/src/features/rooms/loading.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m86_postmatch.js` | 696 | `www/html5/src/features/postmatch/postmatch.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m88_crystal_reward_layout.js` | 26 | `www/html5/src/features/crystals/crystal_reward_layout.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m88_guild_assets.js` | 69 | `www/html5/src/resources/loaders/guild_assets.js` | Unify into AssetRegistry loader |
| `www/html5/m88_tank_level_fx.js` | 152 | `www/html5/src/resources/loaders/tank_level_fx.js` | Unify into AssetRegistry loader |
| `www/html5/m89_pk_maps.js` | 96 | `www/html5/src/features/misc/pk_maps.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m8_account_protocol.js` | 92 | `www/html5/src/network/codecs/account_protocol.js` | Retire milestone prefix |
| `www/html5/m8_account_state.js` | 50 | `www/html5/src/features/lobby/account_state.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m8_account_ui.js` | 487 | `www/html5/src/features/lobby/account_ui.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m8_assets.js` | 332 | `www/html5/src/resources/ui_asset_registry.js` | Single unified catalog cache |
| `www/html5/m8_connection.js` | 274 | `www/html5/src/network/handlers/meta_handler.js` | Replace M8Connection inheritance with MetaHandler plugin |
| `www/html5/m8_crystal_protocol.js` | 96 | `www/html5/src/network/codecs/crystal_protocol.js` | Retire milestone prefix |
| `www/html5/m8_crystal_state.js` | 128 | `www/html5/src/features/crystals/crystal_state.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m8_crystals.js` | 880 | `www/html5/src/features/crystals/crystals.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m8_flow_state.js` | 181 | `www/html5/src/features/rooms/flow_state.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m8_garage.js` | 694 | `www/html5/src/features/garage/garage.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m8_meta_protocol.js` | 139 | `www/html5/src/network/codecs/meta_protocol.js` | Retire milestone prefix |
| `www/html5/m8_meta_state.js` | 209 | `www/html5/src/features/misc/meta_state.js` | Retire milestone prefix; decouple cross-feature imports |
| `www/html5/m8_ui.js` | 538 | `www/html5/src/application/shell_router.js` | Screen router & stage scaling |
| `www/html5/m8_ui_helpers.js` | 48 | `www/html5/src/core/dom_helpers.js` | Shared DOM/formatting utilities |
| `www/html5/net.js` | 369 | `www/html5/src/network/channel.js + connection_client.js` | Extract NativeChannel & composable ConnectionClient |
| `www/html5/protocol.js` | 271 | `www/html5/src/network/codecs/core_protocol.js` | Core AUTH/GATE/CHAT codecs |
| `www/html5/protocol_m3.js` | 17 | `www/html5/src/network/codecs/room_lobby_codecs.js` | Retire m3 milestone prefix |
| `www/html5/protocol_m4.js` | 12 | `www/html5/src/network/codecs/combat_decoders.js` | Retire m4 milestone prefix |
| `www/html5/protocol_m8.js` | 14 | `www/html5/src/network/codecs/packet_router.js` | Unified packet decoder registry |
| `www/html5/room_protocol.js` | 164 | `www/html5/src/network/codecs/room_codecs.js` | Room packet encoders |
| `www/html5/scene_items.js` | 160 | `www/html5/src/rendering/scene_items.js` | Scene pickup items |
| `www/html5/scene_protocol.js` | 118 | `www/html5/src/network/codecs/scene_codecs.js` | Scene load/enter/exit codecs |
| `www/html5/sixcube.js` | 47 | `www/html5/src/network/sixcube_stream.js` | Binary frame parser |
| `www/html5/spectator.js` | 68 | `www/html5/src/gameplay/spectator.js` | Spectator target selection |
| `www/html5/sprite_surface.js` | 311 | `www/html5/src/rendering/sprite_surface.js` | Add WebGL sprite batching while keeping Canvas2D parity |
| `www/html5/tank_appearance.js` | 74 | `www/html5/src/rendering/tank_appearance.js` | Resolve appearance & NPC display templates |
| `www/html5/team_hud_state.js` | 48 | `www/html5/src/gameplay/team_hud_state.js` | Team & KDA state projection |

## 4. Frontend CSS (34), JSON Catalogs (48) & Admin UI (5)

| Asset Group | Current Location | Target Location | Optimization / Migration Strategy |
|---|---|---|---|
| Stylesheets (34 files) | `www/html5/*.css` | `www/html5/src/styles/` + single `dist/app.css` bundle | Merge 26 `<link>` tags into 1–2 bundled CSS files; remove unused legacy rules |
| JSON Catalogs (48 files, 153.35 MB) | `www/html5/*.json` | `www/html5/catalogs/` (precompressed `.json.gz` + chunked) | Split 60 MB + 43.5 MB monoliths into lazy per-map/per-tank manifests; preserve SHA-256 verification |
| Admin UI (5 files) | `www/admin/*` | `www/admin/` (unchanged) | Keep loopback-only CSP + CSRF + `admin_buff.key` isolation intact |
| Static Media Atlases | `www/html5/assets*/`, `www/rez/` | `www/html5/assets_webp/` + `www/rez/` | Deduplicate 90 SHA-256 groups (~43 MB) and convert PNG atlases to WebP in Phase 4 |