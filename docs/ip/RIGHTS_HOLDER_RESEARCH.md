# Rights Holder & Upstream Provenance Research

**Audit Date:** 2026-12-02  
**Method:** Public web records, official corporate/publisher pages, Vietnamese & Chinese trade press, and local repository metadata inspection.  
**Important:** Zero rights holders were contacted, and zero licensing prices or terms were invented. Facts verified from public records are explicitly separated from assumptions and unknowns.

---

## 1. Original Game & Developer: Tank Tang (坦克堂) / Sixcube

### Verified Public Facts
- **Original Title:** *Tank Tang* (**《坦克堂》**), known in Vietnam as **Bang Bang** (*BangBang Online*).
- **Original Developer:** **Xiamen Sixcube Information Technology Co., Ltd.** (**厦门六次方信息技术有限公司**, English brand **Sixcube**, commonly referred to as "六次方").
  - **Founded:** July 2011.
  - **Legal Representative:** Li Bo (**李波**), per public Chinese corporate registry records (`qcc.com`).
  - **Technology:** Built on Sixcube's proprietary **ASBasic** Flash/ActionScript 3 webgame engine (`gamethk.com`, `sixcube.cn`).
  - **Release Timeline:** Launched around **2012** in China as a Q-style third-person/top-down real-time tank arena webgame featuring team PvP, Capture, Base/DOTA, and PvE modes (`17173.com`, `sixcube.cn`, `yeyou.com`), co-operated in China via platforms including **4399** (`kulemi.com`) and Tencent QQ/3366 (corroborated by `assets/rez/zh_CN/qq/3366/` in this repo).
- **Current Operational Status:**
  - *Tank Tang* (《坦克堂》) official Chinese Flash webgame servers have been **shut down / discontinued** due to Flash deprecation and webgame market contraction (`sixcube.cn` / public webgame portals).
  - Xiamen Sixcube Information Technology Co., Ltd. remains listed as an active/existing entity (`存续`) in Chinese corporate registries, though with minimal recent commercial game releases.
- **Publicly Listed Business Contact Details (from `sixcube.cn` official website):**
  - **Website:** `https://www.sixcube.cn`
  - **Address:** Room 50301, No. 32 Guanri Road, Software Park Phase II, Siming District, Xiamen, Fujian, China (福建省厦门市思明区软件园二期观日路32号50301)
  - **Phone:** `0592-5962028`
  - **Email:** `corp@sixcube.cn`

### Evidence Gaps & Uncertainties (Sixcube)
- Whether Sixcube still holds 100% unencumbered global copyright to all *Tank Tang* code/assets, or whether co-publishers/investors (e.g., 4399, Tencent, or successor assignees) hold exclusive territorial or derivative rights, is **UNKNOWN** from public records.
- Whether Sixcube has any interest in licensing or selling source/asset rights (and at what terms/pricing) is **UNKNOWN** (not publicly listed).

---

## 2. Vietnam Publisher: CMN Online

### Verified Public Facts
- **Publisher Role:** **CMN Online** (`cmn.vn`) served as the **exclusive Vietnamese publisher and operator** of *BangBang Online* under license from Sixcube (`vietnamnet.vn`, `cmn.vn`, `gamehub.vn`).
- **Product Lifecycle in Vietnam:**
  - **BangBang Online (Original Webgame / Balanced Edition):** Operated for over a decade with periodic closures and re-launches (closed in 2021, later re-opened as a balanced edition per `gamek.vn`). On **20/08/2024**, CMN Online announced the sunset roadmap, closing payment channels and **permanently shutting down all servers on 30/11/2024** (`cmn.vn`).
  - **BangBang Origin:** Launched as a refreshed/MOBA-mode successor (including original Vietnamese additions like *An Dương Vương* per `hoanghamobile.com` / `cmn.vn`). On **20/11/2023**, CMN Online closed payments and announced long-term maintenance, **permanently shutting down BangBang Origin on 30/11/2023** (`cmn.vn`).
  - **BangBang Mobile:** Previously co-developed/published between CMN Online and Sixcube (`vietnamnet.vn`).

### Evidence Gaps & Uncertainties (CMN Online)
- CMN Online's historical distribution contract was a **territorial publishing license** from Sixcube (`vietnamnet.vn`). It is **UNKNOWN** whether CMN Online holds independent copyright over Vietnamese localization/voice/UI assets or post-shutdown residual rights in Vietnam, or whether all rights reverted to Sixcube upon contract expiration/shutdown on 30/11/2024.
- **Critical Distinction:** Neither Sixcube nor CMN Online's shutdown places *Bang Bang* in the **public domain**. Under Vietnamese and Chinese copyright law (and the Berne Convention), copyright persists for decades (typically 50–75 years depending on jurisdiction/work type) regardless of server shutdown.

---

## 3. Third-Party Franchise Character IP (Critical Legal Constraint)

### Verified Public Facts
- *Bang Bang* / *Tank Tang* features dozens of tanks explicitly modeled after global entertainment franchises (Marvel, DC, Dragon Ball, One Piece, Naruto, Bleach, Pokémon, Gundam, Transformers, Disney/Pixar, EA/PopCap, Universal/Illumination, etc.).
- **Why Sixcube Cannot Sublicense Franchise Characters:** Even if a developer obtained a full official license from Sixcube (and/or CMN Online) for the *Bang Bang* codebase and original assets, **Sixcube almost certainly cannot grant commercial sublicense rights for Marvel, DC, Disney, Shueisha/Bandai Namco/Toei, Pokémon, Hasbro, or EA characters** unless Sixcube itself holds transferable sub-licensable master IP licenses for Vietnam/global territories—which is commercially improbable for a 2012 Chinese webgame and unverified in any public filing.
- Therefore, **any commercial distribution**—even under Scenario B (Official Licensing)—requires either:
  1. Obtaining separate direct licenses from each third-party franchise rights holder (practically prohibitive), OR
  2. Retiring/replacing all third-party franchise character identities (the path started in M10 and completed under Scenario C).

---

## 4. Upstream Community Repository: `VuongGiaKayn98/BangBang_Offline`

### Verified Public Facts
- Local documentation (`MILESTONES.md`, `Update Tank/REWORK_BATCH_01.md`, `docs/architecture/CURRENT_ARCHITECTURE.md`) establishes that the M0 baseline (`b455d55`) originated from `https://github.com/VuongGiaKayn98/BangBang_Offline`.
- Public web search on 2026-12-02 found **no publicly indexed `LICENSE` file or repository documentation** for `VuongGiaKayn98/BangBang_Offline` (the repository appears private, removed, renamed, or unindexed).
- The local workspace contains **zero root `LICENSE` or `NOTICE` files** and **zero contributor IP assignment agreements**.
- **Legal Consequence:**
  1. Under copyright law, **source code without an explicit open-source or commercial license defaults to "All Rights Reserved"** by its respective contributors.
  2. `BangBang_Offline` itself contains **Class A proprietary Sixcube materials** (`data/bangbang.sqlite3` with 98 `client_*` XML tables & captured `lobby_frames`, plus 11,463 extracted `.swf`/`.png`/`.webp`/`.mp3` files under `assets/`), meaning `VuongGiaKayn98` and community contributors **cannot legally grant commercial rights** to Sixcube assets, data, or reverse-engineered protocol captures even if they granted permission for their own Python/JS code.
  3. Permission from `VuongGiaKayn98` / contributors would only cover **their original, non-derivative Python/JS code**, not Sixcube's underlying IP.

---

## 5. Questions Requiring Clarification Before Any Licensing or Commercial Action

If the project owner ever considers **Scenario B (Official Licensing)** or seeks contributor clearances:
1. **Sixcube (`corp@sixcube.cn`):** Does Xiamen Sixcube Information Technology Co., Ltd. still hold sole, unencumbered copyright to *Tank Tang* (《坦克堂》) server/client code and non-franchise original art, or were rights assigned/exclusively licensed to another entity?
2. **CMN Online:** Did CMN Online's Vietnam publishing rights terminate cleanly upon the 30/11/2023 (*Origin*) and 30/11/2024 (*BangBang Online*) closures, and who owns the Vietnamese localization strings (`game.mo` / `m81331_locale_catalog.json`)?
3. **Third-Party Characters:** Which characters (if any) in *Tank Tang* had documented third-party IP licenses vs. unauthorized parody/homage, and are any transferable?
4. **Community & External Contributors:** Who authored `VuongGiaKayn98/BangBang_Offline` and the external `BangBang_BanGiao_CongThuc_V1/reference/core_math.py` (`combat_math.py:3`), and will they execute a written IP assignment or permissive license for original non-Sixcube code?

---

## 6. Reference Sources (Public Web Research, Accessed 2026-12-02)

| Topic | Source Domain / Publisher | Key Verified Information & Dates |
|---|---|---|
| Sixcube & *Tank Tang* (《坦克堂》) | `sixcube.cn`, `17173.com`, `kulemi.com`, `yeyou.com`, `gamethk.com`, `qcc.com` | Founded July 2011; Legal Rep Li Bo (李波); ASBasic engine; 2012 launch; 4399 co-op; Xiamen address & `corp@sixcube.cn`; official servers shut down. |
| CMN Online & *BangBang* Vietnam | `cmn.vn`, `vietnamnet.vn`, `gamehub.vn`, `gamek.vn`, `hoanghamobile.com` | Exclusive VN publisher; *BangBang Origin* shut down 2023-11-30 (announced 2023-11-20); *BangBang Online* shut down 2024-11-30 (announced 2024-08-20). |
| `VuongGiaKayn98/BangBang_Offline` | GitHub / local `MILESTONES.md`, `REWORK_BATCH_01.md` | No public license/README found; workspace has no root `LICENSE`; M0 baseline `b455d55` derived from `BangBang_Offline-main`. |
