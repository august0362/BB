# Commercial Readiness & Vietnamese Legal Compliance Review

**Audit Date:** 2026-12-02  
**Disclaimer:** This document is a technical and preliminary legal risk assessment based on publicly available Vietnamese statutes and decrees as of December 2026. It is **not** a definitive legal opinion. Qualified Vietnamese intellectual property and technology/media legal counsel must review all compliance, licensing, and corporate filings prior to any public release or monetization.

---

## 1. Vietnamese Regulatory & Legal Framework for Commercial Online Games

### 1.1 Copyright & Software Protection
- **Governing Statute:** **Law on Intellectual Property No. 50/2005/QH11**, as amended by Laws 36/2009/QH12, 42/2019/QH14, and **Law No. 07/2022/QH15** (effective **01/01/2023**).
- **Verified Legal Rules:**
  - **Computer Programs (Article 22, amended by Law 07/2022/QH15):** Protected as literary works in both source code and machine code forms. Copyright arises **automatically upon creation and fixation** in a material form (registration with the Copyright Office of Vietnam / COV provides evidentiary advantages in disputes).
  - **Exclusive Economic Rights:** Reproduction, adaptation/derivative works, distribution, communication to the public, and rental (added in 2022) belong exclusively to the copyright owner.
  - **Backup Exception:** Only a lawful licensee may make one (01) backup copy for replacement, and may not transfer it.
  - **Implication for Project:** Reconstructing, refactoring, or AI-rewriting Sixcube code, binary protocols, XML tables, or Flash `.swf`/`.png`/`.webp` assets does **not** eliminate derivative-work obligations unless independently created without copying protected expression.

### 1.2 Trademark Clearance & Brand Protection
- **Governing Statute:** Law on Intellectual Property (Industrial Property provisions, **NOIP / Cục Sở hữu trí tuệ**).
- **Verified Legal Rules:** Unlike copyright, **trademark rights in Vietnam arise only upon grant of a Protection Title (Registration Certificate)** by the Intellectual Property Office of Vietnam (except well-known marks).
- **Implication for Project:**
  - The name **"Bang Bang"** (used commercially in Vietnam by CMN Online / Sixcube for over a decade) and any third-party marks (*Iron Man, Superman, Gundam, Naruto, One Piece, Pikachu, Pokémon, Doraemon, Transformers, Avengers, Batman, etc.*) carry severe trademark infringement and unfair-competition exposure.
  - Before launch, an original successor title, logo, and studio brand must undergo **NOIP trademark clearance searches** and filing in Nice Class 9 (downloadable/recorded game software) and Class 41 (online game entertainment services).

### 1.3 Online Game Classification & G1 Licensing (**Decree 147/2024/ND-CP**)
- **Governing Decree:** **Decree No. 147/2024/ND-CP** (issued 09/11/2024, effective **25/12/2024**, replacing Decree 72/2013/ND-CP and Decree 27/2018/ND-CP) on management, provision, and use of Internet services and online information.
  - *Regulatory Note:* Public sources confirm Decree 147/2024/ND-CP remains the primary governing framework into 2025–2026 while ministries study supplementary esports mechanisms; counsel must confirm whether any subsequent decree or circular amended specific procedures immediately prior to filing.
- **Game Classification:** Because the target product is a **real-time multiplayer game with simultaneous player interaction through a game server** (1v1, 3v3, 5v5), it is classified as a **G1 online electronic game** (*trò chơi điện tử G1 trên mạng*).
- **Two Mandatory Approvals for Commercial G1 Operation (Article 39 & G1 Release Rules):**
  1. **License to Provide G1 Online Game Services** (*Giấy phép cung cấp dịch vụ trò chơi điện tử G1 trên mạng* — valid ≥ 06 months at game approval time):
     - Must be a **Vietnamese-incorporated enterprise** with registered online game business line on the National Business Registration Portal and verifiable head office/contact phone.
     - Must own/control a **registered domain name** used for the service.
     - Must meet financial, organizational, and technical personnel requirements.
     - Must maintain **technical server/equipment infrastructure in Vietnam** capable of storing/updating player data, tracking payments, and enforcing minor playtime caps.
     - Must connect to **licensed Vietnamese payment intermediaries / non-cash payment institutions** with player transaction history lookup.
  2. **Decision to Release G1 Online Game** (*Quyết định phát hành trò chơi điện tử G1 trên mạng* — replacing the older *"Phê duyệt nội dung, kịch bản"* terminology):
     - Requires **proof of intellectual property ownership** or legalized distribution license for the game. *(Cannot be obtained with unlicensed Sixcube or third-party franchise assets!)*
     - Requires content compliance (no Cybersecurity Law Art. 8 violations, no casino/card-gambling simulation, no extreme violence/obscenity/historical distortion).
     - Requires **age classification** (0+, 12+, 16+, 18+ under Article 38) displayed clearly in UI and gameplay.

### 1.4 Player Protection, Phone Verification & Virtual Economy (**Decree 147/2024/ND-CP**)
- **Mandatory Vietnamese Phone Verification:** Players must verify accounts using a **Vietnamese mobile phone number** before participating in online gameplay.
- **Under-18 Playtime Limits:** Technical systems must strictly enforce:
  - Maximum **60 minutes/day** per individual game, and
  - Maximum **180 minutes/day** across all games operated by the enterprise (00:00–24:00).
- **Virtual Items, Virtual Currency & Game Cards (Articles 57 & 58):**
  - Virtual items, virtual currency, and reward points may **only** be used inside the declared game scope.
  - **Strictly prohibited:** Peer-to-peer trading/buying/selling of virtual items/currency between players; converting virtual items/currency back into cash, telecom scratch cards, bank cards, or external goods; or attaching cash/real-world prize promotions inside game features.
  - Game cards (Article 58), if issued, require internal risk procedures and periodic revenue/volume reporting to MIC/MCST/local departments.

### 1.5 Personal Data Protection (**Law No. 91/2025/QH15**)
- **Governing Statute:** **Personal Data Protection Law No. 91/2025/QH15** (passed 26/06/2025, effective **01/01/2026**, **replacing Decree 13/2023/ND-CP**).
- **Verified Obligations:**
  - Elevated data protection to statutory level with significantly stricter administrative sanctions (including revenue-linked penalties for cross-border violations and criminal liability for data trafficking).
  - Requires explicit lawful basis/consent, Impact Assessment dossiers for personal data processing (and cross-border transfer dossiers if any telemetry/AI logs leave Vietnam), strict protection of children's data (under-18 gamers), and security controls over phone numbers, real names, DOBs, and payment logs.

### 1.6 Payment, Monetization & Tax
- Commercial monetization requires legal entity registration, **licensed Vietnamese payment gateways/intermediaries** (per Decree 147/2024/ND-CP), player purchase history lookup, and applicable Vietnamese **VAT, Corporate Income Tax (CIT), and electronic invoicing** compliance.

### 1.7 Matters Requiring Qualified Vietnamese Legal Counsel
1. Exact corporate structuring, foreign-ownership caps (if any), and G1 Enterprise License application checklist under Decree 147/2024/ND-CP.
2. Verification of any 2025–2026 implementing circulars/amendments under MCST/MIC post-government restructuring.
3. IP ownership chain & clean-room verification dossier required for the *Decision to Release G1 Game*.
4. Trademark search and registration for the new original brand/logo/character names.
5. Privacy Policy, Terms of Service, minor consent workflows, and Data Processing Impact Assessment under Law 91/2025/QH15.
6. Loot-box / random chest (`normal_shop_service` / `shop_boxes.py`) review against Vietnamese anti-gambling and promotional regulations.

---

## 2. Comparison of Commercialization Scenarios

| Dimension | Scenario A: Private Research Lab | Scenario B: Official Licensing (*Bang Bang*) | Scenario C: Original Successor *(Recommended for Commercial)* |
|---|---|---|---|
| **Concept** | Keep current project strictly local/private for RL/MARL, combat balance, and technical experimentation. | Attempt to license *Bang Bang* from Sixcube (+ check CMN Online) AND separately clear third-party characters. | Build an independently branded tank arena game: keep reusable Python/TS/MARL tech; replace all Class A/B Sixcube & third-party IP. |
| **Legal Viability** | **Moderate/High locally** only if **non-commercial, non-distributed**, and private (though copyright law still restricts unauthorized copying of Sixcube assets). | **Very Low / Impractical.** Sixcube cannot sublicense Marvel, DC, Disney, Dragon Ball, One Piece, Naruto, Pokémon, Gundam, Transformers, etc. | **High.** Full IP ownership enables Vietnam G1 *Decision to Release*, NOIP trademarks, and global Steam/Web/Mobile distribution. |
| **Engineering Effort** | **Minimal** (current state; M10 already retired 10 tanks). | **Medium** (must still add Decree 147 compliance: phone auth, 60m/180m timers, payment gateway, clean build). | **Medium-High** (replace Sixcube binary protocol/frames, legacy PHP CAPI, SQLite XML templates, and SWF/Ruffle UI). |
| **Asset Replacement Effort** | **None** (private research only). | **High** (still must replace ~51 third-party franchise characters Sixcube cannot sublicense). | **Very High** (replace 100% of sprites, portraits, skins, maps, UI chrome, audio, VFX, localization for an original roster — e.g., 16–24 launch tanks). |
| **Operational Complexity** | **Zero** (local single-machine / offline RL). | **High** (cross-border Chinese IP negotiation + separate Hollywood/Japanese licensors + Vietnam G1 licensing). | **Medium-High** (standard Vietnam G1 licensing, payment integration, and live-ops for a clean original IP). |
| **Key Blockers** | **Cannot** publish, distribute builds, accept payments, or host public servers. | Sixcube unresponsiveness/co-owner ambiguity; impossible cost of clearing 15+ major anime/comic franchises; CMN residual rights unknown. | Upfront art/audio budget, clean-room protocol & DB schema rewrite, and Vietnam G1 corporate/server compliance. |
| **Long-Term Product Potential** | **Research/Portfolio Only** (zero commercial revenue). | **Capped** (revenue share/royalties, aging Flash-era identity, ongoing IP expiry risk). | **High** (100% owned IP, modern WebGL/Pixi-style client, MARL bot/balance pipeline, scalable to Steam/Web/SEA). |

---

## 3. Preliminary Verdict

- **For pure AI/MARL and combat-balance research:** **Scenario A** is viable internally right now without distributing assets/code externally.
- **For any public or commercial release:** **Scenario C (Original Successor)** is the **only realistic commercial path**. Scenario B is legally blocked by the impossibility of clearing dozens of third-party entertainment franchises alongside unclear Sixcube/CMN Online rights chains.
