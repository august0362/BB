# AGENTS.md

## Purpose
Bang Bang Tank Online workspace: authoritative Python server (`server/bangbang/`), Vite/PixiJS browser client (`client/`), headless RL/simulation engine, tank SDK CLI (`tools/tank_sdk/`), and offline balance tools (`tools/balance/`).

## Mental Model
- `data/bangbang.sqlite3` is the immutable reference template DB; runtime additions and competitive overlays live in memory (`template_repo.py`, `tanks/registry.py`), never DB writes.
- `REGISTRY` (`server/bangbang/gameplay/tanks/registry.py`) is the single authoritative roster source (`81` active, `10` retired, opt-in custom/dev fixtures via `BB_ENABLE_DEV_FIXTURES=1`).
- Match combat rulesets (`pvp_competitive` vs `pve_progression`) resolve once at match start; bots and headless simulations run the same engine (`server/bangbang/engine/`).
- `tools/balance/` and `tools/tank_sdk/` are strictly offline tooling and never imported by production `server/` or `client/` code.
- Semantic tank assets (`assets/tanks/<slug>/`, `assets/shared/`) apply overrides strictly post-chain via `semantic_assets.py` and `/api/organized_assets/overrides.json` without modifying `assets/html5/` SHA-pinned catalogs.
- **Offline vs. Online Split**: This repo (`config/server_profile.json` `mode: "offline"`) stays local/dev (`run.bat`, `stop.bat`, `run_tank_studio.bat`). Online **Bang Bang VIE** (`..\Bang Bang VIE`, exported via `tools/export_bangbang_vie.py` + `config/vie_starter.json`) runs completely isolated with its own launchers (`run_online.bat`, `run_admin.bat`, `stop.bat`), ports (`19200`/`49200`/`19210`), cookie prefix (`bb_vie_`), locks, and clean DB.

## Key Rules
- Never mutate `data/bangbang.sqlite3`; run tests on isolated temporary SQLite copies.
- Preserve existing tank base stats, unique skills, and production player data unless explicitly authorized.
- Keep changes minimal, data-driven, and verified with targeted tests; never fabricate test or benchmark results.
- Read targeted line ranges (`StartLine`/`EndLine`) or consult `graphify-out/GRAPH_REPORT.md` before scanning large files.
- Never commit, log, echo, or expose credentials or secrets (`data/admin_buff.key`, `vie_admin_credentials.txt`).

## Anti-Patterns
- Do not build a second combat engine or duplicate global combat cap rules inside individual tank classes.
- Do not edit SHA-256 baseline frontend catalogs directly; use post-chain sidecars/overlays.
- Do not invoke or load unrelated global skills during implementation turns.

## Model Routing & Token Efficiency
- Match model tier to task complexity (fast for search/simple edits/tests; medium for features/debugging; strong for combat/security/architecture). Read only needed line ranges, reuse deterministic scripts, keep parallel work narrow, and report concise diffs and verified test output.

## Downlinks
- Architecture, contracts, commands & pitfalls: [.context/CONTEXT.md](.context/CONTEXT.md)
- System architecture & tank development guide: [DEVELOPMENT.md](DEVELOPMENT.md)
- Milestone history & forward roadmap: [ROADMAP.md](ROADMAP.md)
- Code graph & docs: [graphify-out/GRAPH_REPORT.md](graphify-out/GRAPH_REPORT.md) | [docs/](docs/)
