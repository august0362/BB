"""Regression tests for 1:1 Access-Key-gated online authentication & management."""
from __future__ import annotations

import gc
import hashlib
import http.client
import json
import os
from pathlib import Path
import secrets
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import threading
import unittest
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[1]
SERVER_DIR = ROOT / "server"
if str(SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(SERVER_DIR))

from bangbang.persistence import storage
from bangbang.services import access_keys, auth_service
from bangbang.network import admin_routes, http_server, ws_bridge


def _create_isolated_auth_db(db_path: Path) -> None:
    conn = sqlite3.connect(db_path)
    try:
        conn.execute("PRAGMA user_version = 1")
        conn.execute(
            "CREATE TABLE users (username TEXT PRIMARY KEY, salt TEXT NOT NULL, pw TEXT NOT NULL, created INTEGER NOT NULL)"
        )
        conn.execute(
            "CREATE TABLE sessions (token TEXT PRIMARY KEY, username TEXT NOT NULL REFERENCES users(username), cookie TEXT NOT NULL, exp REAL NOT NULL)"
        )
        conn.execute("CREATE INDEX sessions_cookie ON sessions(cookie)")
        conn.execute("CREATE TABLE worlds (profile_id INTEGER PRIMARY KEY, state TEXT NOT NULL, arena TEXT, updated_ms INTEGER NOT NULL DEFAULT 0)")
        conn.execute("CREATE TABLE characters (username TEXT PRIMARY KEY, profile_id INTEGER NOT NULL UNIQUE, created INTEGER NOT NULL)")
        conn.commit()
    finally:
        conn.close()


class _FakeReqHandler(SimpleNamespace):
    pass


class TestAccessKeyServiceAndAuth(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory(prefix="bb_keys_test_")
        self.db_path = Path(self.tmp.name) / "test_auth.sqlite3"
        _create_isolated_auth_db(self.db_path)
        self.prev_db_env = os.environ.get("BB_DATABASE")
        os.environ["BB_DATABASE"] = str(self.db_path)
        storage._resolved_database.cache_clear()
        access_keys.initialize(self.db_path)

    def tearDown(self) -> None:
        storage.close_cached_connections()
        gc.collect()
        if self.prev_db_env is None:
            os.environ.pop("BB_DATABASE", None)
        else:
            os.environ["BB_DATABASE"] = self.prev_db_env
        storage._resolved_database.cache_clear()
        self.tmp.cleanup()

    def test_key_generation_masks_and_hashes_only(self) -> None:
        rec = access_keys.issue_key("Minh · Test", path=self.db_path)
        raw = rec["key"]
        self.assertRegex(raw, r"^BB-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$")
        self.assertEqual(rec["key_prefix"], f"{raw[:7]}-****-****")
        self.assertEqual(access_keys.normalize_key(raw.lower().replace("-", "")), raw)

        with storage.connection(self.db_path) as db:
            row = db.execute("SELECT key_hash, key_prefix, label, bound_username, status FROM access_keys_v1 WHERE key_id=?", (rec["key_id"],)).fetchone()
        self.assertNotEqual(row["key_hash"], raw)
        self.assertEqual(row["key_hash"], access_keys.hash_key(raw))
        self.assertEqual(row["status"], "active")
        self.assertIsNone(row["bound_username"])

        listed = access_keys.list_keys(path=self.db_path)
        self.assertEqual(listed["total"], 1)
        self.assertNotIn("key", listed["rows"][0])
        self.assertNotIn("key_hash", listed["rows"][0])

    def test_1_to_1_binding_and_always_require_key_on_login(self) -> None:
        store = auth_service.Store(self.db_path, require_access_key=True)
        k1 = access_keys.issue_key("Player One", path=self.db_path)
        k2 = access_keys.issue_key("Player Two", path=self.db_path)

        # Cannot register without key or with malformed/unknown key
        self.assertFalse(store.login("alice_bb", "secret123", "")["success"])
        self.assertFalse(store.login("alice_bb", "secret123", "BB-AAAA-BBBB-CCCC")["success"])

        # Exempt local test account '1' with short password is disabled in key-gated mode
        self.assertFalse(store.login("1", "1", k1["key"])["success"])
        self.assertIsNone(store.auto_login("alice_bb"))

        # Register alice_bb with k1 -> succeeds and binds k1 1:1
        ok = store.login("alice_bb", "secret123", "  " + k1["key"].lower() + " ")
        self.assertTrue(ok["success"])

        # Returning login WITHOUT key fails
        no_key = store.login("alice_bb", "secret123", "")
        self.assertFalse(no_key["success"])

        # Returning login with ANOTHER unused key k2 fails
        wrong_key = store.login("alice_bb", "secret123", k2["key"])
        self.assertFalse(wrong_key["success"])

        # Another player cannot register using alice's already-bound key k1
        steal = store.login("bob_bb", "secret123", k1["key"])
        self.assertFalse(steal["success"])

        # Wrong password with valid bound key still fails
        bad_pw = store.login("alice_bb", "wrongpw", k1["key"])
        self.assertFalse(bad_pw["success"])

        # Valid password + exact bound key succeeds again
        ok2 = store.login("alice_bb", "secret123", k1["key"])
        self.assertTrue(ok2["success"])

    def test_revoke_and_reactivate_lifecycle(self) -> None:
        store = auth_service.Store(self.db_path, require_access_key=True)
        k1 = access_keys.issue_key("Revokable", path=self.db_path)
        login = store.login("charlie", "password99", k1["key"])
        self.assertTrue(login["success"])
        cookie = login["cookie"]

        lease = ws_bridge.SessionLease({"username": "charlie", "cookie": cookie}, store)
        self.assertTrue(lease.active(force=True))
        self.assertTrue(store.refresh_from_cookie(cookie)["success"])

        # Revoke immediately kills sessions, blocks refresh, WebSocket lease, and login
        revoked = access_keys.revoke_key(k1["key_id"], path=self.db_path)
        self.assertEqual(revoked["status"], "revoked")
        self.assertIsNone(store.refresh_from_cookie(cookie))
        self.assertFalse(lease.active(force=True))
        self.assertFalse(store.login("charlie", "password99", k1["key"])["success"])

        # Reactivate restores ability to log in with the same bound key
        reactivated = access_keys.reactivate_key(k1["key_id"], path=self.db_path)
        self.assertEqual(reactivated["status"], "active")
        self.assertTrue(store.login("charlie", "password99", k1["key"])["success"])

    def test_preexisting_user_binds_once_via_admin_or_login(self) -> None:
        # Simulate pre-existing account created in local mode before online gate
        local_store = auth_service.Store(self.db_path, require_access_key=False)
        self.assertTrue(local_store.login("legacy_user", "secret123")["success"])

        k_pre = access_keys.issue_key("Prebound", username="legacy_user", path=self.db_path)
        self.assertEqual(k_pre["bound_username"], "legacy_user")
        with self.assertRaises(ValueError):
            access_keys.issue_key("Duplicate", username="legacy_user", path=self.db_path)

        online_store = auth_service.Store(self.db_path, require_access_key=True)
        self.assertFalse(online_store.login("legacy_user", "secret123", "")["success"])
        self.assertTrue(online_store.login("legacy_user", "secret123", k_pre["key"])["success"])


class TestHttpAdminWsAndCliIntegration(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory(prefix="bb_keys_http_")
        self.db_path = Path(self.tmp.name) / "http_auth.sqlite3"
        _create_isolated_auth_db(self.db_path)

        self.prev_db_env = os.environ.get("BB_DATABASE")
        os.environ["BB_DATABASE"] = str(self.db_path)
        storage._resolved_database.cache_clear()
        access_keys.initialize(self.db_path)

        self.prev_store = http_server.STORE
        self.prev_req_key = http_server.REQUIRE_ACCESS_KEY
        self.prev_trust_proxy = http_server.TRUST_PROXY
        self.prev_auto_user = http_server.AUTO_LOGIN_USER
        self.prev_access = admin_routes._access

        self.admin_secret = secrets.token_hex(32)
        admin_key_path = Path(self.tmp.name) / "admin_buff.key"
        admin_key_path.write_text(self.admin_secret + "\n", encoding="ascii")
        admin_routes._access = admin_routes.Access(self.admin_secret)

        http_server.REQUIRE_ACCESS_KEY = True
        http_server.TRUST_PROXY = True
        http_server.AUTO_LOGIN_USER = "should_not_auto_login"
        http_server.STORE = auth_service.Store(self.db_path, require_access_key=True)
        http_server._LOGIN_LIMITER._failures.clear()

        self.httpd = http_server.Server(("127.0.0.1", 0), http_server.Handler)
        self.port = self.httpd.server_address[1]
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self) -> None:
        self.httpd.shutdown()
        self.httpd.server_close()
        self.thread.join(timeout=2)
        http_server.STORE = self.prev_store
        http_server.REQUIRE_ACCESS_KEY = self.prev_req_key
        http_server.TRUST_PROXY = self.prev_trust_proxy
        http_server.AUTO_LOGIN_USER = self.prev_auto_user
        http_server._LOGIN_LIMITER._failures.clear()
        admin_routes._access = self.prev_access
        storage.close_cached_connections()
        gc.collect()
        if self.prev_db_env is None:
            os.environ.pop("BB_DATABASE", None)
        else:
            os.environ["BB_DATABASE"] = self.prev_db_env
        storage._resolved_database.cache_clear()
        self.tmp.cleanup()

    def _req(self, method: str, path: str, body: dict | None = None, headers: dict | None = None):
        conn = http.client.HTTPConnection("127.0.0.1", self.port, timeout=5)
        try:
            hdrs = {"Connection": "close", **(headers or {})}
            raw = b""
            if body is not None:
                raw = json.dumps(body).encode("utf-8")
                hdrs.setdefault("Content-Type", "application/json")
            conn.request(method, path, body=raw if body is not None else None, headers=hdrs)
            resp = conn.getresponse()
            data = json.loads(resp.read().decode("utf-8"))
            return resp.status, dict(resp.getheaders()), data
        finally:
            conn.close()

    def test_auth_config_session_cookie_and_admin_key_routes(self) -> None:
        st, _, cfg = self._req("GET", "/api/auth_config")
        self.assertEqual(st, 200)
        self.assertTrue(cfg["requireAccessKey"])

        # /api/session refuses auto-login when REQUIRE_ACCESS_KEY is enabled
        st, _, sess = self._req("POST", "/api/session", {})
        self.assertEqual(st, 200)
        self.assertFalse(sess["success"])
        self.assertTrue(sess["requireAccessKey"])

        # Admin unlock via loopback (guard requires exact Origin on mutations)
        admin_origin = f"http://127.0.0.1:{self.port}"
        st, hdrs, unlock = self._req("POST", "/api/admin/session", {"secret": self.admin_secret}, {"Origin": admin_origin})
        self.assertEqual(st, 200)
        csrf = unlock["csrf"]
        admin_cookie = hdrs["Set-Cookie"].split(";", 1)[0]

        # Issue key via admin API
        st, _, issued = self._req(
            "POST",
            "/api/admin/access_keys/issue",
            {"label": "Lan Player"},
            {"Cookie": admin_cookie, "X-CSRF-Token": csrf, "Origin": admin_origin},
        )
        self.assertEqual(st, 200)
        raw_key = issued["key_record"]["key"]
        key_id = issued["key_record"]["key_id"]

        # Login with issued key returns a SESSION cookie (no Max-Age!)
        st, l_hdrs, login = self._req(
            "POST",
            "/api/login",
            {"username": "online_p1", "password": "pw_strong_1", "accessKey": raw_key},
            {"X-Forwarded-Proto": "https"},
        )
        self.assertEqual(st, 200)
        self.assertTrue(login["success"])
        self.assertTrue(login["requireAccessKey"])
        set_cookie = l_hdrs["Set-Cookie"]
        self.assertIn("HttpOnly", set_cookie)
        self.assertIn("Secure", set_cookie)
        self.assertNotIn("Max-Age=", set_cookie)

        # Session refresh works within the open browser session (F5 refresh)
        user_cookie = set_cookie.split(";", 1)[0]
        st, _, refreshed = self._req("POST", "/api/session", {}, {"Cookie": user_cookie})
        self.assertEqual(st, 200)
        self.assertTrue(refreshed["success"])
        self.assertEqual(refreshed["username"], "online_p1")

        # List and revoke via admin API
        st, _, listed = self._req("GET", "/api/admin/access_keys", headers={"Cookie": admin_cookie})
        self.assertEqual(st, 200)
        self.assertEqual(listed["total"], 1)
        self.assertEqual(listed["rows"][0]["bound_username"], "online_p1")

        st, _, rev = self._req(
            "POST",
            "/api/admin/access_keys/revoke",
            {"key_id": key_id},
            {"Cookie": admin_cookie, "X-CSRF-Token": csrf, "Origin": admin_origin},
        )
        self.assertEqual(st, 200)
        self.assertEqual(rev["key_record"]["status"], "revoked")

        # Existing cookie is immediately invalidated after revocation
        st, _, sess_after = self._req("POST", "/api/session", {}, {"Cookie": user_cookie})
        self.assertFalse(sess_after["success"])

    def test_login_rate_limiter_per_forwarded_ip(self) -> None:
        headers = {"X-Real-IP": "203.0.113.42"}
        for _ in range(15):
            st, _, data = self._req("POST", "/api/login", {"username": "nobody", "password": "badpassword", "accessKey": "BB-AAAA-BBBB-CCCC"}, headers)
            self.assertEqual(st, 200)
            self.assertFalse(data["success"])
        st, _, limited = self._req("POST", "/api/login", {"username": "nobody", "password": "badpassword", "accessKey": "BB-AAAA-BBBB-CCCC"}, headers)
        self.assertEqual(st, 429)
        self.assertFalse(limited["success"])

    def test_ws_same_origin_reverse_proxy_https(self) -> None:
        loopback_proxied = _FakeReqHandler(
            connection=object(),
            client_address=("127.0.0.1", 51234),
            headers={"Origin": "https://bangbang.example.com", "Host": "bangbang.example.com", "X-Forwarded-Proto": "https"},
        )
        self.assertTrue(ws_bridge._same_origin(loopback_proxied))

        spoofed_non_loopback = _FakeReqHandler(
            connection=object(),
            client_address=("198.51.100.7", 51234),
            headers={"Origin": "https://bangbang.example.com", "Host": "bangbang.example.com", "X-Forwarded-Proto": "https"},
        )
        self.assertFalse(ws_bridge._same_origin(spoofed_non_loopback))

    def test_cli_tool_issue_list_revoke(self) -> None:
        cli = ROOT / "tools" / "manage_access_keys.py"
        res = subprocess.run(
            [sys.executable, str(cli), "--database", str(self.db_path), "--json", "issue", "--label", "CLI User"],
            capture_output=True, text=True, check=True,
        )
        issued = json.loads(res.stdout)["keys"][0]
        self.assertRegex(issued["key"], r"^BB-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$")

        res_list = subprocess.run(
            [sys.executable, str(cli), "--database", str(self.db_path), "--json", "list"],
            capture_output=True, text=True, check=True,
        )
        rows = json.loads(res_list.stdout)["rows"]
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["key_id"], issued["key_id"])

        subprocess.run(
            [sys.executable, str(cli), "--database", str(self.db_path), "revoke", issued["key_id"]],
            capture_output=True, text=True, check=True,
        )
        res_list2 = subprocess.run(
            [sys.executable, str(cli), "--database", str(self.db_path), "--json", "list", "--status", "revoked"],
            capture_output=True, text=True, check=True,
        )
        self.assertEqual(len(json.loads(res_list2.stdout)["rows"]), 1)


if __name__ == "__main__":
    unittest.main()
