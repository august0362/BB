# BangBang — Project Roadmap & Milestone Status

Branch: `m1/structural-refactoring` (pre-refactor baseline `main` at `b455d55`).  
Guides: [`DEVELOPMENT.md`](DEVELOPMENT.md) | [`docs/M10A_COMBAT_REFERENCE.md`](docs/M10A_COMBAT_REFERENCE.md) | [`docs/ip/IP_AUDIT.md`](docs/ip/IP_AUDIT.md)

---

## 1. Completed & Active Milestones (M0–M13)

*(Historical M0–M5 writeups are preserved in Git history at `7c61ec4` and `b455d55`; benchmark telemetry lives in `benchmarks/results/*.json`.)*

| Milestone | Scope | Status | Key Verified Evidence / Metrics |
|---|---|---|---|
| **M0–M1** | Discovery, Golden Parity & Modular Monolith (`8aee4db`) | Completed | `0` top-level Python cycles; 100% golden combat SHA-256 parity; 238 asset URLs OK. |
| **M2** | Remote Linux / Incus / Tailscale Deploy | **Blocked (Infra)** | Target hosts (`100.86.86.83`, `100.91.2.29`) offline; ABI 1 `.so` hashes & [`deployment/incus/DEPLOY.md`](deployment/incus/DEPLOY.md) ready. |
| **M3–M5** | 50 Hz WAL/Async Backend, WebGL Batcher & `.json.gz` Assets (`118efea`) | Completed | `5v5_elite` `p50 3.40 ms / p95 17.87 ms`; WebGL 512-quad batching; 11 `.json.gz` sidecars (`-92.8%`). |
| **M6–M8** | Vite/TS Build, C++ ABI 1 Hot-Loop & Headless RL (`d14bdea`) | Completed | C++ ABI 1 `5v5_elite` `p50 0.46 ms`; `raw_5v5_headless_rl` = **1,973.23 tps** (`p50 0.43 ms`, `OBS_DIM = 120`). |
| **M9** | 116 Playable Maps, Live Settings & Portraits (`8966684`) | Completed | 22 PvP + 93 PvE + 1 Boss maps; live HUD/WASD/audio/difficulty; 14 Shop Tab 2 portraits. |
| **M10** | Roster Retirement (`508fe6b`) & IP Audit (`abf8670`) | Completed | `91 -> 81` active tanks via `roster_policy.{py,js}` ([`ROSTER_RETIREMENT.md`](docs/ROSTER_RETIREMENT.md)); Scenario C IP path ([`IP_AUDIT.md`](docs/ip/IP_AUDIT.md)). |
| **M10A** | PvP/PvE Rulesets, Global Caps, Crystals, Map V1 & Kaggle B/S/P (`9aa83bb`) | Completed | Competitive Lv6 ruleset, global caps, 16 Guild skills (`#16 Indomitable`), map drops `494–496`, Stage 2 calibration (`2,902,441` ticks) in `tools/balance/results/`. |
| **M11–M11.5** | Tank Extensibility SDK, Semantic Assets & Tank Studio (`90a58b5`, `13b078a`) | Completed | Unified `REGISTRY`, `ComposableTankActions` + 5 primitives, `91` tanks in `assets/tanks/` + `assets/shared/` (`-774.7 MB`), `/dev/tank-studio/`. |
| **M12–M12.1** | Rework Batch 01: Luffy & Songoku V2 (`b99735f`–HEAD) | Active (Provisional) | Local Songoku V2 & Luffy M12 kits + V2 organized visuals ([`REWORK_BATCH_01.md`](docs/REWORK_BATCH_01.md)); awaiting numerical tuning. |
| **M13** | Access Keys, Standalone Admin Control & Offline/VIE Split | Completed (Local) | `admin_server.py` (Coffee-Dark UI, 1:1 keys, ban/delete, bulk ops, visual mail rewards, live/win-rate charts, server toggle) + LV1 `..\Bang Bang VIE` export via `export_bangbang_vie.py`. |

---

## 2. Active Open Items

1. **M10B Numerical Balance & Bot Policy Tuning:** Finalize Songoku V2 / Luffy M12 tuning ([`docs/REWORK_BATCH_01.md`](docs/REWORK_BATCH_01.md) §4), re-anchor `tools/balance/` `B` calibration on a `B0=100` median opponent, and refine Marksman bot casting policies before tuning tank stats.
2. **Remote Linux Deploy (M2):** Deferred until Incus staging hosts come back online.

---

## 3. Forward Roadmap (Commercial Original Successor — Deferred)

1. Verify provenance of `combat_math.py` formulas and build `server/native/{geometry,checkpoint}.cpp` in local CI without external manifest paths.
2. Extract reusable engine/client systems (`ruleset.py`, `headless.py`, `ai/rl_adapter/`, `tools/balance/`, `abilities/`, `tools/tank_sdk/`, `sprite_surface.js`, `catalog_cache.ts`, `thumbnail_cache.ts`) into a clean-room Original Successor repo free of `data/bangbang.sqlite3`, legacy assets, and Sixcube codecs ([`docs/ip/IP_AUDIT.md`](docs/ip/IP_AUDIT.md) §6–7).
