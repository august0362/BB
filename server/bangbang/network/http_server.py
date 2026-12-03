"""Bang Bang Private — HTTP + login + static + start policy/socket threads."""
from __future__ import annotations

import argparse
import gzip
import hmac
import os
import json
import logging
import posixpath
import ssl
import sys
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

if sys.stdout and hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
if sys.stderr and hasattr(sys.stderr, "reconfigure"):
    try:
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

from bangbang.application.paths import (
    ADMIN_WEB_DIR,
    ASSETS_DIR,
    CLIENT_DIST_DIR,
    DATA_DIR,
    HTML5_ASSETS_DIR,
    REZ_DIR,
    ROOT,
    SERVER_DIR,
    WWW_DIR,
)
WWW = WWW_DIR
DATA = DATA_DIR

if str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))


from bangbang.network import admin_routes as admin_buff
from bangbang.network import tank_studio_routes
from bangbang.services import game_server_controller
from bangbang.services.auth_service import Store
from bangbang.network.capi_routes import handle as capi_handle
from bangbang.network.character_capi import HTTP_ROUTES as CHARACTER_ROUTES
from bangbang.native.accel import initialize as initialize_acceleration, status as acceleration_status
from bangbang.network.guild_codecs import HTTP_ROUTES as GUILD_HTTP_ROUTES
from bangbang.network.ws_bridge import handle_websocket
from bangbang.persistence.storage_import import initialize
from bangbang.persistence.storage import connection, SCHEMA_VERSION
from bangbang.application.logging_config import configure, get_logger, LEVELS

log = get_logger('http')

STORE = Store()
AUTO_LOGIN_USER: str | None = None
HTML5_LOCAL_MODE = False
REQUIRE_ACCESS_KEY = False
TRUST_PROXY = False
_SERVER_STARTED_AT = time.time()
_HTTP_PORT = 18083
_NATIVE_PORT = 49119
_COMPRESSIBLE_EXTS = frozenset({".json", ".js", ".css", ".html", ".htm", ".svg", ".xml", ".txt", ".wasm"})
_GZIP_MIN_BYTES = 1024
_CAPI_ROUTES = GUILD_HTTP_ROUTES | CHARACTER_ROUTES


def _web_cookie_name() -> str:
    return f"{game_server_controller.cookie_prefix()}web_session"


def _telemetry_snapshot() -> dict:
    from bangbang.persistence import storage
    from bangbang.services import character_service as characters
    from bangbang.services import server_telemetry
    from bangbang.network import ws_bridge

    db_path = getattr(STORE, "path", None)
    pids = characters.online_profile_ids()
    names = set(ws_bridge.active_usernames())
    in_battle = 0
    if pids:
        try:
            with connection(db_path) as db:
                placeholders = ",".join("?" for _ in pids)
                for row in db.execute(
                    f"SELECT username FROM characters WHERE profile_id IN ({placeholders})", pids
                ):
                    names.add(row[0])
                in_battle = int(
                    db.execute(
                        f"SELECT COUNT(*) FROM worlds WHERE profile_id IN ({placeholders}) AND arena IS NOT NULL",
                        pids,
                    ).fetchone()[0]
                )
        except Exception:
            pass
    online_count = max(len(pids), len(names))
    maint = server_telemetry.get_maintenance(path=db_path)
    return {
        "ok": True,
        "pid": os.getpid(),
        "instance": os.environ.get("BB_LAUNCH_ID", ""),
        "started_at": int(_SERVER_STARTED_AT),
        "uptime_s": max(0, int(time.time() - _SERVER_STARTED_AT)),
        "port": int(_HTTP_PORT),
        "native_port": int(_NATIVE_PORT),
        "require_access_key": bool(STORE.require_access_key),
        "maintenance": maint,
        "online_count": online_count,
        "in_battle_count": in_battle,
        "online_usernames": sorted(names),
        "db_path": str(Path(db_path).resolve() if db_path else storage.database_path()),
    }


class _LoginRateLimiter:
    def __init__(self, max_failures: int = 15, window_seconds: float = 60.0):
        self.max_failures = max_failures
        self.window_seconds = window_seconds
        self._failures: dict[str, list[float]] = {}
        self._lock = threading.Lock()

    def is_limited(self, key: str) -> bool:
        now = time.monotonic()
        with self._lock:
            entries = [t for t in self._failures.get(key, ()) if now - t < self.window_seconds]
            if entries:
                self._failures[key] = entries
            else:
                self._failures.pop(key, None)
            return len(entries) >= self.max_failures

    def record_failure(self, key: str) -> None:
        now = time.monotonic()
        with self._lock:
            entries = [t for t in self._failures.get(key, ()) if now - t < self.window_seconds]
            entries.append(now)
            self._failures[key] = entries

    def reset(self, key: str) -> None:
        with self._lock:
            self._failures.pop(key, None)


_LOGIN_LIMITER = _LoginRateLimiter()


def _request_is_https(handler) -> bool:
    if isinstance(getattr(handler, "connection", None), ssl.SSLSocket):
        return True
    peer = getattr(handler, "client_address", ("", 0))[0]
    forwarded_proto = (handler.headers.get("X-Forwarded-Proto") or "").split(",")[0].strip().lower()
    return peer in ("127.0.0.1", "::1") and forwarded_proto == "https"


def _client_ip(handler) -> str:
    peer = getattr(handler, "client_address", ("", 0))[0] or "unknown"
    if TRUST_PROXY and peer in ("127.0.0.1", "::1"):
        real_ip = (handler.headers.get("X-Real-IP") or "").strip()
        if real_ip:
            return real_ip
        forwarded = (handler.headers.get("X-Forwarded-For") or "").split(",")[0].strip()
        if forwarded:
            return forwarded
    return peer


def _resolve_under(base: Path, rel: str) -> Path | None:
    """Resolve a clean relative POSIX path safely inside base, blocking traversal."""
    base_resolved = base.resolve()
    cleaned = posixpath.normpath("/" + rel.lstrip("/")).lstrip("/")
    if not cleaned or cleaned == ".":
        return base_resolved
    candidate = (base_resolved / cleaned).resolve()
    try:
        candidate.relative_to(base_resolved)
    except ValueError:
        return None
    return candidate


class Handler(SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def __init__(self, *args, **kwargs):
        self._explicit_cache = False
        self._body_drained = False
        super().__init__(*args, directory=str(CLIENT_DIST_DIR), **kwargs)

    def translate_path(self, path: str) -> str:
        raw_path = urlparse(path).path
        clean_path = unquote(raw_path)
        if clean_path == "/html5" or clean_path.startswith("/html5/"):
            rel = clean_path[6:].lstrip("/") if len(clean_path) > 6 else ""
            dist_cand = _resolve_under(CLIENT_DIST_DIR, rel)
            if dist_cand is not None:
                if not rel:
                    if dist_cand.is_dir() and (dist_cand / "index.html").is_file():
                        return str(dist_cand)
                elif dist_cand.exists():
                    return str(dist_cand)
            asset_cand = _resolve_under(HTML5_ASSETS_DIR, rel)
            if asset_cand is not None:
                return str(asset_cand)
        elif clean_path == "/rez" or clean_path.startswith("/rez/"):
            rel = clean_path[4:].lstrip("/") if len(clean_path) > 4 else ""
            rez_cand = _resolve_under(REZ_DIR, rel)
            if rez_cand is not None:
                return str(rez_cand)
        elif clean_path == "/admin" or clean_path.startswith("/admin/"):
            rel = clean_path[6:].lstrip("/") if len(clean_path) > 6 else ""
            admin_cand = _resolve_under(ADMIN_WEB_DIR, rel)
            if admin_cand is not None:
                return str(admin_cand)
        return str((CLIENT_DIST_DIR / "__not_found__").resolve())

    def send_header(self, keyword: str, value: str) -> None:
        if keyword.lower() == "cache-control":
            self._explicit_cache = True
        super().send_header(keyword, value)

    def end_headers(self) -> None:
        parsed = urlparse(getattr(self, 'path', ''))
        path = parsed.path
        if admin_buff.page_path(path):
            self.send_header('Cache-Control', 'no-store')
            self.send_header('X-Content-Type-Options', 'nosniff')
            self.send_header('Referrer-Policy', 'no-referrer')
            self.send_header('X-Frame-Options', 'DENY')
            self.send_header('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'")
        elif not self._explicit_cache and self.command in ("GET", "HEAD"):
            qs = parse_qs(parsed.query)
            v_param = qs.get("v", [""])[0]
            if path.startswith("/html5/bundles/") or len(v_param) >= 8:
                self.send_header("Cache-Control", "public, max-age=31536000, immutable")
            else:
                self.send_header("Cache-Control", "no-cache")
        self._explicit_cache = False
        super().end_headers()

    def do_HEAD(self) -> None:
        path = urlparse(self.path).path
        if path.startswith('/api/admin/'):
            return admin_buff.handle(self)
        if tank_studio_routes.is_studio_path(path):
            if tank_studio_routes.handle(self, head_only=True):
                return
        if admin_buff.page_path(path):
            if not admin_buff.protect_page(self):
                return
        if path.startswith("/organized-assets/"):
            return self._serve_organized_asset(path, head_only=True)
        super().do_HEAD()

    def log_message(self, fmt: str, *args) -> None:
        log.info('[http] ' + fmt, *args)

    def log_request(self, code='-', size='-') -> None:
        status = int(code) if str(code).isdigit() else 0
        level = logging.ERROR if status >= 500 else logging.WARNING if status >= 400 else logging.INFO
        if not log.isEnabledFor(level):
            return
        # Log status failures, including JSON responses that do not call send_error.
        # Avoid copying query tokens into persistent diagnostics.
        log.log(level, '[http] %s %s %s %s', self.command,
                urlparse(getattr(self, 'path', '')).path, code, size)

    def log_error(self, fmt: str, *args) -> None:
        # The status/path is recorded once by log_request().
        log.debug('[http] ' + fmt, *args)

    def _json(self, code: int, obj: dict, set_cookie: str | None = None, clear_cookie: bool = False) -> None:
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=UTF-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        secure_attr = "; Secure" if _request_is_https(self) else ""
        cookie_name = _web_cookie_name()
        if clear_cookie:
            self.send_header(
                "Set-Cookie",
                f"{cookie_name}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax{secure_attr}",
            )
        elif set_cookie:
            session_only = REQUIRE_ACCESS_KEY or getattr(STORE, "require_access_key", False)
            max_age = "" if session_only else "; Max-Age=86400"
            self.send_header(
                "Set-Cookie",
                f"{cookie_name}={set_cookie}; Path=/{max_age}; HttpOnly; SameSite=Lax{secure_attr}",
            )
        self.end_headers()
        self.wfile.write(body)

    def _drain_body(self) -> None:
        if self._body_drained:
            return
        self._body_drained = True
        if self.headers.get("Transfer-Encoding"):
            self.close_connection = True
            return
        raw_len = self.headers.get("Content-Length")
        if raw_len is None:
            return
        try:
            remaining = int(raw_len)
        except ValueError:
            self.close_connection = True
            return
        if remaining <= 0:
            return
        if remaining > 1024 * 1024:
            self.close_connection = True
            return
        while remaining > 0:
            chunk = self.rfile.read(min(remaining, 65536))
            if not chunk:
                self.close_connection = True
                break
            remaining -= len(chunk)

    def _read_json(self) -> dict:
        if self._body_drained:
            return {}
        if self.headers.get("Transfer-Encoding"):
            self._body_drained = True
            self.close_connection = True
            return {}
        raw_len = self.headers.get("Content-Length")
        if raw_len is None:
            self._body_drained = True
            return {}
        try:
            n = int(raw_len)
        except ValueError:
            self._body_drained = True
            self.close_connection = True
            return {}
        if n > 1024 * 1024:
            self._body_drained = True
            self.close_connection = True
            return {}
        if n <= 0:
            self._body_drained = True
            return {}
        buf = bytearray()
        while len(buf) < n:
            chunk = self.rfile.read(n - len(buf))
            if not chunk:
                self.close_connection = True
                break
            buf.extend(chunk)
        self._body_drained = True
        try:
            return json.loads(bytes(buf).decode("utf-8") or "{}")
        except Exception:
            return {}

    def _cookie(self) -> str | None:
        cookie_name = _web_cookie_name()
        raw = self.headers.get("Cookie") or ""
        for part in raw.split(";"):
            if "=" in part:
                k, v = part.strip().split("=", 1)
                if k == cookie_name:
                    return v
        return None

    def _serve_custom_tank_asset(self, path: str) -> None:
        rel = path[len("/custom-tanks/"):]
        parts = [p for p in rel.split("/") if p]
        if len(parts) != 3 or parts[1] != "assets" or any(p in (".", "..") or "\\" in p for p in parts):
            self.send_error(404)
            return
        slug, _, filename = parts
        from bangbang.gameplay.tanks.registry import REGISTRY
        defn = next((d for d in REGISTRY.custom_definitions() if d.slug == slug and d.package_dir), None)
        if defn is None or defn.package_dir is None:
            self.send_error(404)
            return
        assets_root = (defn.package_dir / "assets").resolve()
        target = (assets_root / filename).resolve()
        allowed_ext = {".png", ".jpg", ".jpeg", ".webp", ".wav", ".ogg", ".mp3"}
        if not target.is_relative_to(assets_root) or not target.is_file() or target.suffix.lower() not in allowed_ext:
            self.send_error(404)
            return
        data = target.read_bytes()
        ctype = self.guess_type(str(target))
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", "public, max-age=300")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _serve_organized_asset(self, path: str, *, head_only: bool = False) -> None:
        from bangbang.gameplay.tanks.semantic_assets import resolve_organized_asset_path

        rel = unquote(path[len("/organized-assets/"):])
        target = resolve_organized_asset_path(rel)
        if target is None:
            self.send_error(404)
            return
        try:
            st = target.stat()
        except OSError:
            self.send_error(404)
            return
        etag = f'"{st.st_mtime_ns:x}-{st.st_size:x}"'
        inm = self.headers.get("If-None-Match")
        if inm and (inm.strip() == etag or etag in {t.strip() for t in inm.split(",")}):
            self.send_response(304)
            self.send_header("ETag", etag)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        data = b"" if head_only else target.read_bytes()
        ctype = self.guess_type(str(target))
        qs = parse_qs(urlparse(self.path).query)
        v_param = qs.get("v", [""])[0]
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("ETag", etag)
        self.send_header("Last-Modified", self.date_time_string(st.st_mtime))
        if len(v_param) >= 8:
            self.send_header("Cache-Control", "public, max-age=31536000, immutable")
        else:
            self.send_header("Cache-Control", "no-cache")
        self.send_header("Content-Length", str(st.st_size))
        self.end_headers()
        if not head_only:
            self.wfile.write(data)

    def _serve_static_optimized(self, path: str) -> bool:
        if self.headers.get("Range") or admin_buff.page_path(path):
            return False
        fs_path = Path(self.translate_path(self.path))
        if fs_path.is_dir():
            if not path.endswith("/"):
                return False
            for idx in ("index.html", "index.htm"):
                cand = fs_path / idx
                if cand.is_file():
                    fs_path = cand
                    break
            else:
                return False
        if not fs_path.is_file():
            return False
        try:
            st = fs_path.stat()
        except OSError:
            return False
        etag = f'"{st.st_mtime_ns:x}-{st.st_size:x}"'
        inm = self.headers.get("If-None-Match")
        if inm and (inm.strip() == etag or etag in {t.strip() for t in inm.split(",")}):
            self.send_response(304)
            self.send_header("ETag", etag)
            self.send_header("Content-Length", "0")
            self.end_headers()
            return True
        accept_enc = (self.headers.get("Accept-Encoding") or "").lower()
        if fs_path.suffix.lower() in _COMPRESSIBLE_EXTS and st.st_size >= _GZIP_MIN_BYTES and "gzip" in accept_enc:
            gz_path = fs_path.with_name(fs_path.name + ".gz")
            gz = None
            try:
                if gz_path.is_file() and gz_path.stat().st_mtime_ns >= st.st_mtime_ns:
                    gz = gz_path.read_bytes()
            except OSError:
                gz = None
            if gz is None:
                try:
                    raw = fs_path.read_bytes()
                except OSError:
                    return False
                gz = gzip.compress(raw, compresslevel=3)
            ctype = self.guess_type(str(fs_path))
            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Vary", "Accept-Encoding")
            self.send_header("ETag", etag)
            self.send_header("Last-Modified", self.date_time_string(st.st_mtime))
            self.send_header("Content-Length", str(len(gz)))
            self.end_headers()
            self.wfile.write(gz)
            return True
        return False

    def do_GET(self) -> None:
        path = urlparse(self.path).path
        if path.startswith('/api/admin/'):
            return admin_buff.handle(self)
        if tank_studio_routes.is_studio_path(path):
            if tank_studio_routes.handle(self):
                return
        if admin_buff.page_path(path):
            if not admin_buff.protect_page(self):
                return
        if path == "/html5/ws":
            session = STORE.session_from_cookie(self._cookie())
            return handle_websocket(self, session=session, store=STORE)
        if path == "/__internal/status":
            if self.client_address[0] not in ("127.0.0.1", "::1"):
                self.send_error(403)
                return
            return self._json(200, _telemetry_snapshot())
        if path == "/health":
            with connection() as db:
                db.execute('SELECT 1 FROM worlds LIMIT 1').fetchone()
            return self._json(200, {"ok": True, "service": "bangbang-private",
                                    "storage": "sqlite", "schema": SCHEMA_VERSION, "instance": os.environ.get("BB_LAUNCH_ID", ""),
                                    "combat_acceleration": acceleration_status()})
        if path == "/api/auth_config":
            from bangbang.services import server_telemetry
            maint = server_telemetry.get_maintenance(path=getattr(STORE, "path", None))
            return self._json(200, {
                "requireAccessKey": bool(STORE.require_access_key),
                "maintenance": bool(maint.get("enabled")),
                "maintenanceMessage": maint.get("message") or "",
            })
        if path == "/api/roster_policy":
            from bangbang.persistence.roster_policy import policy_payload
            return self._json(200, policy_payload())
        if path in ("/api/custom_tanks/battle_catalog.json", "/api/custom_tanks/ui_catalog.json"):
            from bangbang.gameplay.tanks.custom_assets import build_custom_catalogs
            from bangbang.gameplay.tanks.registry import REGISTRY
            pkg_dirs = [d.package_dir for d in REGISTRY.custom_definitions() if d.package_dir]
            battle_cat, ui_cat = build_custom_catalogs(pkg_dirs)
            return self._json(200, battle_cat if path.endswith("battle_catalog.json") else ui_cat)
        if path == "/api/organized_assets/overrides.json":
            from bangbang.gameplay.tanks.semantic_assets import build_organized_overrides_payload
            return self._json(200, {**build_organized_overrides_payload(), "battleFeatures": {"mapPings": True}})
        if path.startswith("/organized-assets/"):
            return self._serve_organized_asset(path)
        if path.startswith("/custom-tanks/"):
            return self._serve_custom_tank_asset(path)
        if path.startswith("/capi") or path == "/goodsshopquery.php" or path.lstrip('/').lower() in _CAPI_ROUTES:
            hit = capi_handle(self.path)
            if hit is None:
                self.send_error(404)
                return
            body, ctype = hit
            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if path in ("/", "/index.html"):
            self.send_response(302)
            self.send_header("Location", "/html5/")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return

        if self._serve_static_optimized(path):
            return

        return super().do_GET()

    def do_POST(self) -> None:
        self._body_drained = False
        try:
            path = urlparse(self.path).path
            if path.startswith('/api/admin/'):
                return admin_buff.handle(self)
            if tank_studio_routes.is_studio_path(path):
                if tank_studio_routes.handle(self):
                    return
            if path in ('/api/bots/get', '/api/bots/save'):
                session = STORE.session_from_cookie(self._cookie())
                if not session:
                    self._drain_body()
                    return self._json(401, dict(success=False, message='Đăng nhập lại để thiết lập trận.'))
                from bangbang.services.bot_setup_service import load_setup, save_setup, AI_TANKS
                try:
                    from bangbang.services import character_service as characters
                    from bangbang.persistence.storage import for_profile
                    if path.endswith('/save'):
                        payload = self._read_json()
                        with for_profile(characters.for_username(session['username'])):
                            setup = save_setup(payload)
                    else:
                        self._drain_body()
                        with for_profile(characters.for_username(session['username'])):
                            setup = load_setup()
                    return self._json(200, dict(success=True, setup=setup, tanks=list(AI_TANKS.values())))
                except ValueError as exc:
                    return self._json(400, dict(success=False, message=str(exc)))
            if path == "/api/login":
                client_ip = _client_ip(self)
                if _LOGIN_LIMITER.is_limited(client_ip):
                    self._drain_body()
                    return self._json(429, {
                        "success": False,
                        "message": "Đăng nhập sai quá nhiều lần. Vui lòng chờ 1 phút rồi thử lại.",
                        "requireAccessKey": bool(STORE.require_access_key),
                    }, clear_cookie=True)
                payload = self._read_json()
                result = STORE.login(
                    str(payload.get("username") or ""),
                    str(payload.get("password") or ""),
                    str(payload.get("accessKey") or ""),
                )
                from bangbang.services import server_telemetry
                maint = server_telemetry.get_maintenance(path=getattr(STORE, "path", None))
                result["requireAccessKey"] = bool(STORE.require_access_key)
                result["maintenance"] = bool(result.get("maintenance") or maint.get("enabled"))
                result["maintenanceMessage"] = maint.get("message") or ""
                if result.get("success"):
                    _LOGIN_LIMITER.reset(client_ip)
                    cookie = result.pop("cookie")
                    return self._json(200, result, set_cookie=cookie)
                if result.get("maintenance"):
                    return self._json(503, result, clear_cookie=True)
                _LOGIN_LIMITER.record_failure(client_ip)
                return self._json(200, result, clear_cookie=True)
            if path == "/api/session":
                self._drain_body()
                from bangbang.services import server_telemetry
                maint = server_telemetry.get_maintenance(path=getattr(STORE, "path", None))
                require_key = bool(STORE.require_access_key)
                result = STORE.refresh_from_cookie(self._cookie())
                if result is None and AUTO_LOGIN_USER and not require_key:
                    auto = STORE.auto_login(AUTO_LOGIN_USER)
                    if auto is not None:
                        cookie = auto.pop("cookie")
                        auto["requireAccessKey"] = require_key
                        auto["maintenance"] = bool(maint.get("enabled"))
                        auto["maintenanceMessage"] = maint.get("message") or ""
                        return self._json(200, auto, set_cookie=cookie)
                if result is None:
                    return self._json(200, {
                        "success": False,
                        "requireAccessKey": require_key,
                        "maintenance": bool(maint.get("enabled")),
                        "maintenanceMessage": maint.get("message") or "",
                    }, clear_cookie=True)
                result["requireAccessKey"] = require_key
                result["maintenance"] = bool(maint.get("enabled"))
                result["maintenanceMessage"] = maint.get("message") or ""
                return self._json(200, result)
            if path == "/api/logout":
                self._drain_body()
                STORE.logout_cookie(self._cookie())
                return self._json(200, {"success": True}, clear_cookie=True)
            if path == "/__internal/kick":
                launch_id = os.environ.get("BB_LAUNCH_ID", "")
                if self.client_address[0] not in ("127.0.0.1", "::1"):
                    self._drain_body()
                    self.send_error(403)
                    return
                payload = self._read_json()
                if launch_id and not hmac.compare_digest(str(payload.get("instance") or ""), launch_id):
                    self.send_error(403)
                    return
                from bangbang.network import ws_bridge
                if payload.get("all_non_admin"):
                    kicked = ws_bridge.kick_all(
                        except_usernames={"admin"} if payload.get("allow_admin", True) else frozenset()
                    )
                elif isinstance(payload.get("username"), str) and payload["username"]:
                    kicked = ws_bridge.kick_username(payload["username"])
                else:
                    kicked = 0
                return self._json(200, {"ok": True, "kicked": kicked})
            if path == "/__local_stop":
                launch_id = os.environ.get("BB_LAUNCH_ID", "")
                if not HTML5_LOCAL_MODE or not launch_id or self.client_address[0] not in ("127.0.0.1", "::1"):
                    self._drain_body()
                    self.send_error(404)
                    return
                payload = self._read_json()
                if not hmac.compare_digest(str(payload.get("instance") or ""), launch_id):
                    self.send_error(403)
                    return
                self._json(200, {"ok": True})
                threading.Thread(target=self.server.shutdown, daemon=True).start()
                return
            if path == "/capi":
                self._drain_body()
                return self._json(200, {"ok": True})
            self._drain_body()
            self.send_error(404)
        finally:
            if not self._body_drained:
                self._drain_body()


class Server(ThreadingHTTPServer):
    def handle_error(self, request, client_address):
        log.exception('[http] Request failed from %s', client_address)


def start_side_servers(html5_local=False, native_port=49119) -> None:
    from bangbang.network.policy import start_policy_servers
    from bangbang.network.sixcube_server import start_sixcube

    if html5_local:
        from bangbang.network import sixcube_server
        from bangbang.network import ws_bridge as html5_bridge
        sixcube_server.LISTEN_PORT = native_port
        html5_bridge.TCP_DESTINATION = ("127.0.0.1", native_port)
        start_sixcube(bind="127.0.0.1")
    else:
        start_policy_servers()
        start_sixcube()


def start_https(bind: str, port: int) -> None:
    import ssl

    cert = DATA / "certs" / "cert.pem"
    key = DATA / "certs" / "key.pem"
    if not cert.exists() or not key.exists():
        log.warning("[https] missing certs, skip")
        return
    httpd = Server((bind, port), Handler)
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.load_cert_chain(str(cert), str(key))
    httpd.socket = ctx.wrap_socket(httpd.socket, server_side=True)
    log.info(f"[https] https://{bind}:{port}/")
    threading.Thread(target=httpd.serve_forever, daemon=True).start()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--html5-local", action="store_true", help="HTML5 loopback only; no Flash policy or HTTPS services")
    parser.add_argument("--native-port", type=int, default=49119)
    parser.add_argument("--port", type=int, default=18083)
    parser.add_argument("--https-port", type=int, default=18443)
    parser.add_argument("--bind", default="0.0.0.0")
    parser.add_argument('--enable-admin-buff', action='store_true',
                        help='Explicitly enable loopback-only gift-mail admin; never grants on startup')
    parser.add_argument('--enable-tank-studio', action='store_true',
                        help='Explicitly enable loopback-only developer Tank Studio at /dev/tank-studio/')
    parser.add_argument('--admin-key-file', type=Path,
                        help='Private key file outside www; contents are never printed or logged')
    parser.add_argument("--auto-login-user", default="",
                        help="Auto-login local account when no session cookie is present")
    parser.add_argument("--require-access-key", action="store_true",
                        help="Require a 1:1 Access Key for account creation and every login (also BB_REQUIRE_ACCESS_KEY=1)")
    parser.add_argument("--trust-proxy", action="store_true",
                        help="Trust loopback X-Real-IP / X-Forwarded-For headers from local reverse proxy (also BB_TRUST_PROXY=1)")
    parser.add_argument("--log-level", choices=LEVELS, default="WARNING", type=str.upper,
                        help="WARNING by default; DEBUG also records raw TCP packets")
    args = parser.parse_args()
    if args.admin_key_file and not args.enable_admin_buff:
        parser.error('--admin-key-file requires --enable-admin-buff')
    global AUTO_LOGIN_USER, HTML5_LOCAL_MODE, REQUIRE_ACCESS_KEY, TRUST_PROXY
    global _SERVER_STARTED_AT, _HTTP_PORT, _NATIVE_PORT
    REQUIRE_ACCESS_KEY = bool(args.require_access_key or os.environ.get("BB_REQUIRE_ACCESS_KEY") == "1")
    TRUST_PROXY = bool(args.trust_proxy or os.environ.get("BB_TRUST_PROXY") == "1")
    STORE.require_access_key = REQUIRE_ACCESS_KEY
    AUTO_LOGIN_USER = None if REQUIRE_ACCESS_KEY else ((args.auto_login_user or "").strip() or None)
    HTML5_LOCAL_MODE = bool(args.html5_local)
    _SERVER_STARTED_AT = time.time()
    _HTTP_PORT = int(args.port)
    _NATIVE_PORT = int(args.native_port)
    configure(args.log_level)
    initialize_acceleration()
    DATA.mkdir(parents=True, exist_ok=True)
    initialize()
    from bangbang.services import server_telemetry
    server_telemetry.initialize()
    if REQUIRE_ACCESS_KEY:
        from bangbang.services import access_keys
        access_keys.initialize()
        print('[auth] Access-key gate enabled (1 key = 1 account, session cookies)')
    from bangbang.services import character_service as characters
    characters.initialize()
    from bangbang.services import guild_service as guilds
    guilds.initialize()
    from bangbang.services import mail_service as offline_mail
    offline_mail.initialize()
    from bangbang.services import world_boss_service as world_boss_store
    world_boss_store.initialize()
    if args.enable_admin_buff:
        key_path = admin_buff.enable(args.admin_key_file)
        print('[admin] Local gift-mail admin: http://127.0.0.1:' + str(args.port) + '/admin/buff/')
        print('[admin] Operator key file (open locally, never share): ' + str(key_path))
    if args.enable_tank_studio:
        from bangbang.services import tank_studio
        tank_studio.set_cli_enabled(True)
        print('[dev] Tank Studio enabled (loopback-only): http://127.0.0.1:' + str(args.port) + '/dev/tank-studio/')
    start_side_servers(args.html5_local, args.native_port)
    if not args.html5_local:
        start_https(args.bind, args.https_port)

    Server.allow_reuse_address = True
    for attempt in range(5):
        try:
            httpd = Server((args.bind, args.port), Handler)
            break
        except OSError as e:
            log.warning(f"[http] bind attempt {attempt+1} failed: {e}, retrying...")
            time.sleep(1)
    else:
        log.error(f"[http] ERROR: Could not bind port {args.port}!")
        return

    telemetry_stop = threading.Event()

    def _telemetry_loop() -> None:
        while True:
            try:
                snap = _telemetry_snapshot()
                server_telemetry.record_player_sample(
                    snap["online_count"],
                    snap["in_battle_count"],
                    0,
                    path=getattr(STORE, "path", None),
                )
            except Exception:
                pass
            if telemetry_stop.wait(30.0):
                break

    threading.Thread(target=_telemetry_loop, name="bb-telemetry", daemon=True).start()

    log.info(f"[http] http://{args.bind}:{args.port}/  client_dist={CLIENT_DIST_DIR} assets={ASSETS_DIR}")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        log.info("[http] stop")
    finally:
        telemetry_stop.set()
        try:
            server_telemetry.record_player_sample(0, 0, 0, path=getattr(STORE, "path", None))
        except Exception:
            pass
        httpd.server_close()
        from bangbang.persistence.async_checkpoint import writer as _ckpt_writer
        from bangbang.persistence.storage import close_cached_connections
        _ckpt_writer.close(5.0)
        close_cached_connections()


if __name__ == "__main__":
    main()
