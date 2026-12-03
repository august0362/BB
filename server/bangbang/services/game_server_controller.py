"""Bridge between Admin Control Server and the Game Server lifecycle."""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import threading
import time
from pathlib import Path
from urllib.request import ProxyHandler, Request, build_opener

from bangbang.application.paths import ROOT
from bangbang.persistence import storage
from bangbang.services import server_telemetry

_control_lock = threading.Lock()
_DEFAULT_STATE_DIR = ROOT / 'runtime' / 'state'
_COOKIE_PREFIX_RE = re.compile(r'^[A-Za-z0-9_-]{1,24}$')


def load_server_profile(root: Path = ROOT) -> dict:
    cfg_path = root / 'config' / 'server_profile.json'
    default = {
        'name': 'Bang Bang Offline (Local / Dev)',
        'mode': 'offline',
        'require_login': False,
        'require_access_key': False,
        'auto_login_user': 'html5_m5_xayda',
        'http_port': 19083,
        'native_port': 49119,
        'admin_port': 19100,
        'cookie_prefix': 'bb_',
    }
    if not cfg_path.is_file():
        return default
    try:
        raw = json.loads(cfg_path.read_text(encoding='utf-8'))
        if isinstance(raw, dict):
            return {**default, **raw}
    except (OSError, ValueError):
        pass
    return default


def cookie_prefix(root: Path = ROOT) -> str:
    """Return a sanitized cookie prefix isolating offline vs online server sessions."""
    raw = os.environ.get('BB_COOKIE_PREFIX')
    if raw is None:
        raw = str(load_server_profile(root).get('cookie_prefix') or 'bb_')
    raw = raw.strip()
    return raw if _COOKIE_PREFIX_RE.fullmatch(raw) else 'bb_'


def _state_dir() -> Path:
    env = os.environ.get('BB_STATE_DIR')
    return Path(env).resolve() if env else _DEFAULT_STATE_DIR.resolve()


def _db_path() -> Path:
    return storage.database_path()


def _read_ready(state_dir: Path) -> dict:
    ready_file = state_dir / 'ready.json'
    if not ready_file.is_file():
        return {}
    try:
        data = json.loads(ready_file.read_text(encoding='utf-8'))
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _probe_internal_status(url: str, instance: str) -> dict | None:
    if not url or not url.startswith('http://127.0.0.1:'):
        return None
    try:
        opener = build_opener(ProxyHandler({}))
        with opener.open(url + '/__internal/status', timeout=1.2) as resp:
            data = json.load(resp)
        if data.get('ok') is not True:
            return None
        if instance and data.get('instance') and data.get('instance') != instance:
            return None
        return data
    except (OSError, ValueError):
        return None


def _post_internal(url: str, path: str, payload: dict) -> dict | None:
    if not url or not url.startswith('http://127.0.0.1:'):
        return None
    try:
        req = Request(
            url + path,
            data=json.dumps(payload).encode('utf-8'),
            headers={'Content-Type': 'application/json'},
            method='POST',
        )
        opener = build_opener(ProxyHandler({}))
        with opener.open(req, timeout=2.0) as resp:
            return json.load(resp)
    except (OSError, ValueError):
        return None


def game_status() -> dict:
    db_path = _db_path()
    state_dir = _state_dir()
    profile = load_server_profile(ROOT)
    ready = _read_ready(state_dir)
    url = str(ready.get('url') or '')
    instance = str(ready.get('instance') or '')
    live = _probe_internal_status(url, instance)

    if live is None:
        # Handle single-process /admin/buff running inside http_server itself.
        from bangbang.network import http_server as _http_server
        if _http_server.HTML5_LOCAL_MODE and os.environ.get('BB_LAUNCH_ID'):
            snap = _http_server._telemetry_snapshot()
            live = snap
            url = f"http://127.0.0.1:{snap['port']}"

    maint = server_telemetry.get_maintenance(path=db_path)
    reachable = live is not None
    if not reachable:
        state = 'offline'
    elif maint.get('enabled'):
        state = 'maintenance'
    else:
        state = 'online'

    from bangbang.network import http_server as _http_server
    require_key = bool(
        live['require_access_key']
        if live is not None
        else (
            getattr(_http_server.STORE, 'require_access_key', False)
            or os.environ.get('BB_REQUIRE_ACCESS_KEY') == '1'
            or profile.get('require_access_key')
        )
    )

    return {
        'state': state,
        'reachable': reachable,
        'url': url if reachable else None,
        'game_url': (url + '/html5/') if reachable else None,
        'pid': live.get('pid') if live else None,
        'native_port': live.get('native_port') if live else ready.get('native_port'),
        'uptime_s': live.get('uptime_s') if live else None,
        'online_count': int(live.get('online_count', 0)) if live else 0,
        'in_battle_count': int(live.get('in_battle_count', 0)) if live else 0,
        'online_usernames': list(live.get('online_usernames') or []) if live else [],
        'require_access_key': require_key,
        'maintenance': maint,
        'profile': {
            'name': profile.get('name', 'Bang Bang'),
            'mode': profile.get('mode', 'offline'),
            'require_login': bool(profile.get('require_login', False)),
            'require_access_key': bool(profile.get('require_access_key', False)),
            'http_port': int(profile.get('http_port') or 19083),
            'native_port': int(profile.get('native_port') or 49119),
            'admin_port': int(profile.get('admin_port') or 19100),
            'cookie_prefix': cookie_prefix(ROOT),
        },
        'db_path': str(db_path),
    }


def effective_require_access_key() -> bool:
    return bool(game_status().get('require_access_key', False))


def start_game_server(*, require_access_key: bool | None = None, require_login: bool | None = None) -> dict:
    with _control_lock:
        current = game_status()
        if current['reachable']:
            return current
        state_dir = _state_dir()
        state_dir.mkdir(parents=True, exist_ok=True)
        db_path = _db_path()
        profile = load_server_profile(ROOT)

        use_key = bool(profile.get('require_access_key')) if require_access_key is None else bool(require_access_key)
        use_login = bool(profile.get('require_login')) if require_login is None else bool(require_login)

        python_exe = ROOT / 'runtime' / 'python' / 'python.exe'
        executable = str(python_exe) if python_exe.is_file() else sys.executable
        cmd = [
            executable,
            '-I',
            '-B',
            '-X',
            'utf8',
            str(ROOT / 'server' / 'portable_launcher.py'),
            '--game-only',
            '--no-browser',
            '--database',
            str(db_path),
            '--state-dir',
            str(state_dir),
        ]
        if use_key:
            cmd.append('--require-access-key')
        if use_login:
            cmd.append('--require-login')
        elif not use_key and profile.get('auto_login_user'):
            cmd.extend(['--auto-login-user', str(profile['auto_login_user'])])

        log_path = state_dir / 'game_server_launch.log'
        creationflags = 0
        if os.name == 'nt':
            creationflags = (
                getattr(subprocess, 'CREATE_NEW_PROCESS_GROUP', 0)
                | getattr(subprocess, 'CREATE_NO_WINDOW', 0)
            )
        with open(log_path, 'ab') as log_file:
            subprocess.Popen(
                cmd,
                cwd=str(ROOT),
                stdin=subprocess.DEVNULL,
                stdout=log_file,
                stderr=log_file,
                creationflags=creationflags,
            )

        deadline = time.monotonic() + 15.0
        while time.monotonic() < deadline:
            status = game_status()
            if status['reachable']:
                try:
                    server_telemetry.record_player_sample(status['online_count'], status['in_battle_count'], 0, path=db_path)
                except Exception:
                    pass
                return status
            time.sleep(0.25)
        raise RuntimeError('Server game khởi động quá chậm. Kiểm tra runtime/state/game_server_launch.log.')


def stop_game_server() -> dict:
    with _control_lock:
        state_dir = _state_dir()
        db_path = _db_path()
        from bangbang.application import portable_launcher
        rc = portable_launcher.stop_running_server(state_dir)
        if rc != 0:
            raise RuntimeError('Không dừng được tiến trình Game Server.')
        try:
            server_telemetry.record_player_sample(0, 0, 0, path=db_path)
        except Exception:
            pass
        return game_status()


def restart_game_server() -> dict:
    stop_game_server()
    return start_game_server()


def kick_user_live(username: str) -> int:
    kicked = 0
    try:
        from bangbang.network import ws_bridge
        kicked += ws_bridge.kick_username(username)
    except Exception:
        pass
    ready = _read_ready(_state_dir())
    url = str(ready.get('url') or '')
    instance = str(ready.get('instance') or '')
    if url and instance:
        res = _post_internal(url, '/__internal/kick', {'instance': instance, 'username': username})
        if isinstance(res, dict):
            kicked += int(res.get('kicked') or 0)
    return kicked


def set_maintenance_mode(
    enabled: bool,
    *,
    message: str = '',
    allow_admin: bool = True,
    kick_active: bool = True,
) -> dict:
    db_path = _db_path()
    server_telemetry.set_maintenance(enabled, message=message, allow_admin=allow_admin, path=db_path)
    if enabled and kick_active:
        with storage.connection(db_path, write=True) as db:
            if allow_admin:
                db.execute("DELETE FROM sessions WHERE username != 'admin'")
            else:
                db.execute('DELETE FROM sessions')
        try:
            from bangbang.network import ws_bridge
            ws_bridge.kick_all(except_usernames={'admin'} if allow_admin else frozenset())
        except Exception:
            pass
        ready = _read_ready(_state_dir())
        url = str(ready.get('url') or '')
        instance = str(ready.get('instance') or '')
        if url and instance:
            _post_internal(
                url,
                '/__internal/kick',
                {'instance': instance, 'all_non_admin': True, 'allow_admin': bool(allow_admin)},
            )
    return game_status()
