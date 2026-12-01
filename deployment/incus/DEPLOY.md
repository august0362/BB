# BangBang Linux / Incus Staging & Rollback Guide

## Layout on Linux Target (`/opt/bangbang`)
- `client/dist/`: Vite production build (`npm run build` inside `client/`)
- `client/admin/`: Admin buff web UI
- `assets/html5/` & `assets/rez/`: Precompressed `.json.gz` catalogs and static media
- `server/`: Python modular monolith + Linux C++ `.so` binaries (`server/native/libbb_geometry.so`, `_bb_checkpoint.abi3.so`)
- `data/`: SQLite database (`bangbang.sqlite3`) and admin key (`admin_buff.key`)

## Pre-Flight Checks
1. Verify C++ native ABI & DB integrity:
   ```bash
   python3 -B -X utf8 server/app.py --help
   python3 -B -X utf8 tests/regression_suite.py --mode batch --skip-golden-hash
   ```
2. Verify Nginx `/bangbang/` reverse proxy routes HTTP + WebSocket (`/bangbang/html5/ws`), `/bangbang/api/`, `/bangbang/rez/`, and `/bangbang/capi` without altering existing Tailscale ACLs or Chess routes.

## Safe Cutover & Rollback
1. Deploy into an isolated Incus staging container or `/opt/bangbang-staging` first.
2. Back up `/opt/bangbang/data/` (`bangbang.sqlite3*` with server stopped) before switching upstream port/symlink.
3. Smoke test `/bangbang/health`, `/bangbang/html5/`, login, tank selection, match start, and reconnect on staging before switching traffic.
4. Rollback: repoint Nginx upstream / symlink back to the previous release directory and restore backed-up `data/` if needed.
