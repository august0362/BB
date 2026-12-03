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


## Online Access-Key Gate (1:1 Account Key)
To restrict an online deployment so only invited players can create accounts and sign in (and must enter their key on every new browser session):
1. Start the server with `--require-access-key` (or `BB_REQUIRE_ACCESS_KEY=1`) and `--trust-proxy` (or `BB_TRUST_PROXY=1`) when behind Nginx/TLS proxy:
   ```bash
   python3 -B -X utf8 /opt/bangbang/server/app.py --bind 127.0.0.1 --port 18083 --native-port 49119 --require-access-key --trust-proxy --log-level WARNING
   ```
2. Issue / list / revoke keys via CLI on the server:
   ```bash
   python3 -B -X utf8 /opt/bangbang/tools/manage_access_keys.py --database /opt/bangbang/data/bangbang.sqlite3 issue --label "Player Name"
   python3 -B -X utf8 /opt/bangbang/tools/manage_access_keys.py --database /opt/bangbang/data/bangbang.sqlite3 list
   python3 -B -X utf8 /opt/bangbang/tools/manage_access_keys.py --database /opt/bangbang/data/bangbang.sqlite3 revoke <key_id_or_username>
   ```
   Or run the standalone Admin Control server (`python3 -B -X utf8 /opt/bangbang/server/admin_server.py`) or local-only Web Admin panel on `http://127.0.0.1:18083/admin/buff/` (with `--enable-admin-buff`).
