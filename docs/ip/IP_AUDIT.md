# IP Provenance, Copyright & Commercial Readiness Audit

**Date:** 2026-12-02  
**Milestone:** M10 — Task 2 (Audit & Planning Only; zero implementation/asset remediation performed)  
**Upstream Origin:** `https://github.com/VuongGiaKayn98/BangBang_Offline` (`b455d55` M0 baseline, followed by M1–M10A reconstruction, optimization, and M10 Task 1 retirement)  
**Disclaimer:** This document is a technical and preliminary legal risk assessment based on publicly available records and statutes as of December 2026. It is **not** a definitive legal opinion. Qualified Vietnamese intellectual property and technology/media counsel must review all compliance, licensing, and corporate filings prior to any public release or monetization.

---

## 1. Executive Summary & Evidence Ledger

Can this project evolve into an original, independently branded commercial tank arena game while preserving general gameplay concepts and legitimately reusable technical work?

**Yes — through Scenario C (Original Successor), NOT by shipping the current database, assets, or Sixcube protocol.**  
Post-M0 engineering work contains substantial reusable technical value (PvP/PvE ruleset separation, Balance V1 competitive combat caps, headless 1,000+ TPS MARL simulation, B/S/P calibration tooling, WebGL 512-quad sprite batching, `.json.gz`/ETag caching, Vite+TS tooling, and portable launchers). However, **zero commercial distribution rights exist** for the upstream `BangBang_Offline` baseline (no repository `LICENSE`), `data/bangbang.sqlite3` (98 proprietary Sixcube `client_*` XML tables + captured binary `lobby_frames`), the **11,463 files** under `assets/` (extracted Sixcube Flash `.swf`s, sprites, audio, UI chrome, maps), or **51 third-party franchise characters** in the 91-tank roster.

### Companion CSV Evidence Tables (Retained in `docs/ip/`)
- [`CODE_PROVENANCE.csv`](CODE_PROVENANCE.csv) — 20 code & dependency components classified into Classes A–F (`KEEP: 4`, `VERIFY: 8`, `REBUILD: 4`, `RETIRE: 2`, `BLOCKED: 1`, `LICENSE: 1`).
- [`ASSET_PROVENANCE.csv`](ASSET_PROVENANCE.csv) — 17 grouped asset categories covering all 11,463 `assets/` files, DB tables, inline SVGs, fonts, and Ruffle (`KEEP: 2`, `VERIFY: 1`, `REBUILD: 12`, `RETIRE: 2`).
- [`CHARACTER_IP_MATRIX.csv`](CHARACTER_IP_MATRIX.csv) — All 91 tank identities (`81 ACTIVE`, `10 RETIRED` in M10; Daredevil `10000115` `ACTIVE`).

---

## 2. Code, Asset & Character Provenance Summary

### 2.1 Source Code & Engineering Components (`CODE_PROVENANCE.csv` — 20 Components)
- **`KEEP` (4):**
  - `server/bangbang/engine/ruleset.py` (M10A PvP vs PvE ruleset separation; decouple legacy map IDs).
  - `tools/balance/` & `tools/{build_client,precompress_catalogs}.py` (offline B/S/P calibration & build scripts; scrub `tools/balance/data/roster.json` / Kaggle exports before external sharing).
  - `run.bat`, `stop.bat`, `deployment/`, `tests/` (rebrand URLs/service names; update test fixtures).
  - `client/package.json` & `client/package-lock.json` (`0` runtime npm dependencies; 65 MIT/ISC/BSD-3/Apache-2.0 `devDependencies`).
- **`VERIFY` (8 — reusable once authorship & Sixcube decoupling are resolved):**
  - `combat_math.py` (generic formulas, but line 3 cites external `BangBang_BanGiao_CongThuc_V1/reference/core_math.py` whose IP assignment is unverified in-repo).
  - `gameplay/modifiers/` (Balance V1 competitive caps/overlays; strip Sixcube template IDs).
  - `network/{http_server,ws_bridge,admin_routes}` (clean HTTP `.json.gz`/ETag + loopback admin; remove `capi_routes.py` & `character_capi.py` PHP/capture replays).
  - `services/` & `application/` (`room_service`, `normal_shop_service` preview/proof pattern, `auth_service`, `portable_launcher`; replace Sixcube struct packers & XML reads).
  - `client/src/rendering/` & `resources/` (`sprite_surface.js` WebGL 512-quad batcher, `catalog_cache.ts`, `thumbnail_cache.ts`, `graphics_quality.ts`; remove Ruffle/SWF host & Flash MovieClip semantics).
  - `server/native/` (`geometry.cpp`, `checkpoint.cpp`; rebuild in clean CI without `/opt/codex/runtimes/...` paths, add MinGW/MSVC notices, decouple from Sixcube `.map` grid).
  - `server/bangbang/ai/` (A* navigation, route cache, delayed observation, ProV3 elite teamwork; strip legacy tank/cosmetic IDs).
  - `engine/headless.py` & `ai/rl_adapter/` (M8 zero-I/O MARL environment; point at clean-room battle engine & original roster).
- **`LICENSE` (1):** `runtime/python/` (CPython 3.13.15 — `PSF-2.0`, OpenSSL `Apache-2.0`, MSVC Distributable Code; keep `LICENSE.txt` + add explicit OpenSSL `NOTICE`).
- **`REBUILD` (4):** `battle_runtime.py`/`collision.py`/`geometry.py`; `gameplay/maps/` & `modes/`; `sixcube_server.py`/`combat_codecs.py`/`guild_codecs.py`/`policy.py`; and `client/src/` UI features/codecs/state.
- **`RETIRE` (2):** `gameplay/tanks/` (91 legacy character kits; retire franchise concepts and rebuild generic/myth kits cleanly) and `assets/html5/vendor_m82/ruffle-0.7.1/` (remove once `.swf` files are eliminated).
- **`BLOCKED` (1):** `data/bangbang.sqlite3` + Sixcube XML templates & `lobby_frames` captures (**MUST NOT be distributed commercially**).

### 2.2 Assets (`ASSET_PROVENANCE.csv` — 17 Groups, 11,463 `assets/` Files)
- **`KEEP` (2):** 5 project-authored inline SVGs in `client/src/resources/loaders/m10a_combat_overlay.js`; CSS system font stacks (`0` bundled font files).
- **`VERIFY` (1):** 7 JSON files in `server/bangbang/gameplay/data/` (project-authored overlays referencing some legacy numeric IDs/names).
- **`REBUILD` (12):** Tank sprites (`2,674+`), portraits (`1,487+`), skins (`317+`), legacy skill/buff icons (`2,308`), VFX/animations (`149+`), maps/terrain (`211+`), NPCs/buildings (`284`), UI chrome (`1,580+` incl. Tencent `qq/3366`), audio (`325 .mp3`), logos/splash (`126+`), localization strings (`m81331_locale_catalog.json` + DB text), and structured XML tables (`95` tables in SQLite).
- **`RETIRE` (2):** 719 `.swf` + extracted `.png`/`.webp`/`.jpg`/`.json` catalogs (**SWF conversion creates zero independent ownership**), plus `ruffle-0.7.1`.

### 2.3 Character Roster (`CHARACTER_IP_MATRIX.csv` — 91 Tanks)
- **Modern third-party franchise characters — `51 / 91`:** Marvel, DC, Dragon Ball, One Piece, Naruto, Bleach, Pokémon, Gundam, Transformers, Disney/Pixar, Fate, SAO, Tokyo Ghoul, Fairy Tail, SpongeBob, Doraemon, Saint Seiya, Attack on Titan, Date A Live, One-Punch Man, LotR, Kung Fu Panda, Huluwa, PvZ, Minions, Captain Tsubasa. M10 Task 1 retired 8 of these (+ Teddy Bear & Stone God = 10 total); **43 modern franchise characters remain active** (incl. Daredevil `10000115`, Songoku, Luffy, Naruto, Gundam, Spider-Man, Pikachu, Doraemon, Elsa). **All 51 must be `RETIRE`d for commercial release** (renaming e.g. *Người Sói* or *Edwina Knight* does not cure infringement).
- **Traditional mythology / folklore — `18 / 91`:** Thánh Gióng, Sơn Tinh, Thủy Tinh, Lạc Long Quân, Thạch Sanh, Ngộ Không, Na Tra, Dương Tiễn, Ngưu Ma Vương, Hoa Mộc Lan, Cửu Vĩ Hồ, Athena, Hades, Medusa, Phượng Hoàng, Tiên Cá, Dracula, Santa Claus. Conceptually public domain, **but existing Sixcube sprites/audio/UI and franchise-overlapping skins/skills (e.g., Na Tra's Enel skin) must be rebuilt**.
- **Historical figures — `9 / 91`:** Quan Vũ, Triệu Vân, Lữ Bố, Điêu Thuyền, Gia Cát Lượng, Tào Tháo, Tư Mã Ý, Chu Du, Kiếm Thần/Li Bai. Public domain figures; **existing assets must be rebuilt**.
- **Potentially original Sixcube concepts — `7 / 91`:** Time Hunter, Falcon *(rename to avoid Marvel mark)*, Hỏa Thần, Hikari, Shadowblade, Thạch Thần *(M10-retired)*, Time Goddess.
- **Generic archetypes — `6 / 91`:** Teddy Bear *(M10-retired)*, Sát thủ, Bí Ngô Vương, Thiên Thần, Bò Cạp Độc, Sniper.

---

## 3. Third-Party Open-Source & Runtime Licenses

> [!IMPORTANT]
> The repository currently has **no root `LICENSE` or `NOTICE` file**. Only three third-party license files exist outside `client/node_modules/`: [`ruffle-0.7.1/LICENSE_MIT`](../../assets/html5/vendor_m82/ruffle-0.7.1/LICENSE_MIT), [`ruffle-0.7.1/LICENSE_APACHE`](../../assets/html5/vendor_m82/ruffle-0.7.1/LICENSE_APACHE), and [`runtime/python/LICENSE.txt`](../../runtime/python/LICENSE.txt).

| Component | Path | Version | License | Commercial Use | Reuse Status | Attribution & Action Items |
|---|---|---|---|---|---|---|
| **Ruffle (`@ruffle-rs/ruffle`)** | `assets/html5/vendor_m82/ruffle-0.7.1/` (8 files) | `0.7.1+2026-10-07` (`swf_movie_host.js:18`) | `MIT OR Apache-2.0` | Permitted | **RETIRE** (only renders Sixcube `.swf`s) | Retain `LICENSE_MIT` & `LICENSE_APACHE`; verify whether `"M84 load-cancellation build"` (`2026-10-07`, `ruffle.js` SHA-256 `a4f9c0ab...`) has local patches (Apache-2.0 §4(b)/(d)) or delete once `.swf`s are purged. |
| **CPython Windows Embeddable** | `runtime/python/` (35 files) | `3.13.15` (x64) | `PSF-2.0` (+ OpenSSL `Apache-2.0`, `libffi` `MIT`, SQLite Public Domain, `bzip2`/`zlib`/`Expat`/`0BSD`, MSVC Distributable Code) | Permitted (MSVC parts Windows-only) | **LICENSE** | Retain `runtime/python/LICENSE.txt` (645 lines); add explicit `THIRD_PARTY_NOTICES.txt` with OpenSSL `Apache-2.0` NOTICE and Windows-only MSVC compliance. |
| **MinGW-w64 / GCC C++ Runtime** | Linked in `server/native/bb_geometry.dll` & `_bb_checkpoint.pyd` | GCC `13-posix` (`build_manifest.json`) | `GPLv3 + GCC RLE 3.1`; MinGW-w64 `ZPL-2.1`; `winpthreads` `MIT/BSD` | Permitted (RLE 3.1 exempts output) | **VERIFY** | Recompile `geometry.cpp`/`checkpoint.cpp` in clean CI (removing `/opt/codex/runtimes/...` build provenance gap) and ship `winpthreads` notices. |
| **Frontend Toolchain** | `client/package.json` & `package-lock.json` | Vite `6.4.6` (`MIT`), TS `5.9.3` (`Apache-2.0`), 65 locked `devDependencies` (`62 MIT, 1 ISC, 1 BSD-3, 1 Apache-2.0`) | Permissive | Permitted (`0` runtime deps) | **KEEP** | Exclude `client/node_modules/` from runtime bundles. |
| **Offline Balance Tooling** | `tools/balance/` (not shipped in runtime) | Unpinned `numpy` (`BSD-3`), `scikit-learn` (`BSD-3`), `kaggle` (`Apache-2.0`), `pytest` (`MIT`) | Permissive | Dev-only | **KEEP** | Pin versions in `tools/balance/requirements-dev.txt` if maintained long-term. |

---

## 4. Gameplay & Originality Assessment

- **Retainable (Ideas & Functional Systems):** Real-time 2D top-down tank arena combat, WASD + 360° mouse aiming, 1v1/3v3/5v5 team modes and general arena objectives (PK, capture, base siege, payload, PvE/boss), hotkeys (`E, Space, R, Q`), cooldowns/charges/stance transformations, functional combat formulas (`K=300` armor curve, shield priority, healing caps, universal DR), A* bots, headless 50 Hz sim, `BangBangMultiAgentEnv` MARL, and B/S/P calibration. *(No software patents for Bang Bang surfaced in public searches; counsel should confirm.)*
- **Non-Retainable (Protected Expression — `REBUILD`/`RETIRE`):** Identical Sixcube `.map` layouts/coordinates, Sixcube UI chrome & Flash panel coordinates, copied DB `szDesc` / `m81331_locale_catalog.json` tooltips, franchise characters/names/skins (*Kamehameha, Sharingan, Bankai, Excalibur, Enel, Stark Industries*), Sixcube binary opcodes/packets/`lobby_frames`, Flash `.swf`/`.mp3`/`.png` assets, and confusing branding (*Bang Bang*, *Tank Tang*, `qq/3366`).
- **Scenario C Feasibility:** **High** if original maps, UI, branding, graphics, audio, and original tanks replace Sixcube expression, Sixcube protocols/XML DB are replaced via clean-room specs, `BangBang_BanGiao_CongThuc_V1` math provenance is verified/reassigned, C++ accelerators are rebuilt cleanly, and Vietnam regulatory compliance is built before launch.

---

## 5. Rights Holder & Upstream Provenance Research

*Zero rights holders were contacted and zero licensing terms were invented.*

| Entity | Verified Public Facts (Accessed 2026-12-02) | Evidence Gaps & Legal Impact |
|---|---|---|
| **Xiamen Sixcube Information Technology Co., Ltd.** (`厦门六次方信息技术有限公司`) | Original developer of *Tank Tang* (《坦克堂》, ~2012 on ASBasic Flash engine, co-operated via 4399 & Tencent QQ/3366). Founded July 2011; Legal Rep: Li Bo (李波, `qcc.com`). Public contact (`sixcube.cn`): Room 50301, No. 32 Guanri Rd, Software Park Phase II, Siming, Xiamen; `0592-5962028`; `corp@sixcube.cn`. Official Chinese servers shut down; corporate entity still listed active (`存续`). | Unknown whether Sixcube holds unencumbered global copyright or if co-publishers/investors hold rights; commercial licensing availability/pricing unknown. Cannot sublicense third-party manga/comic/film franchises. |
| **CMN Online** (`cmn.vn`) | Exclusive Vietnamese publisher of *BangBang Online* & *BangBang Origin* (`vietnamnet.vn`, `cmn.vn`, `gamehub.vn`, `gamek.vn`, `hoanghamobile.com`). Shut down *BangBang Origin* on **2023-11-30** (announced 2023-11-20) and *BangBang Online* on **2024-11-30** (announced 2024-08-20). | Unknown if CMN holds residual rights to Vietnamese localization/voice/UI or if all rights reverted to Sixcube. **Server shutdown does NOT put the game in the public domain** (copyright persists 50–75 years). |
| **`VuongGiaKayn98/BangBang_Offline`** | Documented M0 (`b455d55`) origin in repo docs. Public GitHub search (2026-12-02) found no accessible public repo or `LICENSE`; workspace has no root `LICENSE` or contributor IP assignments. | Without an explicit license, all rights default to contributors ("All Rights Reserved"), and community authors cannot grant commercial rights to embedded Sixcube assets/XML DB/captures. Authorship of `BangBang_BanGiao_CongThuc_V1/reference/core_math.py` (`combat_math.py:3`) also unverified. |

---

## 6. Vietnamese Commercial Compliance & Scenario Comparison

### 6.1 Statutory & Regulatory Requirements (Vietnam)
1. **Copyright (Law No. 50/2005/QH11, amended by Law 07/2022/QH15, eff. 2023-01-01):** Software (Art. 22) is protected in source and machine code automatically upon creation; refactoring/AI-rewriting Sixcube assets/protocols without independent creation remains derivative.
2. **Trademarks (NOIP / Cục Sở hữu trí tuệ):** Rights arise upon grant of a Protection Title. *"Bang Bang"* and all franchise names carry high infringement risk; clear and register an original title/logo in Nice Classes 9 & 41 before launch.
3. **G1 Online Game Licensing (Decree 147/2024/ND-CP, issued 2024-11-09, eff. 2024-12-25):** Real-time multiplayer (1v1/3v3/5v5) is **G1**. Commercial operation requires:
   - **G1 Online Game Service License** (Vietnamese enterprise, registered online-game business line, domain, local Vietnamese technical servers, licensed Vietnamese payment intermediaries with transaction lookup).
   - **Decision to Release G1 Game** (requires **proof of clean IP ownership**, Cybersecurity Law Art. 8 content compliance, and **Art. 38 age ratings** `0+/12+/16+/18+` in UI).
   - **Player Protection & Virtual Economy:** Mandatory **Vietnamese mobile phone verification**; **under-18 playtime caps** (max **60 min/game/day** and **180 min/all-games/day**); **Art. 57–58** closed economy (no P2P item/currency trading, no cash/card conversion or real-world cash prizes).
4. **Personal Data Protection (Law No. 91/2025/QH15, passed 2025-06-26, eff. 2026-01-01, replacing Decree 13/2023/ND-CP):** Requires lawful consent, Data Processing Impact Assessments (and cross-border dossiers if logs/telemetry leave Vietnam), strict minor-data protection, and security over phone/ID/payment data.
5. **Matters for Qualified Vietnamese Legal Counsel:** Corporate setup/foreign-ownership caps, 2025–2026 MCST/MIC circulars, G1 IP clean-room dossier, NOIP trademark clearance, PDPL 91/2025 DPIA, loot-box/chest (`shop_boxes.py`) compliance, and VAT/CIT/e-invoicing.

### 6.2 Strategy Comparison (Scenario A / B / C)

| Dimension | Scenario A: Private Research Lab | Scenario B: Official Licensing (*Bang Bang*) | Scenario C: Original Successor *(Recommended)* |
|---|---|---|---|
| **Concept** | Local/private RL, MARL & balance lab only. | License *Bang Bang* from Sixcube + separately clear third-party franchises. | Independently branded tank arena game keeping reusable Python/TS/MARL tech; replace all Class A/B IP. |
| **Legal Viability** | **Moderate/High locally** only if strictly non-commercial & non-distributed. | **Very Low / Impractical.** Sixcube cannot sublicense Marvel/DC/Dragon Ball/One Piece/etc. | **High.** Enables Vietnam G1 *Decision to Release*, NOIP marks, and Steam/Web/Mobile distribution. |
| **Engineering Effort** | **Minimal** (current state). | **Medium** (still needs Decree 147 phone/timers/payments). | **Medium–High (4–8 wks)** — clean WS protocol, normalized DB, clean-room tank/mode runtime, compliance features. |
| **Asset/Content Effort** | **None.** | **High** (still must replace ~51 franchise tanks). | **Very High (months)** — 100% original sprites, portraits, skins, maps, UI chrome, audio (purge `325 .mp3`), localization (target 16–24 launch tanks). |
| **Key Blockers** | **Cannot** publish, distribute, monetize, or host public servers. | Impossible multi-licensor cost; Sixcube/CMN rights ambiguity. | Upfront art/audio investment, clean-room rebuild, Vietnam G1 corporate/server compliance. |

---

## 7. Original Successor Migration Roadmap (9 Phases)

1. **Phase 1 — Documented Provenance Baseline *(Done in M10)*:** Freeze copying from `data/bangbang.sqlite3`, `assets/rez/`, `assets/html5/`. Resolve `VERIFY` authorship items (`combat_math.py` V1 reference, `tools/balance/`, `headless.py`, clean CI rebuild of `server/native/*.cpp`).
2. **Phase 2 — Clean-Room Core Extraction:** Fork a clean commercial repo containing only verified modules (`ruleset.py`, verified `combat_math.py`, `async_checkpoint.py`, `room_service`/`normal_shop_service` patterns, `headless.py` + `ai/rl_adapter/`, `tools/balance/`, `sprite_surface.js`, `catalog_cache.ts`, `thumbnail_cache.ts`, `graphics_quality.ts`, `runtime_paths.ts`); keep this M10 repo private for local research.
3. **Phase 3 — Retire Franchise IP:** Beyond M10's 10 retired tanks, retire all remaining **43** active franchise tanks and launch with **16–24** deeply balanced original tanks.
4. **Phase 4 — Original Roster & Narrative:** Map proven mechanical archetypes onto original vehicles/pilots or freshly authored public-domain mythology/history; author original names, lore, skill text, and i18n keys.
5. **Phase 5 — Original 2D/Audio/UI Pipeline:** Author original RGBA PNG atlases (`eight-groups` body / `rotate` cannon via TexturePacker/Pixi JSON or clean Blender renders — **zero `.swf`/Ruffle**), clean HTML/CSS/SVG UI with SIL OFL fonts (`Be Vietnam Pro` / `Inter`), original audio/BGM, and track provenance in `ASSET_LEDGER.csv`.
6. **Phase 6 — Clean-Room Protocol, DB & Engine:** Specify functionally (no copied Sixcube opcodes/XML) and build: typed WebSocket protocol over TLS; normalized SQLite/PostgreSQL schema; decoupled 50 Hz battle runtime + polymorphic tank modules; clean CI native C++ accelerators.
7. **Phase 7 — Original Maps & AI Calibration:** Design original PvP/PvE maps (new obstacle geometry & spawns) and validate balance with `tools/balance/` B/S/P + `BangBangMultiAgentEnv`.
8. **Phase 8 — Compliance & Distribution Audit:** Implement Vietnam phone verification, under-18 timers (60m/180m), age badges, anti-RMT economy, licensed payments, and automated CI check confirming zero `.swf`/Ruffle/`sixcube`/`bangbang`/`client_*Template`/`assets/rez/` artifacts + complete `THIRD_PARTY_NOTICES.txt`.
9. **Phase 9 — Legal Counsel & Regulatory Filing:** NOIP trademark search/filing, IP ownership dossier review, Decree 147 G1 Service License + Release Decision, PDPL 91/2025 DPIA, tax/e-invoicing readiness.

### Immediate M11 Next Step (Recommended Minimum Scope)
- Resolve `VERIFY` provenance (`combat_math.py` `BangBang_BanGiao_CongThuc_V1` authorship/assignment, `server/native/*.cpp` clean local CI build), audit/decouple minimal tank-extensibility bottlenecks, and initialize a separate clean-room successor branch without touching public distribution or commercial release until legal sign-off.
