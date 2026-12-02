# IP Provenance, Copyright & Commercial Readiness Audit Report

**Date:** 2026-12-02  
**Milestone:** M10 — Task 2 (Audit & Planning Only; zero implementation/asset remediation performed)  
**Upstream Origin:** `https://github.com/VuongGiaKayn98/BangBang_Offline` (`b455d55` M0 baseline, followed by M1–M10A reconstruction, optimization, and M10 Task 1 retirement)  
**Assessment Type:** Technical & preliminary legal risk assessment — **not** a definitive legal opinion.

---

## 1. Executive Summary

Can this project evolve into an original, independently branded commercial tank arena game while preserving general gameplay concepts and legitimately reusable technical work?

**Yes — through Scenario C (Original Successor), NOT by shipping the current assets, database, or Sixcube protocol.**  
The codebase contains substantial original/AI-assisted engineering value created post-M0 (match rulesets, Balance V1 competitive combat caps, headless 1,000+ TPS MARL simulation, B/S/P balance tooling, WebGL sprite quad batching, HTTP `.json.gz`/ETag caching, Vite+TS build tooling, and portable launchers). However, **zero commercial distribution rights exist** for the upstream `BangBang_Offline` baseline (no repository `LICENSE`), the `data/bangbang.sqlite3` database (98 proprietary Sixcube `client_*` XML tables and captured binary `lobby_frames`), the **11,463 asset files** under `assets/` (extracted Sixcube Flash SWFs, sprites, audio, UI chrome, and maps), or **51 third-party franchise characters** embedded in the 91-tank roster.

---

## 2. Deliverable Index

1. [`IP_AUDIT_REPORT.md`](IP_AUDIT_REPORT.md) — Master findings, gameplay originality analysis, scope, blockers, and next milestone.
2. [`CODE_PROVENANCE.csv`](CODE_PROVENANCE.csv) — 20 logical code & dependency components classified into Classes A–F and reuse statuses.
3. [`ASSET_PROVENANCE.csv`](ASSET_PROVENANCE.csv) — 17 grouped asset categories covering all 11,463 `assets/` files, DB tables, SVGs, fonts, and Ruffle.
4. [`CHARACTER_IP_MATRIX.csv`](CHARACTER_IP_MATRIX.csv) — Complete 91-tank IP audit (`81 ACTIVE` + `10 RETIRED` in M10, Daredevil `10000115` `ACTIVE`).
5. [`THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md) — Detailed audit of Ruffle (`MIT OR Apache-2.0`), CPython 3.13.15 (`PSF-2.0` + OpenSSL `Apache-2.0` + MSVC Distributable Code), MinGW-w64/GCC RLE, 65 Vite/TS npm `devDependencies`, and offline Python tooling.
6. [`RIGHTS_HOLDER_RESEARCH.md`](RIGHTS_HOLDER_RESEARCH.md) — Verified public facts & evidence gaps on Xiamen Sixcube (`厦门六次方信息技术有限公司`), CMN Online (`cmn.vn`), `VuongGiaKayn98/BangBang_Offline`, and third-party franchises.
7. [`COMMERCIAL_READINESS.md`](COMMERCIAL_READINESS.md) — Vietnamese compliance review (IP Law `07/2022/QH15`, **Decree 147/2024/ND-CP** G1 licensing/phone auth/60m–180m limits/Art. 57–58, **Personal Data Protection Law 91/2025/QH15**) + Scenario A/B/C comparison.
8. [`ORIGINAL_SUCCESSOR_ROADMAP.md`](ORIGINAL_SUCCESSOR_ROADMAP.md) — 9-phase clean-room migration roadmap preserving private research capability.

---

## 3. Verified Reusable Components vs. Unknown / Unlicensed / Blocked Components

### 3.1 Code Provenance Summary (`CODE_PROVENANCE.csv` — 20 Components)
- **`KEEP` (4 components):**
  - `server/bangbang/engine/ruleset.py` (M10A PvP vs PvE ruleset separation; decouple legacy map IDs).
  - `tools/balance/` & `tools/{build_client,precompress_catalogs}.py` (offline B/S/P calibration & build scripts; scrub `tools/balance/data/roster.json` / Kaggle exports before external sharing).
  - `run.bat`, `stop.bat`, `deployment/`, `tests/` (rebrand URLs/service names; update test fixtures).
  - `client/package.json` & `client/package-lock.json` (`0` runtime npm dependencies; 65 MIT/ISC/BSD-3/Apache-2.0 `devDependencies`).
- **`VERIFY` (8 components — reusable architecture/code once authorship & Sixcube decoupling are resolved):**
  - `combat_math.py` (uses generic math formulas, but line 3 cites external `BangBang_BanGiao_CongThuc_V1/reference/core_math.py` whose IP assignment is unverified in-repo).
  - `gameplay/modifiers/` (Balance V1 competitive caps/overlays reusable; strip Sixcube template IDs).
  - `network/{http_server,ws_bridge,admin_routes}` (clean HTTP `.json.gz`/ETag + loopback admin; remove `capi_routes.py` & `character_capi.py` PHP/capture replays).
  - `services/` & `application/` (`room_service`, `normal_shop_service` preview/proof pattern, `auth_service`, `portable_launcher`; replace Sixcube struct packers & XML reads).
  - `client/src/rendering/` & `resources/` (`sprite_surface.js` WebGL 512-quad batcher, `catalog_cache.ts`, `thumbnail_cache.ts`, `graphics_quality.ts`; remove Ruffle/SWF host & Flash MovieClip semantics).
  - `server/native/` (`geometry.cpp`, `checkpoint.cpp`; rebuild in clean CI with MinGW/MSVC notices and decouple from Sixcube `.map` format).
  - `server/bangbang/ai/` (generic A* navigation, route cache, delayed-observation, ProV3 elite teamwork; strip legacy tank/cosmetic IDs).
  - `engine/headless.py` & `ai/rl_adapter/` (M8 zero-I/O MARL environment; point at clean-room battle engine & original roster).
- **`LICENSE` (1 component):** `runtime/python/` (CPython 3.13.15 — `PSF-2.0`, OpenSSL `Apache-2.0`, Microsoft Distributable Code; retain `LICENSE.txt` and add explicit OpenSSL `NOTICE`).
- **`REBUILD` (4 components):** `battle_runtime.py`/`collision.py`/`geometry.py`, `gameplay/maps/` & `modes/`, `sixcube_server.py`/`combat_codecs.py`/`guild_codecs.py`/`policy.py`, and `client/src/` UI features/codecs/state.
- **`RETIRE` (2 components):** `gameplay/tanks/` (91 legacy character kits; retire all third-party IP concepts and rebuild generic/myth kits cleanly) and `assets/html5/vendor_m82/ruffle-0.7.1/` (remove once `.swf` files are eliminated).
- **`BLOCKED` (1 component):** `data/bangbang.sqlite3` + Sixcube XML templates & `lobby_frames` captures (**MUST NOT be distributed commercially**).

### 3.2 Asset Provenance Summary (`ASSET_PROVENANCE.csv` — 17 Groups, 11,463 `assets/` Files)
- **`KEEP` (2 groups):** 5 project-authored inline SVGs in `client/src/resources/loaders/m10a_combat_overlay.js`; CSS system font stacks (`0` bundled font files).
- **`VERIFY` (1 group):** 7 JSON files in `server/bangbang/gameplay/data/` (project-authored overlays referencing some legacy numeric IDs/names).
- **`REBUILD` (12 groups):** Tank sprites (`2,674+`), portraits (`1,487+`), skins (`317+`), legacy skill/buff icons (`2,308`), VFX/animations (`149+`), maps/terrain (`211+`), NPCs/buildings (`284`), UI chrome (`1,580+` incl. Tencent `qq/3366`), audio (`325 .mp3`), logos/splash (`126+`), localization strings (`m81331_locale_catalog.json` + DB text), and structured XML tables (`95` tables in SQLite).
- **`RETIRE` (2 groups):** 719 `.swf` + extracted `.png`/`.webp`/`.jpg`/`.json` catalogs (**SWF conversion creates zero independent ownership**), plus `ruffle-0.7.1`.

### 3.3 91-Tank Character IP Breakdown (`CHARACTER_IP_MATRIX.csv`)
- **Modern third-party franchise characters:** **51 / 91** (Marvel, DC, Dragon Ball, One Piece, Naruto, Bleach, Pokémon, Gundam, Transformers, Disney/Pixar, Fate, SAO, Tokyo Ghoul, Fairy Tail, SpongeBob, Doraemon, Saint Seiya, Attack on Titan, Date A Live, One-Punch Man, LotR, Kung Fu Panda, Huluwa, PvZ, Minions, Captain Tsubasa). **All 51 must be `RETIRE`d for commercial distribution** (renaming e.g. *Người Sói* or *Edwina Knight* does not cure infringement).
- **Traditional mythology / folklore:** **18 / 91** (Thánh Gióng, Sơn Tinh, Thủy Tinh, Lạc Long Quân, Thạch Sanh, Ngộ Không, Na Tra, Dương Tiễn, Ngưu Ma Vương, Hoa Mộc Lan, Cửu Vĩ Hồ, Athena, Hades, Medusa, Phượng Hoàng, Tiên Cá, Dracula, Santa Claus). Conceptually public domain, but **existing Sixcube sprites/audio/UI and franchise-overlapping skill names/skins (e.g., Na Tra's Enel skin) must be rebuilt**.
- **Historical figures:** **9 / 91** (Quan Vũ, Triệu Vân, Lữ Bố, Điêu Thuyền, Gia Cát Lượng, Tào Tháo, Tư Mã Ý, Chu Du, Kiếm Thần/Li Bai). Public domain as historical figures; **existing assets must be rebuilt**.
- **Potentially original Sixcube concepts:** **7 / 91** (Time Hunter, Falcon [rename to avoid Marvel mark], Hỏa Thần, Hikari, Shadowblade, Thạch Thần [M10-retired], Time Goddess).
- **Generic archetypes:** **6 / 91** (Teddy Bear [M10-retired], Sát thủ, Bí Ngô Vương, Thiên Thần, Bò Cạp Độc, Sniper).

---

## 4. High-Priority Commercial Blockers

1. **Unlicensed Sixcube Assets & Data (`BLOCKED`):** `data/bangbang.sqlite3` (98 `client_*` XML tables, `lobby_frames`), 11,463 `assets/` files (`.swf`, `.png`, `.webp`, `.mp3`, `.map`), and `capi_routes.py` PHP replay blobs cannot be distributed commercially.
2. **51 Third-Party Franchise Characters:** 43 remain active after M10 Task 1's 10-tank retirement (including Daredevil `10000115`, Songoku, Luffy, Naruto, Gundam, Spider-Man, Pikachu, Doraemon, Elsa, etc.). None can be sublicensed by Sixcube or CMN Online.
3. **Unlicensed Upstream Community Code (`VuongGiaKayn98/BangBang_Offline`):** Repository has no root `LICENSE` or contributor IP assignments; refactoring or AI-assisted rewriting of Sixcube-derived protocols/UI/kits does not confer ownership.
4. **Confusing Branding & Platform Marks:** "Bang Bang" title/logos (long operated in Vietnam by CMN Online until 30/11/2024) and `assets/rez/zh_CN/qq/3366/` Tencent mark create trademark/unfair-competition exposure.
5. **Vietnamese Decree 147/2024/ND-CP & Law 91/2025/QH15 Compliance:** Commercial G1 multiplayer operation in Vietnam requires a Vietnamese enterprise, G1 Service License + G1 Release Decision (requiring proof of clean IP ownership), Vietnamese servers/payment gateways, phone verification, 60m/180m minor playtime limits, and PDPL 91/2025/QH15 compliance.

---

## 5. Gameplay & Originality Assessment

### 5.1 What Can Be Independently Retained (General Ideas & Functional Systems)
Copyright protects **creative expression**, not abstract game rules, control schemes, or functional mathematical systems (subject to avoiding patented mechanics where applicable — no specific Bang Bang software patents were identified in public searches, though counsel should verify):
- **Real-time 2D/top-down tank arena combat** with WASD movement and 360° mouse aiming.
- **Team-based multiplayer modes** (1v1, 3v3, 5v5) and general arena objectives (team deathmatch/PK, point capture, base/turret destruction, payload escort, elimination rounds, PvE waves, world boss).
- **Skill hotkeys (E, Space, R, Q), cooldowns, charge/ammo systems, and in-match progression/stance transformations** (general MOBA/hero-shooter mechanics).
- **Functional combat math formulas** (armor curve `K=300`, penetration order, shield priority, healing caps, universal DR, Balance V1 competitive parity).
- **Bot AI navigation (A*, delayed observation, tactical teamwork), headless 50 Hz simulation, MARL environment (`BangBangMultiAgentEnv`), and automated B/S/P balance evaluation.**

### 5.2 What Carries Infringement Risk & Must NOT Be Copied
- **Identical or substantially similar map layouts** (exact Sixcube `.map` obstacle coordinates and visual themes).
- **Distinctive Sixcube UI presentation** (exact bitmap window layouts, Flash panel coordinates, and chrome).
- **Copied skill/item/buff descriptions and localization strings** (`m81331_locale_catalog.json`, DB `szDesc`).
- **Recognizable franchise characters, skill names, and skins** (e.g., Kamehameha, Sharingan, Bankai, Excalibur, Enel, Stark Industries).
- **Copied Sixcube code, binary packet opcodes/structs, captured `lobby_frames`, and Flash `.swf`/`.mp3`/`.png` files.**
- **Confusingly similar branding** (*Bang Bang*, *Tank Tang*, `bangbang` domains/logos).

### 5.3 Assessment of the Target Original-Successor Scenario
If the developer creates **100% original maps, UI, branding, graphics, audio, and original character identities**, replaces all unwanted/franchise tanks, and retains general tank combat gameplay:
- **Legal/Technical Feasibility:** **High**, *provided* the developer also replaces the Sixcube binary protocol/codecs (`sixcube_server`, `combat_codecs`), strips `data/bangbang.sqlite3` (`client_*` tables and `lobby_frames`), reimplements `battle_runtime`/tank kits cleanly without copying Sixcube data structures/strings, verifies/reassigns external `BangBang_BanGiao_CongThuc_V1` math provenance, rebuilds C++ accelerators cleanly, and implements Vietnam Decree 147/2024/ND-CP + Law 91/2025/QH15 compliance prior to launch.

---

## 6. Estimated Replacement Scope (Scenario C — Original Successor)

| Workstream | Scope | Relative Effort |
|---|---|---|
| **Art & VFX Replacement (P0–P1)** | Replace sprites, portraits, skins, icons, VFX, maps, NPCs, UI chrome, and branding for an original 16–24 tank launch roster (zero `.swf`/Ruffle) | **Very High** (largest effort; months of 2D/UI/VFX art) |
| **Audio Replacement (P1)** | Commission/license original BGM, UI SFX, weapon impacts, and announcer cues (`325 .mp3` purged) | **Medium** (1–2 weeks) |
| **Clean-Room Protocol, DB & Engine Decoupling** | Replace Sixcube binary framing/captures, legacy PHP CAPI, and XML template DB with clean WebSocket protocol + normalized DB + clean-room tank/mode scripts | **Medium–High** (4–8 weeks engineering) |
| **Localization & Content Rewrite (P0)** | Author original character lore, skill names, tooltips, and UI copy | **Medium** (1–2 weeks) |
| **Vietnam Compliance & Legal Readiness** | Phone auth, 60m/180m minor timers, payment gateway, NOIP trademark, G1 license & release dossier, PDPL 91/2025/QH15 | **Medium–High** (engineering + multi-month licensing lead time) |

---

## 7. Evidence Summary & Key Questions for Rights-Holder Clarification

- **Verified Evidence Sources:** `ip_inventory.json` (code/dependency/asset/DB scan), `data/bangbang.sqlite3` (`?mode=ro&immutable=1` read-only inspection of 91 tanks & 95 template tables), `client/package-lock.json` (65 npm packages), `runtime/python/LICENSE.txt`, `assets/html5/vendor_m82/ruffle-0.7.1/`, `server/native/build_manifest.json`, `git log` (`b455d55`..`508fe6b`), and public web records (`sixcube.cn`, `cmn.vn`, `chinhphu.vn`, `thuvienphapluat.vn`).
- **Key Unresolved Ownership Questions:**
  1. Who authored `BangBang_BanGiao_CongThuc_V1/reference/core_math.py` (`combat_math.py:3`) and do written IP assignments exist for it and for M1–M10 AI-assisted/human contributions?
  2. Would `VuongGiaKayn98` / `BangBang_Offline` contributors execute permissive licenses/assignments for any non-Sixcube Python/JS code kept verbatim (versus clean-room reimplementation)?
  3. Is Ruffle `0.7.1+2026-10-07` modified upstream (relevant only if `.swf` support is not immediately retired)?
  4. *(Only if pursuing Scenario B)* Does Xiamen Sixcube (`corp@sixcube.cn`) hold unencumbered global rights to *Tank Tang*, and did CMN Online retain any Vietnamese localization/residual rights after shutting down *BangBang Online* on 2024-11-30?

---

## 8. Recommended Next Milestone

**Do not touch commercial release or remediation in this audit milestone.** When ready to proceed, the recommended next milestone (upon explicit user approval) is:
- **M11 — Clean-Room Foundation & Authorship Verification:**
  1. Resolve `VERIFY` provenance items internally (confirm authorship of `combat_math.py` V1 reference, `tools/balance/`, `headless.py`, and rebuild `server/native/` in clean local CI).
  2. Stand up a clean **Original Successor** repository/branch containing **only** verified reusable modules (`ruleset.py`, `combat_math.py`, `headless.py`, `ai/rl_adapter/`, `tools/balance/`, `sprite_surface.js`, `catalog_cache.ts`, `thumbnail_cache.ts`, `room_service` / `normal_shop` architectural patterns) with **zero** `data/bangbang.sqlite3`, `assets/rez/`, `assets/html5/`, or Sixcube protocol files, while preserving the current M10 branch strictly for private local research.
