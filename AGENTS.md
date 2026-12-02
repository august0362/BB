# AGENTS.md

## Purpose
Bang Bang Tank Online workspace: authoritative Python server (`server/bangbang/`), Vite/PixiJS browser client (`client/`), headless RL/simulation engine, tank development CLI (`tools/tank_sdk/`), and offline balance analysis tools (`tools/balance/`).

## Mental Model
- `data/bangbang.sqlite3` is the immutable reference template database; runtime additions or competitive overrides live in in-memory overlays (`template_repo.py`, `tanks/registry.py`), never DB writes.
- `REGISTRY` (`server/bangbang/gameplay/tanks/registry.py`) is the single authoritative source for active (`81`), retired (`10`), and opt-in custom/dev-only tanks (`BB_ENABLE_DEV_FIXTURES=1`).
- Match combat rulesets (`pvp_competitive` vs `pve_progression`) resolve once at match start from the arena/mode and never switch mid-match; bots and headless simulations run the same combat engine (`server/bangbang/engine/`).
- `tools/balance/` and `tools/tank_sdk/` (`cli.py`, `asset_organizer.py`) are offline tooling and are never imported by production `server/` or `client/` code.
- Semantic tank assets (`assets/tanks/<slug>/`, `assets/shared/`) stay read-only to baseline `assets/html5/` catalogs and apply runtime overrides strictly post-chain via `semantic_assets.py` and `/api/organized_assets/overrides.json`.

## Key Rules
- Never mutate `data/bangbang.sqlite3`; run tests on isolated temporary SQLite copies.
- Preserve existing tank base stats, unique tank skills, and production player data unless explicitly authorized by a milestone.
- Keep changes minimal, data-driven, and verified with targeted tests; never fabricate test, benchmark, or simulation results.
- Read targeted line ranges (`StartLine`/`EndLine`) or consult `graphify-out/GRAPH_REPORT.md` before scanning large files.
- Never commit, log, echo, or expose credentials or secrets.

## Anti-Patterns
- Do not build a second combat engine or duplicate global combat cap rules inside individual tank classes.
- Do not edit frontend baseline catalogs directly where SHA-256 chain verification applies; use post-chain sidecars/overlays.
- Do not invoke or load unrelated global skills during implementation turns.

## Model Routing & Token Efficiency
- **Adaptive Model Selection**: Use the smallest capable model per task — small/fast for inventory, search, doc cleanup, formatting, simple edits, and test execution; medium for feature work, refactoring, debugging, tests, and dependency analysis; strong/reasoning for complex architecture, combat correctness, security, concurrency, IP/licensing analysis, and high-risk review. Escalate only when needed; use the cheapest reliable approach.
- **Context Optimization**: Read only task-relevant line ranges and files; prefer targeted search, symbols, and `graphify-out/GRAPH_REPORT.md` over full scans; avoid re-reading unchanged files; keep compact checkpoints and concise summaries without pasting large logs or full source files.
- **Efficient Delegation**: Prefer deterministic scripts and existing tools over LLM reasoning; parallelize only genuinely independent tasks (limit 2–3 concurrent workers) with narrow scope, minimal context, no duplicated work, and no recursive spawning.
- **Output & Cost Control**: Update existing docs when appropriate; return concise summaries, changed files, test results, and unresolved issues; reuse existing implementations; run targeted tests during development and full verification at milestone boundaries; never claim unverified model switching or cost savings.

## Downlinks
- Architecture, contracts, commands & Windows pitfalls: [.context/CONTEXT.md](.context/CONTEXT.md)
- System architecture & tank development guide: [DEVELOPMENT.md](DEVELOPMENT.md)
- Milestone history & forward roadmap: [ROADMAP.md](ROADMAP.md)
- Code graph map: [graphify-out/GRAPH_REPORT.md](graphify-out/GRAPH_REPORT.md)
- Active audit, roster & IP docs: [docs/](docs/)
