# Bang Bang VIE — production changes (2026-12-05)

Host `ubuntu@100.91.2.29` → incus container `bangbang` → `/opt/bangbang-vie`, `bangbang-vie.service`.

## Root causes
1. **Game stayed down after a stop (2026-12-04, ~1 h).** The processes got SIGINT/SIGTERM
   outside systemd, which counts as a clean exit, so `Restart=on-failure` did not restart them.
   The local admin (`run_admin.bat`) is not coupled to the game. It only runs short SSH
   commands and reads tank win rates from SQLite on demand.
2. **Broken Vietnamese text.** Five files had UTF-8 decoded as Windows-1258 and saved again.
3. **Lobby readiness.** The code was already correct: player readiness and asset readiness
   are separate and in sync, verified with two browser clients. No change was made.
4. **`Too many open files`** (limit 1024) during bursts of asset requests. This caused
   SQLite to report `unable to open database file`.

## Changes
- **Text:** repaired `client/dist/index.html` (now points to
  `bundles/ui_asset_registry-6a1e421312f2.js`) and the strings in `room_service.py`,
  `multiplayer_gate.py` and `sixcube_server.py`. Backups: `*.bak-vi-20261205`.
- **Unit** (`/etc/systemd/system/` and `deployment/systemd/bangbang-vie.service`):
  `Restart=always` and `LimitNOFILE=65536`. Backups: `*.bak-vi-20261205`, `*.bak-nofile-20261205`.
- **Old "Bang Bang Private" install removed:** its services, nginx site, `/opt/bangbang`,
  incus devices and volume. Backup on the host: `~/backup-bangbang-private-20261205/`.
- **Storage:** the whole `/opt/bangbang-vie` (code, assets, DB) now lives on the incus volume
  `default/bangbang-vie` (device `bbviedata`). The volume survives container deletion.
  Snapshots are taken daily and kept for 7 days.
  `recovery-kit/RECOVERY.md` inside the volume has the restore steps and the needed config and secret.

## Verified
Tests: `test_readiness_b2`/`b5`, `test_asset_readiness`, `tools/test_security.py`.
Production: `/health`, `/html5/`, bundles and assets return 200, with 0 errors in the log.

## Rollback
- Files: `cp -p X.bak-… X`. For the unit, also run `systemctl daemon-reload`.
- Data: `incus storage volume snapshot restore default bangbang-vie <snapshot>`.

## Known, not changed
- `entry/asset-readiness.js` returns 404. The client then falls back to legacy behaviour and
  nothing is blocked.
- The volume is on the same host disk. Host disk failure needs an off-host backup.
