# Original Successor Migration Roadmap

**Target:** Transform the legitimately reusable engineering work (server-authoritative combat math, PvP/PvE ruleset separation, headless MARL engine, balance calibration toolkit, WebGL quad batching, Vite+TS tooling) into an **independently branded, commercially clearable original tank arena game** — without a wasteful ground-up rewrite of non-infringing systems, and without shipping any Sixcube or third-party franchise IP.

---

## Migration Principles

1. **Preserve the Private Research Branch:** Keep the current M10 branch isolated for private local research/regression benchmarking only (never publish or distribute it).
2. **Clean-Room Boundaries for Rebuilds:** For every component classified `REBUILD` (battle engine bindings, Sixcube protocol codecs, UI layouts, SQLite XML tables), write **functional specifications** describing inputs, state transitions, and math formulas—never copy Sixcube binary opcodes, XML schemas, SWF coordinates, or asset bytes into the commercial repository.
3. **Asset Creation & Dependency Ledger:** Every new sprite, sound, font, and third-party package added to the successor repository must have an entry in a tracked `ASSET_LEDGER.csv` / `THIRD_PARTY_NOTICES.txt` recording creator/work-for-hire assignment or commercial license.

---

## 9-Phase Migration Plan

### Phase 1 — Establish Documented Provenance Baseline *(Completed in M10 Task 2)*
- Lock this audit (`docs/ip/*`) as the authoritative baseline.
- Freeze all imports/copying from `data/bangbang.sqlite3`, `assets/rez/`, and `assets/html5/` into any future commercial branch.
- Verify authorship/assignment of `tools/balance/`, `combat_math.py` (`BangBang_BanGiao_CongThuc_V1`), and `server/native/*.cpp` (`VERIFY` items).

### Phase 2 — Separate Verified Reusable Technical Systems into Clean Core
- Create a new clean repository/branch containing **only** verified reusable technical patterns & clean modules:
  - **Keep/Adapt:** `ruleset.py`, `combat_math.py` (once V1 doc authorship verified), `async_checkpoint.py`, `room_service.py` (pattern), `normal_shop_service.py` (preview/proof/commit transaction pattern), `headless.py` & `ai/rl_adapter/`, `tools/balance/`, `client/src/rendering/sprite_surface.js` (WebGL quad batcher), `catalog_cache.ts`, `thumbnail_cache.ts`, `graphics_quality.ts`, `runtime_paths.ts`.
  - **Strip Immediately:** `data/bangbang.sqlite3`, `assets/rez/`, `assets/html5/`, `capi_routes.py`, `character_capi.py`, `lobby_frames` captures, `protocol_m4_combat.json`, `vendor_m82/ruffle-0.7.1/`.

### Phase 3 — Retire Unwanted & Franchise-Locked Characters
- M10 Task 1 already retired 10 tanks (`10000001`, `10000032`, `10000033`, `10000040`, `10000053`, `10000060`, `10000072`, `10000073`, `10000109`, `10000111`).
- In the commercial successor, **retire all remaining 43 active modern third-party franchise characters** (total 51 franchise characters across the 91-tank audit: Marvel, DC, Dragon Ball, One Piece, Naruto, Bleach, Pokémon, Gundam, Transformers, Fate, SAO, Tokyo Ghoul, Fairy Tail, SpongeBob, Doraemon, Saint Seiya, Attack on Titan, Date A Live, One-Punch Man, LotR, Kung Fu Panda, Huluwa).
- Launch with a focused, deeply balanced **16–24 original tank roster** rather than attempting 81+ tanks on day one.

### Phase 4 — Design Original Characters & Replace Risky Identities
- Preserve proven **mechanical combat roles and kits** (e.g., sniper carry, stance-swapping brawler, shield/immortality protector, temporal rewind support, turret/trap zoner, reflect duelist) mapped onto **100% original characters** (original sci-fi/mecha/steampunk pilots & vehicles, plus freshly designed public-domain mythological/historical figures like Thánh Gióng or Three Kingdoms archetypes with zero Sixcube/Honor-of-Kings likeness overlap).
- Author 100% original names, lore, skill names, buff tooltips, and Vietnamese/English localization keys.

### Phase 5 — Create Original Visual & Audio Assets
- **Sprites & Animations:** Commission or generate-and-paint original 2D top-down tank bodies, rotating turrets, projectiles, VFX particles, and portraits using a modern WebGL/Canvas atlas pipeline (JSON TexturePacker/Pixi format — **zero `.swf` files, zero Ruffle**).
- **UI & Branding:** Build a clean, responsive HTML/CSS/SVG UI theme with SIL OFL Vietnamese-capable fonts (e.g., `Be Vietnam Pro` / `Inter`), original title/logo, and original loading/lobby art. (Retain M10A SVG style from `m10a_combat_overlay.js` as a clean vector baseline.)
- **Audio:** Commission/license royalty-free or custom BGM, UI SFX, weapon impacts, and original announcer voice lines (purge all `assets/rez/zh_CN/sound/*.mp3`).

### Phase 6 — Clean-Room Reimplementation of `REBUILD` / `VERIFY` Code Components
Write **functional specifications** (no Sixcube code/opcodes) and reimplement:
1. **Networking & Protocol (`sixcube_server`, `combat_codecs`, `ws_bridge`):** Replace Sixcube binary packet IDs (`C51/C215/S1550/S1721`) and Flash XML policy server with a clean, typed JSON/MessagePack/WebSocket protocol over TLS.
2. **Database Schema (`template_repo`, `storage_import`):** Design an original normalized SQLite/PostgreSQL schema for characters, abilities, skins, items, maps, matches, and player inventory — zero `client_*Template_table.xml` structures.
3. **Battle Engine & Tank Kits (`battle_runtime`, `gameplay/tanks/`):** Reimplement the tick loop (`50 Hz`), collision primitives, status effects, and tank ability modules against the new clean data schema while keeping the proven M10A global combat cap rules (`combat_math.py`, `ruleset.py`).
4. **Native C++ (`geometry.cpp`, `checkpoint.cpp`):** Decouple from Sixcube `.map` grid assumptions and recompile in project CI with documented MinGW/MSVC notices.

### Phase 7 — Replace Maps, Modes, UI & Content
- Design **original arena maps** (new obstacle geometry, spawn layouts, sightlines, and visual tile themes) for PvP (1v1, 3v3, 5v5: Team Deathmatch, Point Capture, Base Siege, Payload Escort, Elimination) and original PvE / Boss encounters.
- Wire `tools/balance/` B/S/P calibration and `BangBangMultiAgentEnv` MARL bots against the new clean-room roster and maps to validate balance before beta.

### Phase 8 — Compliance Engineering & Final Distribution Artifact Audit
- Implement **Decree 147/2024/ND-CP** & **Law 91/2025/QH15** compliance features for Vietnam launch:
  - Vietnamese mobile phone verification workflow.
  - Under-18 playtime tracking & hard caps (60 min/game/day, 180 min/all-games/day).
  - Age classification badges (0+/12+/16+/18+) and anti-RMT closed virtual economy (no P2P item trading or cash-out).
  - Licensed Vietnamese payment gateway integration & transaction history UI.
  - Privacy consent, minor consent, and data impact assessment documentation.
- Run an automated **Distribution Artifact Audit**: verify zero `.swf` files, zero Ruffle binaries, zero `sixcube`/`bangbang` strings, zero `client_*Template` tables, zero `assets/rez/` remnants, and complete `THIRD_PARTY_NOTICES.txt`.

### Phase 9 — Professional Legal Review & Regulatory Filing Before Release
- Engage qualified Vietnamese IP & tech/gaming legal counsel to:
  1. Conduct NOIP trademark clearance & file marks for the new title and logo.
  2. Review the clean-room audit dossier & asset creation contracts/assignments.
  3. File for **G1 Online Game Service License** and **Decision to Release G1 Online Game** under Decree 147/2024/ND-CP.
  4. Sign off on Data Protection (Law 91/2025/QH15) and payment/tax readiness before public launch.
