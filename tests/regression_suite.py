"""Automated Regression & Verification Suite for BangBang.

Runs strictly against isolated temporary copies of data/bangbang.sqlite3,
never mutating the live database or game assets.

Modes:
  --mode batch   : Fast verification (CLI check, C++, static graphs, golden combat)
  --mode verify  : Full verification (all static + Vite build + live HTTP/WS/E2E)
"""
from __future__ import annotations

import argparse
import ast
import base64
from collections import defaultdict
import copy
import gzip
import hashlib
import http.client
import importlib
import json
import os
from pathlib import Path
import random
import re
import shutil
import socket
import sqlite3
import struct
import subprocess
import sys
import tempfile
import threading
import time

ROOT = Path(__file__).resolve().parents[1]
SERVER_DIR = ROOT / "server"
CLIENT_DIR = ROOT / "client"
CLIENT_SRC = CLIENT_DIR / "src"
CLIENT_DIST = CLIENT_DIR / "dist"
ASSETS_HTML5 = ROOT / "assets" / "html5"
ASSETS_REZ = ROOT / "assets" / "rez"
PYTHON_EXE = ROOT / "runtime" / "python" / "python.exe"
TMP_DIR = Path(tempfile.gettempdir()) / "bangbang_tests"
TMP_DIR.mkdir(parents=True, exist_ok=True)


def _ensure_sys_path():
    s = str(SERVER_DIR)
    if s not in sys.path:
        sys.path.insert(0, s)


def _import_any(*candidates):
    last_err = None
    for mod_name in candidates:
        try:
            return importlib.import_module(mod_name)
        except ModuleNotFoundError as exc:
            last_err = exc
    raise last_err


def _fresh_test_db(tag="bb_reg_test"):
    src = ROOT / "data" / "bangbang.sqlite3"
    dst = TMP_DIR / f"{tag}.sqlite3"
    for ext in ("", "-wal", "-shm", "-journal"):
        p = Path(str(dst) + ext)
        if p.exists():
            p.unlink()
    shutil.copy2(src, dst)
    os.environ["BB_DATABASE"] = str(dst)
    storage_mod = _import_any("bangbang.persistence.storage", "storage")
    storage_mod._resolved_database.cache_clear()
    storage_import_mod = _import_any("bangbang.persistence.storage_import", "storage_import")
    storage_import_mod.initialize()
    return dst


def _frame(mid: int, body: bytes = b"") -> bytes:
    return struct.pack("<HHI", 8 + len(body), mid, 0) + body


def _pstr(text: str) -> bytes:
    raw = text.encode("utf-8")
    return struct.pack("<H", len(raw)) + raw


def _parse_frames(buf: bytearray, handshake_done_box=None):
    if handshake_done_box is not None and not handshake_done_box[0]:
        if len(buf) < 2:
            return []
        if buf[:2] != b"\x00\x00":
            raise ValueError(f"Expected 00 00 Sixcube handshake, got {bytes(buf[:2])!r}")
        del buf[:2]
        handshake_done_box[0] = True
    out = []
    while len(buf) >= 8:
        size, mid, _ = struct.unpack_from("<HHI", buf, 0)
        if size < 8 or size > 65535:
            raise ValueError(f"Invalid frame size {size} for mid {mid}")
        if len(buf) < size:
            break
        body = bytes(buf[8:size])
        del buf[:size]
        out.append((mid, body))
    return out


def check_portable_launcher():
    py = PYTHON_EXE if PYTHON_EXE.is_file() else Path(sys.executable)
    proc = subprocess.run(
        [str(py), str(SERVER_DIR / "portable_launcher.py"), "--check"],
        cwd=str(ROOT),
        capture_output=True,
        text=True,
        timeout=30,
    )
    if proc.returncode != 0:
        raise AssertionError(f"portable_launcher --check failed ({proc.returncode}): {proc.stdout}\n{proc.stderr}")
    return {"returncode": proc.returncode, "output": proc.stdout.strip()}


def check_cpp_acceleration():
    _ensure_sys_path()
    cpp = _import_any("bangbang.native.accel", "cpp_backend")
    status = cpp.initialize()
    assert status.get("active") == "cpp", f"C++ backend not active: {status}"
    assert status.get("checkpoint") == "cpp", f"C++ checkpoint not active: {status}"
    assert status.get("abi_version") == 1, f"Unexpected C++ ABI: {status}"
    assert status.get("startup_self_test") == "passed", f"Self test failed: {status}"

    shim = importlib.import_module("cpp_backend")
    shim_st = shim.initialize()
    assert shim_st.get("active") == "cpp", f"cpp_backend shim failed: {shim_st}"

    return {
        "abi": status["abi_version"],
        "geometry": status.get("active"),
        "checkpoint": status.get("checkpoint"),
        "startup_self_test": status.get("startup_self_test"),
        "shim_ok": True,
    }


def _setup_seeded_arena(map_id: int, allies: int, enemies: int, bot_ai: str, seed: int):
    storage_mod = _import_any("bangbang.persistence.storage", "storage")
    bot_setup_mod = _import_any("bangbang.services.bot_setup_service", "bot_setup")
    battle_runtime_mod = _import_any("bangbang.engine.battle_runtime", "battle_runtime")

    with storage_mod.for_profile(30000791):
        with storage_mod.connection() as db:
            state, _ = storage_mod.load_world()
            state["game_token"] = 123456
            setup = {
                "mode": "pk_robo" if map_id == 19 else "pk_cow",
                "allies": [5] * allies,
                "enemies": [5] * enemies,
                "quanvu_execute_hint": False,
                "bot_ai": bot_ai,
                "bot_ai_allies": bot_ai,
                "bot_ai_enemies": bot_ai,
                "bot_guild": True,
                "bot_crystals": True,
                "bot_military": True,
            }
            state["room"] = {
                "room_id": 1001,
                "map_id": map_id,
                "mode": 3,
                "room_type": 1,
                "name": "GoldenTest",
                "max_num": 10,
                "min_num": 2,
                "ob_num": 0,
                "state": 1,
            }
            rng = random.Random(seed)
            bot_setup_mod.configure_room(state, db, setup=setup, rng=rng)
            state["battle"] = {
                "scene_id": 99001,
                "map_id": map_id,
                "mode": 3,
                "room_type": 1,
                "entered": True,
                "loaded": 100,
                "entered_at": 1000,
            }
            now_box = [10000]
            arena = battle_runtime_mod.BattleArena(
                state,
                clock=lambda: now_box[0],
                rng=random.Random(seed + 17),
                bot_attacks=True,
            )
            return state, arena, now_box


def _hash_packets(packets) -> str:
    h = hashlib.sha256()
    for mid, body in packets:
        h.update(struct.pack("<II", mid, len(body)))
        h.update(body)
    return h.hexdigest()


def run_golden_combat_suite():
    _ensure_sys_path()
    _fresh_test_db("bb_golden_db")
    bp_mod = _import_any("bangbang.persistence.battle_persistence", "battle_persistence")

    scenarios = [
        ("1v1_legacy", 19, 0, 1, "legacy", 42),
        ("5v5_legacy", 19, 4, 5, "legacy", 101),
        ("5v5_elite", 19, 4, 5, "elite_v1", 202),
    ]
    results = {}
    for name, map_id, allies, enemies, bot_ai, seed in scenarios:
        state, arena, now_box = _setup_seeded_arena(map_id, allies, enemies, bot_ai, seed)
        all_packets = []
        for step in range(80):
            now_box[0] += 50
            pkts = arena.tick(now_box[0])
            all_packets.extend(pkts)
            if step == 5:
                px, py = (round(v) for v in arena.player.position_at(now_box[0]))
                all_packets.extend(arena.handle(501, struct.pack("<HHBI", max(0, px), max(0, py), 2, 99001)))
            elif step == 15:
                px, py = (round(v) for v in arena.player.position_at(now_box[0]))
                ex, ey = (round(v) for v in arena.bot.position_at(now_box[0]))
                all_packets.extend(arena.handle(510, struct.pack("<Ihhhh", 99001, px, py, ex, ey)))
            elif step == 25:
                ex, ey = (round(v) for v in arena.bot.position_at(now_box[0]))
                all_packets.extend(arena.handle(503, struct.pack("<IIBhh", 99001, arena.bot.id, 1, ex, ey)))
            elif step == 40:
                ex, ey = (round(v) for v in arena.bot.position_at(now_box[0]))
                all_packets.extend(arena.handle(503, struct.pack("<IIBhh", 99001, arena.bot.id, 10, ex, ey)))
            elif step == 55:
                ex, ey = (round(v) for v in arena.bot.position_at(now_box[0]))
                all_packets.extend(arena.handle(503, struct.pack("<IIBhh", 99001, arena.bot.id, 2, ex, ey)))

        dump_text = bp_mod.dump_arena(arena, now_box[0])
        dump_obj = json.loads(dump_text)
        restored_arena = bp_mod.restore_arena(copy.deepcopy(state), dump_text, clock=lambda: now_box[0])
        post_packets = []
        for _ in range(20):
            now_box[0] += 50
            post_packets.extend(restored_arena.tick(now_box[0]))

        results[name] = {
            "pre_packet_count": len(all_packets),
            "pre_packets_sha256": _hash_packets(all_packets),
            "checkpoint_nodes": len(dump_obj.get("nodes", [])),
            "checkpoint_sha256": hashlib.sha256(dump_text.encode("utf-8")).hexdigest(),
            "post_packet_count": len(post_packets),
            "post_packets_sha256": _hash_packets(post_packets),
        }
    return results


class MiniWS:
    def __init__(self, host: str, port: int, path: str, cookie: str, origin: str):
        self.sock = socket.create_connection((host, port), timeout=10.0)
        key = base64.b64encode(os.urandom(16)).decode("ascii")
        req = (
            f"GET {path} HTTP/1.1\r\n"
            f"Host: {host}:{port}\r\n"
            f"Origin: {origin}\r\n"
            f"Upgrade: websocket\r\n"
            f"Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {key}\r\n"
            f"Sec-WebSocket-Version: 13\r\n"
            f"Cookie: bb_web_session={cookie}\r\n"
            "\r\n"
        )
        self.sock.sendall(req.encode("ascii"))
        buf = b""
        while b"\r\n\r\n" not in buf:
            chunk = self.sock.recv(4096)
            if not chunk:
                raise EOFError("WS handshake failed")
            buf += chunk
        header, rest = buf.split(b"\r\n\r\n", 1)
        first_line = header.decode("latin1").splitlines()[0]
        if "101" not in first_line:
            raise AssertionError(f"WS upgrade rejected: {first_line}\n{header.decode('latin1')}")
        self._raw = bytearray(rest)
        self._frames = bytearray()
        self._handshake_done = [False]

    def _recv_exact(self, n: int) -> bytes:
        while len(self._raw) < n:
            chunk = self.sock.recv(65536)
            if not chunk:
                raise EOFError("WS closed")
            self._raw.extend(chunk)
        out = bytes(self._raw[:n])
        del self._raw[:n]
        return out

    def send_binary(self, data: bytes):
        mask = os.urandom(4)
        n = len(data)
        if n < 126:
            hdr = bytes((0x82, 0x80 | n))
        elif n <= 65535:
            hdr = bytes((0x82, 0xFE)) + struct.pack("!H", n)
        else:
            hdr = bytes((0x82, 0xFF)) + struct.pack("!Q", n)
        masked = bytes(b ^ mask[i & 3] for i, b in enumerate(data))
        self.sock.sendall(hdr + mask + masked)

    def read_ws_frame(self, timeout=5.0):
        self.sock.settimeout(timeout)
        while True:
            b1, b2 = self._recv_exact(2)
            opcode = b1 & 0x0F
            n = b2 & 0x7F
            if n == 126:
                n, = struct.unpack("!H", self._recv_exact(2))
            elif n == 127:
                n, = struct.unpack("!Q", self._recv_exact(8))
            payload = self._recv_exact(n)
            if opcode == 9:
                mask = os.urandom(4)
                masked = bytes(b ^ mask[i & 3] for i, b in enumerate(payload))
                self.sock.sendall(bytes((0x8A, 0x80 | len(payload))) + mask + masked)
                continue
            if opcode == 8:
                raise EOFError("WS close frame")
            return payload

    def read_sixcube_until(self, target_mids, timeout=6.0):
        deadline = time.monotonic() + timeout
        received = []
        targets = set(target_mids) if isinstance(target_mids, (set, list, tuple)) else {target_mids}
        while time.monotonic() < deadline:
            for item in _parse_frames(self._frames, self._handshake_done):
                received.append(item)
            if any(mid in targets for mid, _ in received):
                return received
            rem = max(0.05, deadline - time.monotonic())
            self._frames.extend(self.read_ws_frame(timeout=rem))
        raise TimeoutError(f"Timed out waiting for {targets}; saw {[m for m, _ in received]}")

    def drain_sixcube(self, duration=0.25):
        end = time.monotonic() + duration
        out = []
        while time.monotonic() < end:
            try:
                self._frames.extend(self.read_ws_frame(timeout=0.05))
                out.extend(_parse_frames(self._frames, self._handshake_done))
            except (TimeoutError, socket.timeout):
                pass
        return out

    def close(self):
        try:
            self.sock.close()
        except Exception:
            pass


def _free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _http_req(host, port, method, path, body=None, cookie=None, headers=None):
    conn = http.client.HTTPConnection(host, port, timeout=10.0)
    hdrs = {"Connection": "close"}
    if cookie:
        hdrs["Cookie"] = f"bb_web_session={cookie}"
    if headers:
        hdrs.update(headers)
    if body is not None:
        raw = json.dumps(body).encode("utf-8")
        hdrs["Content-Type"] = "application/json"
    else:
        raw = None
    conn.request(method, path, body=raw, headers=hdrs)
    resp = conn.getresponse()
    data = resp.read()
    set_cookie = resp.getheader("Set-Cookie") or ""
    resp_hdrs = {k.lower(): v for k, v in resp.getheaders()}
    conn.close()
    return resp.status, data, set_cookie, resp_hdrs


def _verify_multiplayer_service():
    rooms_mod = _import_any("bangbang.services.room_service", "multiplayer_rooms")
    battle_mod = _import_any("bangbang.services.multiplayer_battle", "multiplayer_battle")
    hub = rooms_mod.RoomHub()
    svc = battle_mod.BattleService()

    def make_state(pid, name, camp):
        return {
            "char_id": pid, "char_uuid": f"u{pid}", "name": name, "level": 30, "sex": 1,
            "vip_level": 0, "avatar": 0, "decorate_id": 0, "military_star": 0,
            "elo": 1000, "elo_section": 1, "pre_elo_section": 1, "booster_attack": 0,
            "tank_id": 10000019, "tank_level": 5, "tank_strength": 0, "tank_ext": 0,
            "halo_id": 0, "skin_frame_type": 0, "room": {"camp": camp}, "battle": None,
        }

    s1, s2 = make_state(910001, "MP1", 1), make_state(910002, "MP2", 2)
    p1_pub = {"name": "MP1", "level": 30, "avatar_id": 0, "tank_id": 10000019, "tank_level": 5, "external_id": 0}
    p2_pub = {"name": "MP2", "level": 30, "avatar_id": 0, "tank_id": 10000003, "tank_level": 5, "external_id": 0}
    g1 = hub.register(910001, p1_pub, {"state": s1, "player_brief": b"1" * 45, "other_brief": b"1" * 50})
    g2 = hub.register(910002, p2_pub, {"state": s2, "player_brief": b"2" * 45, "other_brief": b"2" * 50})
    created = hub.create(910001, g1, {"mode": 3, "map_id": 19, "name": "RegShared"})
    code = created["code"]
    hub.join(910002, g2, code, camp=2)
    hub.command(910002, g2, {"v": 1, "request_id": "r-p2", "action": "ready", "ready": True})
    hub.command(910001, g1, {"v": 1, "request_id": "r-p1", "action": "ready", "ready": True})
    hub.begin_selection(910001, g1)
    hub.lock(910001, g1)
    hub.lock(910002, g2)
    claims = hub.claim_selection_starts()
    assert len(claims) == 1, f"Expected 1 claimed room start, got {claims}"
    room_id = claims[0]["room_id"]
    claim_id = claims[0]["claim_id"]
    room_data = hub.start_battle(room_id, claim_id)
    assert room_data is not None

    human_states = {910001: s1, 910002: s2}
    s1["multiplayer_object_id"] = 1
    s2["multiplayer_object_id"] = 2
    scene_id = int(room_data.get("scene_id") or room_id)
    room_cfg = dict(room_data["config"])
    room_cfg.update(owner_id=910001, scene_id=scene_id, members=room_data["members"])
    try:
        svc.start(room_id, room_cfg, human_states, [])
        svc.entry(910001)
        pk2 = svc.entry(910002)
        assert len(pk2) > 0, "Expected entry barrier packets for last player"
        svc.handle(910001, 501, struct.pack("<HHBI", 300, 300, 2, scene_id))
        svc.disconnect(910002)
        assert svc.bind(910002, s2) is True, "Multiplayer reconnect bind failed"
        svc.leave(910001, forfeit=True)
        svc.leave(910002, forfeit=True)
    finally:
        svc._closed.set()
        hub.unregister(910001, g1)
        hub.unregister(910002, g2)
    return True


def run_live_e2e():
    _ensure_sys_path()
    db_path = _fresh_test_db("bb_e2e_db")

    app_mod = _import_any("bangbang.network.http_server", "app")
    sixcube_mod = _import_any("bangbang.network.sixcube_server", "sixcube_server")
    bridge_mod = _import_any("bangbang.network.ws_bridge", "html5_bridge")
    auth_mod = _import_any("bangbang.services.auth_service", "auth_store")
    chars_mod = _import_any("bangbang.services.character_service", "characters")
    guilds_mod = _import_any("bangbang.services.guild_service", "guilds")
    mail_mod = _import_any("bangbang.services.mail_service", "offline_mail")
    wb_mod = _import_any("bangbang.services.world_boss_service", "world_boss_store")
    storage_import_mod = _import_any("bangbang.persistence.storage_import", "storage_import")
    accel_mod = _import_any("bangbang.native.accel", "cpp_backend")

    app_mod.DATA = db_path.parent
    app_mod.STORE = auth_mod.Store(db_path)
    accel_mod.initialize()
    storage_import_mod.initialize()
    chars_mod.initialize()
    guilds_mod.initialize()
    mail_mod.initialize()
    wb_mod.initialize()

    native_port = _free_port()
    http_port = _free_port()

    sixcube_mod.LISTEN_PORT = native_port
    bridge_mod.TCP_DESTINATION = ("127.0.0.1", native_port)

    ready_evt = threading.Event()
    t_six = threading.Thread(target=sixcube_mod._serve, kwargs={"bind": "127.0.0.1", "ready": ready_evt}, daemon=True)
    t_six.start()
    assert ready_evt.wait(timeout=10.0), "Sixcube server did not become ready"

    app_mod.Server.allow_reuse_address = True
    httpd = app_mod.Server(("127.0.0.1", http_port), app_mod.Handler)
    t_http = threading.Thread(target=httpd.serve_forever, daemon=True)
    t_http.start()

    origin = f"http://127.0.0.1:{http_port}"
    try:
        # A. Vite production HTML, bundles, catalogs, /rez/, /admin/buff/, gzip + ETag 304, path isolation
        st, body, _, _ = _http_req("127.0.0.1", http_port, "GET", "/html5/")
        assert st == 200, f"/html5/ returned {st}"
        html = body.decode("utf-8")
        assert '<script type="importmap"' not in html, "Legacy importmap should not exist in built client/dist/index.html"

        bundle_refs = sorted(set(re.findall(r'(?:href|src)="(\./bundles/[^"]+)"', html)))
        assert bundle_refs, "Expected Vite ./bundles/... references in built index.html"
        checked_urls = 0
        for rel in bundle_refs:
            url_path = f"/html5/{rel.lstrip('./')}"
            bst, bdata, _, bhdrs = _http_req("127.0.0.1", http_port, "GET", url_path)
            assert bst == 200 and len(bdata) > 0, f"GET {url_path} -> {bst}"
            assert "immutable" in bhdrs.get("cache-control", ""), f"Expected immutable Cache-Control on {url_path}"
            checked_urls += 1

        # Verify all emitted bundle files & catalogs & rez/admin routes
        for bfile in sorted((CLIENT_DIST / "bundles").iterdir()):
            url_path = f"/html5/bundles/{bfile.name}"
            bst, _, _, _ = _http_req("127.0.0.1", http_port, "GET", url_path)
            assert bst == 200, f"GET {url_path} -> {bst}"
            checked_urls += 1

        for extra_url in (
            "/html5/vendor_m82/ruffle-0.7.1/ruffle.js",
            "/html5/m82_audio_catalog.json",
            "/html5/tank_catalog.json",
            "/rez/zh_CN/sound/ui/very_happy.mp3",
            "/admin/buff/",
            "/health",
        ):
            est, _, _, _ = _http_req("127.0.0.1", http_port, "GET", extra_url)
            assert est == 200, f"GET {extra_url} -> {est}"
            checked_urls += 1

        # Verify .json.gz sidecar byte parity + ETag 304
        gst, gz_body, _, ghdrs = _http_req(
            "127.0.0.1", http_port, "GET", "/html5/m6_asset_catalog.json",
            headers={"Accept-Encoding": "gzip"},
        )
        assert gst == 200 and ghdrs.get("content-encoding") == "gzip", f"Expected gzip response, got {gst} {ghdrs}"
        raw_disk = (ASSETS_HTML5 / "m6_asset_catalog.json").read_bytes()
        assert gzip.decompress(gz_body) == raw_disk, "Decompressed m6_asset_catalog.json mismatch"
        etag = ghdrs.get("etag")
        assert etag, "Missing ETag header"
        nst, _, _, _ = _http_req(
            "127.0.0.1", http_port, "GET", "/html5/m6_asset_catalog.json",
            headers={"If-None-Match": etag},
        )
        assert nst == 304, f"Expected 304 Not Modified for ETag match, got {nst}"

        # Security check: server/data/root paths must never be exposed
        for forbidden in ("/server/app.py", "/data/bangbang.sqlite3", "/html5/../server/app.py", "/README.md"):
            fst, _, _, _ = _http_req("127.0.0.1", http_port, "GET", forbidden)
            assert fst == 404, f"Expected 404 for {forbidden}, got {fst}"

        # B. Auth & Session Restore & Logout
        st, reg_raw, sc, _ = _http_req("127.0.0.1", http_port, "POST", "/api/login", {"username": "m6_smoke_u1", "password": "secret123"})
        reg = json.loads(reg_raw)
        assert st == 200 and reg.get("success") and "bb_web_session=" in sc, f"Login failed: {reg}"
        cookie = sc.split("bb_web_session=", 1)[1].split(";", 1)[0]

        st, ses_raw, _, _ = _http_req("127.0.0.1", http_port, "POST", "/api/session", {}, cookie=cookie)
        ses = json.loads(ses_raw)
        assert ses.get("success") and ses.get("username") == "m6_smoke_u1", f"Session restore failed: {ses}"
        login_token = ses["loginToken"]

        # C. AUTH WebSocket
        ws_auth = MiniWS("127.0.0.1", http_port, "/html5/ws?role=AUTH", cookie, origin)
        ws_auth.send_binary(_frame(52, struct.pack("<III", 3, 18, 0) + _pstr("curVersion")))
        ws_auth.read_sixcube_until({903})
        w51 = struct.pack("<B", 0) + _pstr("m6_smoke_u1") + _pstr(login_token) + (_pstr("") * 6) + struct.pack("<I", 0)
        ws_auth.send_binary(_frame(51, w51))
        pkts = ws_auth.read_sixcube_until({901, 906})
        s901_body = next(b for m, b in pkts if m == 901)
        session_key, _, _, account_id = struct.unpack_from("<IIII", s901_body)
        ws_auth.close()

        # D. GATE WebSocket: Bind -> Enter -> Lobby -> Room -> Tank Select -> Battle -> Reconnect -> Exit
        ws_gate = MiniWS("127.0.0.1", http_port, "/html5/ws?role=GATE", cookie, origin)
        ws_gate.send_binary(_frame(52, struct.pack("<III", 3, 18, 0) + _pstr("1.0.1.8480")))
        ws_gate.read_sixcube_until({903})
        ws_gate.send_binary(_frame(54, struct.pack("<II", session_key, account_id)))
        pkts = ws_gate.read_sixcube_until({1008})
        s1008_body = next(b for m, b in pkts if m == 1008)
        strlen, = struct.unpack_from("<H", s1008_body, 0)
        char_uuid = s1008_body[2:2 + strlen].decode("utf-8")

        ws_gate.send_binary(_frame(56, _pstr(char_uuid) + _pstr("") + struct.pack("<I", 0) + _pstr("") + struct.pack("<h", 0)))
        ws_gate.read_sixcube_until({1016})
        ws_gate.send_binary(_frame(72, struct.pack("<BBii", 0, 0, 0, 0)))
        ws_gate.read_sixcube_until({1150})
        ws_gate.send_binary(_frame(165, struct.pack("<I", 0)))
        ws_gate.read_sixcube_until({1045, 1350, 1800, 1724, 1503})
        ws_gate.drain_sixcube(0.15)

        st, _, _, _ = _http_req("127.0.0.1", http_port, "POST", "/api/bots/save",
                                {"mode": "pk_robo", "allies": [], "enemies": [3], "quanvu_execute_hint": False,
                                 "bot_ai": "legacy", "bot_ai_allies": "legacy", "bot_ai_enemies": "legacy",
                                 "bot_guild": False, "bot_crystals": False, "bot_military": False},
                                cookie=cookie)
        assert st == 200, f"/api/bots/save failed: {st}"

        ws_gate.send_binary(_frame(600, struct.pack("<BBII", 1, 3, 19, 0) + _pstr("RegRoom") + struct.pack("<I", 0)))
        pkts = ws_gate.read_sixcube_until({1700})
        assert any(m == 1700 for m, _ in pkts), "Room create failed"

        ws_gate.send_binary(_frame(602, struct.pack("<BI", 2, 0)))
        ws_gate.send_binary(_frame(610, struct.pack("<B", 2)))
        pkts = ws_gate.read_sixcube_until({1721})
        scene_id, = struct.unpack_from("<I", next(b for m, b in pkts if m == 1721), 0)

        ws_gate.send_binary(_frame(614, struct.pack("<I", scene_id)))
        ws_gate.read_sixcube_until({1705})

        ws_gate.send_binary(_frame(552, struct.pack("<I", scene_id)))
        ws_gate.read_sixcube_until({1550})
        ws_gate.send_binary(_frame(501, struct.pack("<HHBI", 300, 300, 2, scene_id)))
        ws_gate.send_binary(_frame(503, struct.pack("<IIBhh", scene_id, 0, 1, 500, 500)))
        ws_gate.drain_sixcube(0.25)

        ws_gate.close()
        time.sleep(0.2)

        st, ses2_raw, _, _ = _http_req("127.0.0.1", http_port, "POST", "/api/session", {}, cookie=cookie)
        tok2 = json.loads(ses2_raw)["loginToken"]
        ws_a2 = MiniWS("127.0.0.1", http_port, "/html5/ws?role=AUTH", cookie, origin)
        ws_a2.send_binary(_frame(52, struct.pack("<III", 3, 18, 0) + _pstr("curVersion")))
        ws_a2.read_sixcube_until({903})
        ws_a2.send_binary(_frame(51, struct.pack("<B", 0) + _pstr("m6_smoke_u1") + _pstr(tok2) + (_pstr("") * 6) + struct.pack("<I", 0)))
        pk2 = ws_a2.read_sixcube_until({901})
        sk2, _, _, aid2 = struct.unpack_from("<IIII", next(b for m, b in pk2 if m == 901))
        ws_a2.close()

        ws_g2 = MiniWS("127.0.0.1", http_port, "/html5/ws?role=GATE", cookie, origin)
        ws_g2.send_binary(_frame(52, struct.pack("<III", 3, 18, 0) + _pstr("1.0.1.8480")))
        ws_g2.read_sixcube_until({903})
        ws_g2.send_binary(_frame(54, struct.pack("<II", sk2, aid2)))
        ws_g2.read_sixcube_until({1008})
        ws_g2.send_binary(_frame(56, _pstr(char_uuid) + _pstr("") + struct.pack("<I", 0) + _pstr("") + struct.pack("<h", 0)))
        ws_g2.read_sixcube_until({1016})
        ws_g2.send_binary(_frame(72, struct.pack("<BBii", 0, 0, 0, 0)))
        ws_g2.read_sixcube_until({1150})
        ws_g2.send_binary(_frame(165, struct.pack("<I", 0)))
        restored = ws_g2.read_sixcube_until({1705}, timeout=6.0)
        assert any(m == 1705 for m, _ in restored), "Reconnect did not restore active battle"

        ws_g2.send_binary(_frame(552, struct.pack("<I", scene_id)))
        ws_g2.read_sixcube_until({1550})
        ws_g2.send_binary(_frame(512, struct.pack("<I", scene_id)))
        ws_g2.read_sixcube_until({1017})
        ws_g2.close()

        st, _, _, _ = _http_req("127.0.0.1", http_port, "POST", "/api/logout", {}, cookie=cookie)
        assert st == 200
        st, ses3_raw, _, _ = _http_req("127.0.0.1", http_port, "POST", "/api/session", {}, cookie=cookie)
        assert json.loads(ses3_raw).get("success") is False

        # HTTP/1.1 keep-alive check: unread POST bodies must not corrupt subsequent requests on the same socket
        ka_conn = http.client.HTTPConnection("127.0.0.1", http_port, timeout=10.0)
        try:
            ka_headers = {"Content-Type": "application/json"}
            ka_conn.request("POST", "/api/session", body=b"{}", headers=ka_headers)
            r1 = ka_conn.getresponse()
            b1 = r1.read()
            assert r1.status == 200 and json.loads(b1).get("success") is False
            orig_sock = ka_conn.sock

            ka_conn.request("GET", "/html5/m81334_skins_catalog.json")
            r2 = ka_conn.getresponse()
            _ = r2.read()
            assert r2.status == 200 and ka_conn.sock is orig_sock

            ka_conn.request("POST", "/api/logout", body=b"{}", headers=ka_headers)
            r3 = ka_conn.getresponse()
            b3 = r3.read()
            assert r3.status == 200 and json.loads(b3).get("success") is True and ka_conn.sock is orig_sock

            ka_conn.request("GET", "/health")
            r4 = ka_conn.getresponse()
            b4 = r4.read()
            assert r4.status == 200 and json.loads(b4).get("ok") is True and ka_conn.sock is orig_sock
        finally:
            ka_conn.close()

        mp_ok = _verify_multiplayer_service()

        with sqlite3.connect(str(db_path)) as db:
            ic = db.execute("PRAGMA integrity_check").fetchone()[0]
            uv = db.execute("PRAGMA user_version").fetchone()[0]
            assert ic == "ok" and uv == 1, f"DB check failed: {ic}, uv={uv}"

        return {
            "checked_urls": checked_urls,
            "gzip_etag_304": True,
            "forbidden_paths_404": True,
            "auth_and_session": True,
            "http_keepalive_post_drain": True,
            "solo_room_battle_reconnect_exit": True,
            "multiplayer_hub_service": mp_ok,
            "sqlite_integrity": ic,
            "sqlite_user_version": uv,
        }
    finally:
        httpd.shutdown()
        httpd.server_close()


def _tarjan_scc(adj):
    index = 0
    indices, lowlink, stack, on_stack, sccs = {}, {}, [], set(), []

    def strongconnect(v):
        nonlocal index
        indices[v] = lowlink[v] = index
        index += 1
        stack.append(v)
        on_stack.add(v)
        for w in adj.get(v, ()):
            if w not in indices:
                strongconnect(w)
                lowlink[v] = min(lowlink[v], lowlink[w])
            elif w in on_stack:
                lowlink[v] = min(lowlink[v], indices[w])
        if lowlink[v] == indices[v]:
            comp = []
            while True:
                w = stack.pop()
                on_stack.remove(w)
                comp.append(w)
                if w == v:
                    break
            if len(comp) > 1:
                sccs.append(sorted(comp))

    sys.setrecursionlimit(max(sys.getrecursionlimit(), 5000))
    for v in list(adj):
        if v not in indices:
            strongconnect(v)
    return sccs


def audit_python_graph():
    py_files = sorted(SERVER_DIR.rglob("*.py"))
    mod_by_file = {}
    file_by_mod = {}
    for p in py_files:
        rel = p.relative_to(SERVER_DIR)
        parts = list(rel.with_suffix("").parts)
        mod = ".".join(parts[:-1] if parts[-1] == "__init__" else parts)
        mod_by_file[p] = mod
        file_by_mod[mod] = p

    top_adj = defaultdict(set)
    all_adj = defaultdict(set)
    unresolved = []

    def resolve_import(src_mod, imp_mod, level=0):
        if level > 0:
            pkg = src_mod.rsplit(".", 1)[0] if "." in src_mod else ""
            parts = pkg.split(".") if pkg else []
            if level > 1:
                parts = parts[:-(level - 1)]
            base = ".".join(parts)
            target = f"{base}.{imp_mod}" if imp_mod else base
        else:
            target = imp_mod
        return target if target in file_by_mod else None

    for p in py_files:
        src_mod = mod_by_file[p]
        src_text = p.read_text(encoding="utf-8-sig")
        tree = ast.parse(src_text, filename=str(p))
        top_nodes = set(tree.body)
        for node in ast.walk(tree):
            is_top = node in top_nodes
            if isinstance(node, ast.Import):
                for alias in node.names:
                    tgt = resolve_import(src_mod, alias.name)
                    if tgt:
                        all_adj[src_mod].add(tgt)
                        if is_top:
                            top_adj[src_mod].add(tgt)
                    elif alias.name.startswith("bangbang") or alias.name in file_by_mod:
                        unresolved.append((str(p.relative_to(ROOT)), alias.name))
            elif isinstance(node, ast.ImportFrom):
                base_mod = node.module or ""
                tgt = resolve_import(src_mod, base_mod, node.level)
                if tgt:
                    all_adj[src_mod].add(tgt)
                    if is_top:
                        top_adj[src_mod].add(tgt)
                elif base_mod.startswith("bangbang"):
                    for alias in node.names:
                        sub = f"{base_mod}.{alias.name}"
                        if sub in file_by_mod:
                            all_adj[src_mod].add(sub)
                            if is_top:
                                top_adj[src_mod].add(sub)
                        else:
                            unresolved.append((str(p.relative_to(ROOT)), sub))

    top_sccs = _tarjan_scc(top_adj)
    all_sccs = _tarjan_scc(all_adj)
    return {
        "py_file_count": len(py_files),
        "unresolved_internal": unresolved,
        "top_level_cycles": len(top_sccs),
        "top_level_cycle_details": top_sccs,
        "max_lazy_scc": max((len(c) for c in all_sccs), default=0),
    }


def audit_client_graph(run_node_check=True):
    js_files = sorted(CLIENT_SRC.rglob("*.js"))
    ts_files = sorted(CLIENT_SRC.rglob("*.ts"))
    css_files = sorted(CLIENT_SRC.rglob("*.css"))

    static_re = re.compile(r"""(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]""", re.M | re.S)
    dyn_re = re.compile(r"""import\(\s*['"]([^'"]+)['"]\s*\)""")

    adj = defaultdict(set)
    unresolved = []
    node_failures = []

    for p in js_files + ts_files:
        txt = p.read_text(encoding="utf-8-sig")
        src_rel = p.relative_to(CLIENT_SRC).as_posix()
        for pat in (static_re, dyn_re):
            for spec in pat.findall(txt):
                if spec.startswith("."):
                    clean_spec = spec.split("?", 1)[0]
                    resolved = (p.parent / clean_spec).resolve()
                    if not resolved.exists():
                        unresolved.append((src_rel, spec))
                    else:
                        adj[src_rel].add(resolved.relative_to(CLIENT_SRC).as_posix())
                else:
                    unresolved.append((src_rel, spec))

    if run_node_check and shutil.which("node"):
        for p in js_files:
            r = subprocess.run(["node", "--check", str(p)], capture_output=True, text=True)
            if r.returncode != 0:
                node_failures.append((str(p.relative_to(ROOT)), r.stderr.strip()))

    html = (CLIENT_DIR / "index.html").read_text(encoding="utf-8")
    css_hrefs = re.findall(r'<link\s+rel="stylesheet"\s+href="([^"]+)"', html)
    missing_html_refs = []
    for href in css_hrefs:
        target = (CLIENT_DIR / href.split("?", 1)[0].lstrip("./")).resolve()
        if not target.exists():
            missing_html_refs.append(href)
    entry_match = re.search(r'<script\s+type="module"\s+src="([^"]+)"', html)
    if not entry_match:
        missing_html_refs.append("missing module entrypoint")
    else:
        entry_rel = entry_match.group(1).split("?", 1)[0].lstrip("/")
        if not (CLIENT_DIR / entry_rel).is_file():
            missing_html_refs.append(entry_match.group(1))

    dist_ok = (CLIENT_DIST / "index.html").is_file() and (CLIENT_DIST / "bundles").is_dir()
    sccs = _tarjan_scc(adj)
    return {
        "js_file_count": len(js_files),
        "ts_file_count": len(ts_files),
        "css_file_count": len(css_files),
        "dist_built": dist_ok,
        "unresolved_imports": unresolved,
        "missing_html_refs": missing_html_refs,
        "node_syntax_failures": node_failures,
        "client_cycles": len(sccs),
        "client_cycle_details": sccs,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--mode", choices=("batch", "verify"), required=True)
    parser.add_argument("--skip-golden-hash", action="store_true")
    parser.add_argument("--update-golden-baseline", action="store_true")
    args = parser.parse_args()

    out = {"mode": args.mode}
    out["portable_check"] = check_portable_launcher()
    out["cpp_accel"] = check_cpp_acceleration()
    out["python_graph"] = audit_python_graph()
    out["client_graph"] = audit_client_graph(run_node_check=(args.mode != "batch"))
    out["golden_combat"] = run_golden_combat_suite()

    baseline_path = ROOT / "tests" / "golden_combat_baseline.json"
    if args.update_golden_baseline:
        baseline_path.write_text(json.dumps(out["golden_combat"], indent=2) + "\n", encoding="utf-8")
        out["golden_hash_status"] = "updated"
    elif args.skip_golden_hash:
        print("WARNING: Skipping golden-hash baseline comparison (--skip-golden-hash).", file=sys.stderr)
        out["golden_hash_status"] = "skipped"
    else:
        assert baseline_path.is_file(), f"Missing golden combat baseline: {baseline_path}"
        expected = json.loads(baseline_path.read_text(encoding="utf-8"))
        mismatches = []
        for scenario, exp_vals in expected.items():
            act_vals = out["golden_combat"].get(scenario)
            if act_vals != exp_vals:
                mismatches.append((scenario, exp_vals, act_vals))
        assert not mismatches, f"Golden combat baseline mismatch: {mismatches}"
        out["golden_hash_status"] = "matched"

    assert out["python_graph"]["top_level_cycles"] == 0, f"Top-level Python cycles: {out['python_graph']['top_level_cycle_details']}"
    assert not out["python_graph"]["unresolved_internal"], f"Unresolved Python imports: {out['python_graph']['unresolved_internal']}"
    assert not out["client_graph"]["unresolved_imports"], f"Unresolved client imports: {out['client_graph']['unresolved_imports']}"
    assert not out["client_graph"]["missing_html_refs"], f"Missing HTML refs: {out['client_graph']['missing_html_refs']}"
    assert not out["client_graph"]["node_syntax_failures"], f"Node syntax errors: {out['client_graph']['node_syntax_failures']}"
    assert out["client_graph"]["dist_built"], "Missing client/dist Vite build output"
    assert out["client_graph"]["client_cycles"] == 0, f"Client cycles found: {out['client_graph']['client_cycle_details']}"

    if args.mode == "verify":
        out["live_e2e"] = run_live_e2e()
        print("FULL REGRESSION VERIFICATION PASSED.")

    print(json.dumps({
        "portable_check": out["portable_check"]["returncode"],
        "cpp_abi": out["cpp_accel"]["abi"],
        "py_files": out["python_graph"]["py_file_count"],
        "py_top_cycles": out["python_graph"]["top_level_cycles"],
        "py_max_lazy_scc": out["python_graph"]["max_lazy_scc"],
        "js_files": out["client_graph"]["js_file_count"],
        "ts_files": out["client_graph"]["ts_file_count"],
        "css_files": out["client_graph"]["css_file_count"],
        "dist_built": out["client_graph"]["dist_built"],
        "client_cycles": out["client_graph"]["client_cycles"],
        "golden_scenarios": list(out["golden_combat"].keys()),
        "golden_hash_status": out["golden_hash_status"],
        "live_e2e": out.get("live_e2e"),
    }, indent=2))


if __name__ == "__main__":
    main()
