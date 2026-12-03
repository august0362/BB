"""Export an isolated 'Bang Bang VIE' production/test server folder with a clean database.

Never modifies the source workspace or data/bangbang.sqlite3. Builds a fresh
database containing static templates/catalogs, starter_profile_v1, one full-unlock
'admin' account (+ pre-bound Access Key), and zero legacy test accounts.
"""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import secrets
import shutil
import sqlite3
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
SERVER_DIR = ROOT / 'server'
if str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))

from bangbang.persistence import storage
from bangbang.services import access_keys, admin_accounts, auth_service, server_telemetry

_PLAYER_TABLES = (
    'offline_mail_v1',
    'offline_mail_send_v1',
    'guild_applications',
    'guild_invites',
    'guild_members',
    'guild_teams',
    'guilds',
    'rank_entries',
    'rank_seasons',
    'match_history',
    'multiplayer_matches',
    'world_boss_rewards',
    'world_boss_scores',
    'world_boss_runs',
    'world_boss_rounds',
    'access_keys_v1',
    'admin_account_deleted_v1',
    'admin_account_banned_v1',
    'admin_account_operations_v1',
    'server_player_samples_v1',
    'tank_match_stats_v1',
    'server_control_state_v1',
    'sessions',
    'characters',
    'garage',
    'worlds',
    'users',
)


def _ignore_junk(_src: str, names: list[str]) -> set[str]:
    ignored = set()
    for name in names:
        if name in ('__pycache__', '.pytest_cache', '.mypy_cache', '.ruff_cache', 'node_modules', 'New version'):
            ignored.add(name)
        elif name.endswith(('.pyc', '.pyo', '.tmp', '.zip')):
            ignored.add(name)
    return ignored


def _copy_file_if_changed(src: Path, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    if dst.is_file():
        try:
            s_stat = src.stat()
            d_stat = dst.stat()
            if s_stat.st_size == d_stat.st_size and int(s_stat.st_mtime) == int(d_stat.st_mtime):
                return
        except OSError:
            pass
    shutil.copy2(src, dst)


def _copy_tree(src: Path, dst: Path) -> None:
    if not src.exists():
        return
    if src.is_file():
        _copy_file_if_changed(src, dst)
        return
    for root_str, dirnames, filenames in os.walk(src):
        root_path = Path(root_str)
        ignored = _ignore_junk(root_str, dirnames + filenames)
        dirnames[:] = [d for d in dirnames if d not in ignored]
        rel = root_path.relative_to(src)
        target_dir = dst / rel
        target_dir.mkdir(parents=True, exist_ok=True)
        for fname in filenames:
            if fname in ignored:
                continue
            _copy_file_if_changed(root_path / fname, target_dir / fname)


def build_clean_vie_database(
    source_db: Path,
    target_db: Path,
    starter_cfg: dict,
    *,
    admin_password: str,
) -> dict:
    source_db = source_db.resolve()
    target_db = target_db.resolve()
    if source_db == target_db:
        raise ValueError('Target database must differ from source database.')
    target_db.parent.mkdir(parents=True, exist_ok=True)
    for ext in ('', '-wal', '-shm'):
        cand = Path(str(target_db) + ext)
        if cand.exists():
            cand.unlink()

    src_conn = sqlite3.connect(source_db.as_uri() + '?mode=ro', uri=True)
    dst_conn = sqlite3.connect(target_db)
    try:
        src_conn.backup(dst_conn)
        dst_conn.execute('PRAGMA journal_mode=WAL')
        dst_conn.execute('PRAGMA foreign_keys=OFF')
        dst_conn.execute('BEGIN IMMEDIATE')
        existing_tables = {
            row[0]
            for row in dst_conn.execute("SELECT name FROM sqlite_master WHERE type='table'")
        }
        for table in _PLAYER_TABLES:
            if table in existing_tables:
                dst_conn.execute(f'DELETE FROM {storage.quote(table)}')
        dst_conn.execute(
            "DELETE FROM settings WHERE name LIKE 'profile:%' "
            "OR name LIKE 'starter_ash_v1:%' "
            "OR name LIKE 'inventory_slots:%' "
            "OR name LIKE 'rank_bot_profiles:%' "
            "OR name = 'max_profile_id_v1'"
        )
        dst_conn.execute(
            'INSERT INTO settings(name,value) VALUES(?,?) '
            'ON CONFLICT(name) DO UPDATE SET value=excluded.value',
            ('starter_profile_v1', json.dumps(starter_cfg, ensure_ascii=False)),
        )
        dst_conn.commit()
        dst_conn.execute('PRAGMA foreign_keys=ON')
    finally:
        src_conn.close()
        dst_conn.close()

    prev_db_env = os.environ.get('BB_DATABASE')
    os.environ['BB_DATABASE'] = str(target_db)
    storage._resolved_database.cache_clear()
    try:
        admin_username = str((starter_cfg.get('admin_account') or {}).get('username') or 'admin')
        access_keys.initialize(target_db)
        admin_accounts.initialize()
        server_telemetry.initialize(target_db)
        from bangbang.services import (
            character_service as characters,
            guild_service as guilds,
            mail_service as offline_mail,
            world_boss_service as world_boss_store,
        )
        characters.initialize()
        guilds.initialize()
        offline_mail.initialize(start_worker=False)
        world_boss_store.initialize()

        now = int(time.time())
        salt = secrets.token_hex(8)
        pw_hash = auth_service.hash_pw(admin_password, salt)
        with storage.connection(target_db, write=True) as db:
            db.execute(
                'INSERT INTO users(username,salt,pw,created) VALUES(?,?,?,?)',
                (admin_username, salt, pw_hash, now),
            )
        admin_profile_id = characters.for_username(admin_username)
        key_rec = access_keys.issue_key(
            label='Bang Bang VIE · Admin Master Key',
            username=admin_username,
            path=target_db,
        )
        storage.close_cached_connections()

        check_conn = sqlite3.connect(target_db.as_uri() + '?mode=ro', uri=True)
        try:
            qc = check_conn.execute('PRAGMA quick_check').fetchone()[0]
            if qc != 'ok':
                raise RuntimeError(f'VIE database failed quick_check: {qc}')
        finally:
            check_conn.close()
        return {
            'admin_username': admin_username,
            'admin_profile_id': admin_profile_id,
            'admin_password': admin_password,
            'admin_access_key': key_rec['key'],
        }
    finally:
        storage.close_cached_connections()
        if prev_db_env is None:
            os.environ.pop('BB_DATABASE', None)
        else:
            os.environ['BB_DATABASE'] = prev_db_env
        storage._resolved_database.cache_clear()


def _write_vie_launchers(output_dir: Path, profile: dict) -> None:
    (output_dir / 'config').mkdir(parents=True, exist_ok=True)
    (output_dir / 'config' / 'server_profile.json').write_text(
        json.dumps(profile, ensure_ascii=False, indent=2) + '\n',
        encoding='utf-8',
    )
    stale_run = output_dir / 'run.bat'
    if stale_run.exists():
        stale_run.unlink()
    (output_dir / 'run_online.bat').write_text(
        '@echo off\n'
        'setlocal DisableDelayedExpansion\n'
        'cd /d "%~dp0"\n'
        'title BangBang VIE - Online Game Server\n'
        'if not exist "%~dp0runtime\\python\\python.exe" (\n'
        '  echo Thieu runtime Python.\n'
        '  pause\n'
        '  exit /b 1\n'
        ')\n'
        '"%~dp0runtime\\python\\python.exe" -I -B -X utf8 "%~dp0server\\portable_launcher.py" --game-only --require-login --require-access-key %*\n'
        'set "BB_EXIT=%ERRORLEVEL%"\n'
        'if not "%BB_EXIT%"=="0" (\n'
        '  echo.\n'
        '  echo Khong khoi dong duoc Game Server Online. Xem thong bao phia tren.\n'
        '  if not "%BB_NO_PAUSE%"=="1" pause\n'
        ')\n'
        'exit /b %BB_EXIT%\n',
        encoding='utf-8',
    )
    (output_dir / 'run_admin.bat').write_text(
        '@echo off\n'
        'setlocal DisableDelayedExpansion\n'
        'cd /d "%~dp0"\n'
        'title BangBang VIE - Online Admin Control\n'
        'if not exist "%~dp0runtime\\python\\python.exe" (\n'
        '  echo Thieu runtime Python.\n'
        '  if not "%BB_NO_PAUSE%"=="1" pause\n'
        '  exit /b 1\n'
        ')\n'
        '"%~dp0runtime\\python\\python.exe" -I -B -X utf8 "%~dp0server\\admin_server.py" %*\n'
        'set "BB_EXIT=%ERRORLEVEL%"\n'
        'if not "%BB_EXIT%"=="0" (\n'
        '  echo.\n'
        '  echo Khong khoi dong duoc Web Admin Control. Xem thong bao phia tren.\n'
        '  if not "%BB_NO_PAUSE%"=="1" pause\n'
        ')\n'
        'exit /b %BB_EXIT%\n',
        encoding='utf-8',
    )
    (output_dir / 'stop.bat').write_text(
        '@echo off\n'
        'setlocal DisableDelayedExpansion\n'
        'cd /d "%~dp0"\n'
        'title BangBang VIE - Stop Online Server\n'
        '"%~dp0runtime\\python\\python.exe" -I -B -X utf8 "%~dp0server\\portable_launcher.py" --stop --all %*\n'
        'exit /b %ERRORLEVEL%\n',
        encoding='utf-8',
    )


def export_vie(
    output_dir: Path,
    *,
    admin_password: str | None = None,
    skip_assets: bool = False,
    force: bool = False,
    keep_db: bool = False,
) -> dict:
    output_dir = output_dir.resolve()
    if output_dir == ROOT.resolve() or ROOT.resolve() in output_dir.parents:
        raise ValueError('Thư mục xuất Bang Bang VIE phải nằm ngoài thư mục nguồn hiện tại.')
    if output_dir.exists():
        if not force and any(output_dir.iterdir()):
            raise FileExistsError(f'Thư mục đích đã tồn tại và không trống: {output_dir} (dùng --force để ghi đè)')
    output_dir.mkdir(parents=True, exist_ok=True)

    starter_path = ROOT / 'config' / 'vie_starter.json'
    starter_cfg = json.loads(starter_path.read_text(encoding='utf-8'))

    for rel in (
        'server',
        'client/dist',
        'client/admin',
        'runtime/python',
        'config/vie_starter.json',
        'deployment',
        'tools/manage_access_keys.py',
    ):
        _copy_tree(ROOT / rel, output_dir / rel)
    if not skip_assets:
        _copy_tree(ROOT / 'assets', output_dir / 'assets')

    (output_dir / 'runtime' / 'state').mkdir(parents=True, exist_ok=True)
    target_db = output_dir / 'data' / 'bangbang.sqlite3'
    creds_file = output_dir / 'data' / 'vie_admin_credentials.txt'
    profile = {
        'name': 'Bang Bang VIE (Online)',
        'mode': 'online',
        'require_login': True,
        'require_access_key': True,
        'auto_login_user': '',
        'http_port': 19200,
        'native_port': 49200,
        'admin_port': 19210,
        'cookie_prefix': 'bb_vie_',
    }
    _write_vie_launchers(output_dir, profile)

    (output_dir / 'README_VIE.txt').write_text(
        'BANG BANG VIE — BAN ONLINE DOC LAP\n'
        'Thu muc nay chay tach biet hoan toan voi ban Offline (Bang Bang), dung cong/cookie/lock/DB rieng:\n'
        '- Game Server Online : http://127.0.0.1:19200/html5/ (TCP 49200)\n'
        '- Web Admin Control  : http://127.0.0.1:19210/admin/buff/\n'
        '\n'
        'CACH SU DUNG:\n'
        '1. Chay run_admin.bat de mo bang quan tri Online (cap Access Key 1:1, Ban/Xoa TK, Thao tac hang loat,\n'
        '   Gui qua/Thu, Bieu do nguoi choi, Ti le thang, va Bat/Tat hoac Bao tri Game Server).\n'
        '2. Co the bat Game Server ngay trong Web Admin hoac chay truc tiep run_online.bat.\n'
        '3. Chay stop.bat de dung ca Game Server Online va Web Admin Control.\n'
        '4. Tai khoan admin full do (dung cho lan khoi tao dau) luu trong data\\vie_admin_credentials.txt.\n'
        '5. Nguoi choi moi tao tai khoan bat buoc nhap Access Key va bat dau tu LV1 theo config\\vie_starter.json.\n',
        encoding='utf-8',
    )

    if keep_db and target_db.is_file():
        return {
            'output_dir': str(output_dir),
            'database': str(target_db),
            'database_preserved': True,
            'credentials_file': str(creds_file) if creds_file.is_file() else None,
        }

    pw = admin_password or secrets.token_urlsafe(12)
    creds = build_clean_vie_database(
        ROOT / 'data' / 'bangbang.sqlite3',
        target_db,
        starter_cfg,
        admin_password=pw,
    )
    creds_file.write_text(
        'BANG BANG VIE — TAI KHOAN ADMIN GOC (KHONG CHIA SE RA NGOAI)\n'
        f"Username   : {creds['admin_username']}\n"
        f"Password   : {creds['admin_password']}\n"
        f"Access Key : {creds['admin_access_key']}\n"
        f"Profile ID : {creds['admin_profile_id']}\n",
        encoding='utf-8',
    )
    return {
        'output_dir': str(output_dir),
        'database': str(target_db),
        'database_preserved': False,
        'credentials_file': str(creds_file),
        'admin_username': creds['admin_username'],
        'admin_profile_id': creds['admin_profile_id'],
    }


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description='Export standalone Bang Bang VIE build')
    parser.add_argument(
        '--output',
        type=Path,
        default=ROOT.parent / 'Bang Bang VIE',
        help='Đường dẫn thư mục Bang Bang VIE đích',
    )
    parser.add_argument('--admin-password', default=None, help='Mật khẩu đặt trước cho tài khoản admin')
    parser.add_argument('--skip-assets', action='store_true', help='Bỏ qua copy assets/ khi chạy test nhanh')
    parser.add_argument('--force', action='store_true', help='Cho phép xuất đè vào thư mục đã tồn tại')
    parser.add_argument('--keep-db', action='store_true', help='Giữ nguyên DB và credentials hiện có ở thư mục đích khi cập nhật mã')
    args = parser.parse_args(argv)
    result = export_vie(
        args.output,
        admin_password=args.admin_password,
        skip_assets=args.skip_assets,
        force=args.force,
        keep_db=args.keep_db,
    )
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
