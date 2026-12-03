"""Comprehensive regression tests for Server Control Admin, Ban/Delete, Icons, Telemetry, and Bang Bang VIE."""
from __future__ import annotations

import gc
import http.client
import json
import os
from pathlib import Path
import secrets
import shutil
import sqlite3
import sys
import tempfile
import threading
import time
import unittest

ROOT = Path(__file__).resolve().parents[1]
SERVER_DIR = ROOT / 'server'
TOOLS_DIR = ROOT / 'tools'
for p in (str(SERVER_DIR), str(TOOLS_DIR)):
    if p not in sys.path:
        sys.path.insert(0, p)

from bangbang.network import admin_control_server, admin_routes, http_server
from bangbang.persistence import storage
from bangbang.services import (
    access_keys,
    account_lifecycle,
    admin_accounts,
    auth_service,
    character_service,
    mail_rewards,
    reward_icons,
    server_telemetry,
)


def _create_isolated_copy(dst: Path) -> Path:
    src = ROOT / 'data' / 'bangbang.sqlite3'
    conn_src = sqlite3.connect(src.as_uri() + '?mode=ro', uri=True)
    conn_dst = sqlite3.connect(dst)
    try:
        conn_src.backup(conn_dst)
    finally:
        conn_src.close()
        conn_dst.close()
    return dst


def _create_minimal_db(db_path: Path) -> None:
    conn = sqlite3.connect(db_path)
    try:
        conn.execute('PRAGMA user_version = 1')
        conn.execute('CREATE TABLE users (username TEXT PRIMARY KEY, salt TEXT NOT NULL, pw TEXT NOT NULL, created INTEGER NOT NULL)')
        conn.execute('CREATE TABLE sessions (token TEXT PRIMARY KEY, username TEXT NOT NULL REFERENCES users(username), cookie TEXT NOT NULL, exp REAL NOT NULL)')
        conn.execute('CREATE INDEX sessions_cookie ON sessions(cookie)')
        conn.execute('CREATE TABLE settings (name TEXT PRIMARY KEY, value TEXT NOT NULL)')
        conn.execute('CREATE TABLE worlds (profile_id INTEGER PRIMARY KEY, state TEXT NOT NULL, arena TEXT, updated_ms INTEGER NOT NULL DEFAULT 0)')
        conn.execute('CREATE TABLE characters (profile_id INTEGER PRIMARY KEY REFERENCES worlds(profile_id), username TEXT UNIQUE NOT NULL REFERENCES users(username))')
        conn.execute('CREATE TABLE garage (profile_id INTEGER NOT NULL REFERENCES worlds(profile_id), ordinal INTEGER NOT NULL, uuid TEXT NOT NULL, tank_id INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(profile_id,uuid))')
        conn.commit()
    finally:
        conn.close()


class TestBanDeleteAndMaintenance(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory(prefix='bb_admin_unit_')
        self.db_path = Path(self.tmp.name) / 'test.sqlite3'
        _create_minimal_db(self.db_path)
        self.prev_db = os.environ.get('BB_DATABASE')
        os.environ['BB_DATABASE'] = str(self.db_path)
        storage._resolved_database.cache_clear()
        admin_accounts.initialize()
        access_keys.initialize(self.db_path)
        server_telemetry.initialize(self.db_path)
        self.admin_key_bytes = secrets.token_bytes(32)

    def tearDown(self) -> None:
        storage.close_cached_connections()
        gc.collect()
        if self.prev_db is None:
            os.environ.pop('BB_DATABASE', None)
        else:
            os.environ['BB_DATABASE'] = self.prev_db
        storage._resolved_database.cache_clear()
        self.tmp.cleanup()

    def _run_account_op(self, intent: dict, confirmation: str | None = None) -> dict:
        prepared, digest = admin_accounts.preview(intent, self.admin_key_bytes)
        self.assertEqual(prepared['status'], 'prepared')
        body = {'intent': intent, 'preview_token': 'ok'}
        if confirmation is not None:
            body['confirmation'] = confirmation
        return admin_accounts.execute(body, self.admin_key_bytes, lambda tok, d: tok == 'ok' and d == digest)

    def test_ban_unban_and_timed_expiry(self) -> None:
        store = auth_service.Store(self.db_path)
        res = store.login('player_ban', 'pass1234')
        self.assertTrue(res['success'])

        with storage.connection(self.db_path) as db:
            listed = admin_accounts.accounts(db, self.admin_key_bytes, 'player_ban', 'active')
        self.assertEqual(listed['total'], 1)
        acct = listed['rows'][0]

        ban_res = self._run_account_op({
            'action': 'ban',
            'request_id': 'req_ban_1',
            'target': {'username': acct['username'], 'profile_id': acct['profile_id'], 'revision': acct['revision']},
            'reason': 'Hack cooldown',
            'duration_hours': 24,
        })
        self.assertTrue(ban_res['result']['account']['banned'])
        self.assertEqual(ban_res['result']['account']['status'], 'banned')

        blocked = store.login('player_ban', 'pass1234')
        self.assertFalse(blocked['success'])
        self.assertIn('Hack cooldown', blocked['message'])
        self.assertIsNone(store.session_from_cookie(res['cookie']))

        with storage.connection(self.db_path) as db:
            banned_list = admin_accounts.accounts(db, self.admin_key_bytes, '', 'banned')
        self.assertEqual(banned_list['total'], 1)
        acct_banned = banned_list['rows'][0]

        unban_res = self._run_account_op({
            'action': 'unban',
            'request_id': 'req_unban_1',
            'target': {'username': acct_banned['username'], 'profile_id': acct_banned['profile_id'], 'revision': acct_banned['revision']},
        })
        self.assertFalse(unban_res['result']['account']['banned'])
        self.assertTrue(store.login('player_ban', 'pass1234')['success'])

        # Expired timed ban no longer blocks login
        with storage.connection(self.db_path, write=True) as db:
            db.execute(
                "INSERT INTO admin_account_banned_v1 VALUES('player_ban', NULL, 1, 'Expired', ?, ?, 'req_old') "
                "ON CONFLICT(username) DO UPDATE SET banned=1, reason='Expired', expires_at=excluded.expires_at",
                (int(time.time()) - 10, int(time.time()) - 100),
            )
        self.assertTrue(store.login('player_ban', 'pass1234')['success'])

    def test_hard_delete_removes_all_data_and_advances_profile_watermark(self) -> None:
        store = auth_service.Store(self.db_path)
        self.assertTrue(store.login('doomed_user', 'secret123')['success'])
        with storage.connection(self.db_path, write=True) as db:
            db.execute("INSERT INTO worlds(profile_id, state) VALUES(55, '{\"char_id\":55,\"name\":\"Doomed\"}')")
            db.execute("INSERT INTO characters(profile_id, username) VALUES(55, 'doomed_user')")
            db.execute("INSERT INTO garage VALUES(55, 0, 'u1', 10000019, '{}')")

        with storage.connection(self.db_path) as db:
            acct = admin_accounts.accounts(db, self.admin_key_bytes, 'doomed_user', 'all')['rows'][0]

        with self.assertRaises(admin_accounts.AccountError):
            self._run_account_op({
                'action': 'hard_delete',
                'request_id': 'req_hd_bad',
                'target': {'username': acct['username'], 'profile_id': acct['profile_id'], 'revision': acct['revision']},
            }, confirmation='XOA doomed_user')

        res = self._run_account_op({
            'action': 'hard_delete',
            'request_id': 'req_hd_ok',
            'target': {'username': acct['username'], 'profile_id': acct['profile_id'], 'revision': acct['revision']},
        }, confirmation='XOA VINH VIEN doomed_user')
        self.assertTrue(res['result']['account']['hard_deleted'])

        with storage.connection(self.db_path) as db:
            self.assertIsNone(db.execute("SELECT 1 FROM users WHERE username='doomed_user'").fetchone())
            self.assertIsNone(db.execute('SELECT 1 FROM worlds WHERE profile_id=55').fetchone())
            self.assertIsNone(db.execute('SELECT 1 FROM garage WHERE profile_id=55').fetchone())
            self.assertGreaterEqual(account_lifecycle.next_profile_id(db), 56)

    def test_maintenance_mode_blocks_players_and_allows_admin(self) -> None:
        store = auth_service.Store(self.db_path)
        self.assertTrue(store.login('admin', 'admin123')['success'])
        self.assertTrue(store.login('normal_p', 'player123')['success'])

        server_telemetry.set_maintenance(True, message='Bảo trì nâng cấp', allow_admin=True, path=self.db_path)
        blocked = store.login('normal_p', 'player123')
        self.assertFalse(blocked['success'])
        self.assertTrue(blocked.get('maintenance'))
        self.assertIn('Bảo trì nâng cấp', blocked['message'])

        admin_ok = store.login('admin', 'admin123')
        self.assertTrue(admin_ok['success'])

        server_telemetry.set_maintenance(False, path=self.db_path)
        self.assertTrue(store.login('normal_p', 'player123')['success'])

    def test_bulk_account_ban_unban_delete_restore_and_hard_delete(self) -> None:
        store = auth_service.Store(self.db_path)
        for idx, uname in enumerate(('bulk_a', 'bulk_b', 'bulk_c'), start=10):
            self.assertTrue(store.login(uname, 'pass1234')['success'])
            with storage.connection(self.db_path, write=True) as db:
                db.execute("INSERT INTO worlds(profile_id, state) VALUES(?, ?)",
                           (idx, json.dumps({'char_id': idx, 'name': f'Player_{uname}'})))
                db.execute('INSERT INTO characters(profile_id, username) VALUES(?, ?)', (idx, uname))
                db.execute('INSERT INTO garage VALUES(?, 0, ?, 10000019, ?)', (idx, f'g_{idx}', '{}'))
        # Pre-ban bulk_c so bulk_preview skips it when action='ban'
        with storage.connection(self.db_path) as db:
            row_c = admin_accounts.accounts(db, self.admin_key_bytes, 'bulk_c', 'active')['rows'][0]
        self._run_account_op({
            'action': 'ban',
            'request_id': 'req_pre_ban_c',
            'target': {'username': 'bulk_c', 'profile_id': row_c['profile_id'], 'revision': row_c['revision']},
            'reason': 'Pre banned',
            'duration_hours': 0,
        })

        with storage.connection(self.db_path) as db:
            all_rows = {r['username']: r for r in admin_accounts.accounts(db, self.admin_key_bytes, 'bulk_', 'all')['rows']}

        targets = [
            {'username': u, 'profile_id': all_rows[u]['profile_id'], 'revision': all_rows[u]['revision']}
            for u in ('bulk_a', 'bulk_b', 'bulk_c')
        ]
        ban_intent = {'action': 'ban', 'request_id': 'req_bulk_ban_1', 'targets': targets, 'reason': 'Mass ban', 'duration_hours': 12}
        ban_prev, ban_digest = admin_accounts.bulk_preview(ban_intent, self.admin_key_bytes)
        self.assertEqual(ban_prev['eligible_count'], 2)
        self.assertEqual(ban_prev['skipped_count'], 1)
        ban_exec = admin_accounts.bulk_execute(
            {'intent': ban_intent, 'preview_token': 'ok'},
            self.admin_key_bytes,
            lambda tok, d: tok == 'ok' and d == ban_digest,
        )
        self.assertEqual(ban_exec['result']['succeeded'], 2)
        self.assertEqual(ban_exec['result']['skipped'], 1)
        self.assertFalse(store.login('bulk_a', 'pass1234')['success'])
        self.assertFalse(store.login('bulk_b', 'pass1234')['success'])

        # Refresh revisions and bulk unban all 3
        with storage.connection(self.db_path) as db:
            banned_rows = {r['username']: r for r in admin_accounts.accounts(db, self.admin_key_bytes, 'bulk_', 'banned')['rows']}
        unban_targets = [
            {'username': u, 'profile_id': banned_rows[u]['profile_id'], 'revision': banned_rows[u]['revision']}
            for u in ('bulk_a', 'bulk_b', 'bulk_c')
        ]
        unban_intent = {'action': 'unban', 'request_id': 'req_bulk_unban_1', 'targets': unban_targets}
        unban_prev, unban_digest = admin_accounts.bulk_preview(unban_intent, self.admin_key_bytes)
        self.assertEqual(unban_prev['eligible_count'], 3)
        unban_exec = admin_accounts.bulk_execute(
            {'intent': unban_intent, 'preview_token': 'ok'},
            self.admin_key_bytes,
            lambda tok, d: tok == 'ok' and d == unban_digest,
        )
        self.assertEqual(unban_exec['result']['succeeded'], 3)
        self.assertTrue(store.login('bulk_a', 'pass1234')['success'])

        # Refresh and bulk soft delete (requires XOA 2 TAI KHOAN) then bulk restore
        with storage.connection(self.db_path) as db:
            active_rows = {r['username']: r for r in admin_accounts.accounts(db, self.admin_key_bytes, 'bulk_', 'active')['rows']}
        del_targets = [
            {'username': u, 'profile_id': active_rows[u]['profile_id'], 'revision': active_rows[u]['revision']}
            for u in ('bulk_a', 'bulk_b')
        ]
        del_intent = {'action': 'delete', 'request_id': 'req_bulk_del_1', 'targets': del_targets}
        del_prev, del_digest = admin_accounts.bulk_preview(del_intent, self.admin_key_bytes)
        self.assertEqual(del_prev['eligible_count'], 2)
        with self.assertRaises(admin_accounts.AccountError):
            admin_accounts.bulk_execute(
                {'intent': del_intent, 'preview_token': 'ok', 'confirmation': 'XOA bulk_a'},
                self.admin_key_bytes,
                lambda tok, d: tok == 'ok' and d == del_digest,
            )
        del_exec = admin_accounts.bulk_execute(
            {'intent': del_intent, 'preview_token': 'ok', 'confirmation': 'XOA 2 TAI KHOAN'},
            self.admin_key_bytes,
            lambda tok, d: tok == 'ok' and d == del_digest,
        )
        self.assertEqual(del_exec['result']['succeeded'], 2)
        self.assertFalse(store.login('bulk_a', 'pass1234')['success'])

        with storage.connection(self.db_path) as db:
            deleted_rows = {r['username']: r for r in admin_accounts.accounts(db, self.admin_key_bytes, 'bulk_', 'deleted')['rows']}
        res_targets = [
            {'username': u, 'profile_id': deleted_rows[u]['profile_id'], 'revision': deleted_rows[u]['revision']}
            for u in ('bulk_a', 'bulk_b')
        ]
        res_intent = {'action': 'restore', 'request_id': 'req_bulk_res_1', 'targets': res_targets}
        _, res_digest = admin_accounts.bulk_preview(res_intent, self.admin_key_bytes)
        res_exec = admin_accounts.bulk_execute(
            {'intent': res_intent, 'preview_token': 'ok'},
            self.admin_key_bytes,
            lambda tok, d: tok == 'ok' and d == res_digest,
        )
        self.assertEqual(res_exec['result']['succeeded'], 2)

        # Bulk hard delete (requires XOA VINH VIEN 2 TAI KHOAN + idempotent retry returns duplicate=True)
        with storage.connection(self.db_path) as db:
            final_rows = {r['username']: r for r in admin_accounts.accounts(db, self.admin_key_bytes, 'bulk_', 'active')['rows']}
        hd_targets = [
            {'username': u, 'profile_id': final_rows[u]['profile_id'], 'revision': final_rows[u]['revision']}
            for u in ('bulk_a', 'bulk_b')
        ]
        hd_intent = {'action': 'hard_delete', 'request_id': 'req_bulk_hd_1', 'targets': hd_targets}
        _, hd_digest = admin_accounts.bulk_preview(hd_intent, self.admin_key_bytes)
        hd_exec = admin_accounts.bulk_execute(
            {'intent': hd_intent, 'preview_token': 'ok', 'confirmation': 'XOA VINH VIEN 2 TAI KHOAN'},
            self.admin_key_bytes,
            lambda tok, d: tok == 'ok' and d == hd_digest,
        )
        self.assertEqual(hd_exec['result']['succeeded'], 2)
        hd_retry = admin_accounts.bulk_execute(
            {'intent': hd_intent, 'preview_token': 'bad-expired', 'confirmation': 'XOA VINH VIEN 2 TAI KHOAN'},
            self.admin_key_bytes,
            lambda tok, d: False,
        )
        self.assertTrue(hd_retry['duplicate'])
        with storage.connection(self.db_path) as db:
            self.assertIsNone(db.execute("SELECT 1 FROM users WHERE username IN ('bulk_a','bulk_b')").fetchone())


class TestTelemetryIconsStandaloneAdminAndVIE(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory(prefix='bb_ctrl_srv_')
        self.db_path = _create_isolated_copy(Path(self.tmp.name) / 'isolated.sqlite3')
        self.admin_key = Path(self.tmp.name) / 'admin.key'
        self.prev_db = os.environ.get('BB_DATABASE')
        self.prev_state = os.environ.get('BB_STATE_DIR')
        os.environ['BB_DATABASE'] = str(self.db_path)
        os.environ['BB_STATE_DIR'] = str(Path(self.tmp.name) / 'state')
        storage._resolved_database.cache_clear()
        reward_icons.clear_cache()

        self.httpd, _ = admin_control_server.create_admin_server(
            port=0,
            database=self.db_path,
            admin_key_path=self.admin_key,
            instance='test-admin-inst',
        )
        self.port = self.httpd.server_address[1]
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()
        self.secret = self.admin_key.read_text(encoding='utf-8').strip()

    def tearDown(self) -> None:
        self.httpd.shutdown()
        self.httpd.server_close()
        self.thread.join(timeout=2)
        storage.close_cached_connections()
        gc.collect()
        if self.prev_db is None:
            os.environ.pop('BB_DATABASE', None)
        else:
            os.environ['BB_DATABASE'] = self.prev_db
        if self.prev_state is None:
            os.environ.pop('BB_STATE_DIR', None)
        else:
            os.environ['BB_STATE_DIR'] = self.prev_state
        storage._resolved_database.cache_clear()
        self.tmp.cleanup()

    def _req(self, method: str, path: str, body: dict | None = None, cookie: str = '', csrf: str = ''):
        conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=20)
        try:
            headers = {'Host': f'127.0.0.1:{self.port}', 'Connection': 'close'}
            if cookie:
                headers['Cookie'] = cookie
            if csrf:
                headers['X-CSRF-Token'] = csrf
            raw = None
            if method == 'POST':
                headers['Origin'] = f'http://127.0.0.1:{self.port}'
                headers['Content-Type'] = 'application/json'
                raw = json.dumps(body or {}).encode('utf-8')
            conn.request(method, path, body=raw, headers=headers)
            resp = conn.getresponse()
            data = resp.read()
            ctype = resp.getheader('Content-Type') or ''
            parsed = json.loads(data.decode('utf-8')) if 'application/json' in ctype else data
            return resp.status, resp.headers, parsed
        finally:
            conn.close()

    def _unlock(self) -> tuple[str, str]:
        st, hdrs, body = self._req('POST', '/api/admin/session', {'secret': self.secret})
        self.assertEqual(st, 200)
        cookie = hdrs.get('Set-Cookie').split(';', 1)[0]
        return cookie, body['csrf']

    def test_standalone_admin_serves_ui_analytics_icons_and_winrates(self) -> None:
        st, hdrs, html_bytes = self._req('GET', '/admin/buff/')
        self.assertEqual(st, 200)
        html_text = html_bytes.decode('utf-8')
        self.assertNotIn('<script>', html_text)
        self.assertIn('chart.js', html_text)
        self.assertIn("script-src 'self'", hdrs.get('Content-Security-Policy', ''))

        cookie, csrf = self._unlock()

        st_before, _, wr_before = self._req('GET', '/api/admin/analytics/winrates', cookie=cookie)
        self.assertEqual(st_before, 200)
        before_by_id = {r['tank_id']: r['games'] for r in wr_before['rows']}

        # Record sample & match stats (including a shared 2-human match to verify deduplication)
        now_sec = int(time.time())
        server_telemetry.record_player_sample(3, 1, 1, ts_ms=(now_sec - 120) * 1000, path=self.db_path)
        server_telemetry.record_player_sample(5, 2, 1, ts_ms=now_sec * 1000, path=self.db_path)
        summary = {
            'match_uuid': 'shared-uuid-1',
            'ended_at': now_sec,
            'map_id': 19,
            'ranked': True,
            'winner_camp': 1,
            'roster': [
                {'account_id': 10, 'tank_id': 10000042, 'camp': 1, 'bot': False, 'kills': 4, 'deaths': 1, 'assists': 2},
                {'account_id': 11, 'tank_id': 10000046, 'camp': 2, 'bot': False, 'kills': 1, 'deaths': 4, 'assists': 0},
            ],
        }
        with storage.connection(self.db_path, write=True) as db:
            server_telemetry.record_match_result(db, summary)
            server_telemetry.record_match_result(db, summary)  # Duplicate call must not double-count

        st, _, ov = self._req('GET', '/api/admin/overview', cookie=cookie)
        self.assertEqual(st, 200)
        self.assertEqual(ov['server']['state'], 'offline')
        self.assertGreaterEqual(ov['accounts']['all'], 1)

        st, _, players = self._req('GET', '/api/admin/analytics/players?window=3600', cookie=cookie)
        self.assertEqual(st, 200)
        self.assertEqual(players['peak'], 5)
        self.assertGreaterEqual(len(players['samples']), 2)

        st, _, wr = self._req('GET', '/api/admin/analytics/winrates', cookie=cookie)
        self.assertEqual(st, 200)
        by_id = {r['tank_id']: r for r in wr['rows']}
        self.assertEqual(by_id[10000042]['games'], before_by_id.get(10000042, 0) + 1)
        self.assertEqual(by_id[10000046]['games'], before_by_id.get(10000046, 0) + 1)
        self.assertGreater(by_id[10000042]['win_rate'], 0.0)
        self.assertTrue(by_id[10000042]['icon_url'])

        # Rewards catalog has currency + materials first with icons, and standalone admin serves the icon bytes!
        st, _, cat = self._req('GET', '/api/admin/catalog?category=all&limit=20', cookie=cookie)
        self.assertEqual(st, 200)
        self.assertEqual([r['category'] for r in cat['rows'][:3]], ['currency', 'currency', 'currency'])
        self.assertEqual(cat['rows'][3]['category'], 'material')
        icon_url = cat['rows'][0]['icon_url']
        self.assertTrue(icon_url)
        icon_st, icon_hdrs, icon_bytes = self._req('GET', icon_url)
        self.assertEqual(icon_st, 200)
        self.assertGreater(len(icon_bytes), 50)
        self.assertIn('image/', icon_hdrs.get('Content-Type', ''))

        # Toggle maintenance mode from standalone Admin while Game Server is offline
        st, _, m_on = self._req(
            'POST',
            '/api/admin/server/maintenance',
            {'enabled': True, 'message': 'OFF để cập nhật', 'allow_admin': True, 'kick_active': False},
            cookie=cookie,
            csrf=csrf,
        )
        self.assertEqual(st, 200)
        self.assertTrue(m_on['server']['maintenance']['enabled'])

    def test_http_bulk_accounts_and_bulk_mail(self) -> None:
        server_telemetry.set_maintenance(False, path=self.db_path)
        cookie, csrf = self._unlock()
        store = auth_service.Store(self.db_path)
        for uname in ('http_bulk_1', 'http_bulk_2'):
            res = store.login(uname, 'secret123')
            self.assertTrue(res['success'], f'Login failed for {uname}: {res}')
            pid = character_service.for_username(uname)
            self.assertIsInstance(pid, int)

        # Lookup recipients from API
        st, _, rec_data = self._req('GET', '/api/admin/recipients?q=http_bulk_', cookie=cookie)
        self.assertEqual(st, 200)
        self.assertEqual(len(rec_data['rows']), 2)
        recipients = [{'id': r['id'], 'name': r['name']} for r in rec_data['rows']]
        # Add one missing character ID to exercise skipped-recipient handling cleanly
        bulk_rec_payload = {
            'recipients': [*recipients, {'id': 999999, 'name': 'MissingChar'}],
            'subject': 'Quà đồng loạt',
            'body': 'Tặng Xu vàng test',
            'rewards': [{'kind': 'currency', 'id': 'cash', 'quantity': 5000}],
        }
        st, _, m_prev = self._req('POST', '/api/admin/mail/bulk_preview', bulk_rec_payload, cookie=cookie, csrf=csrf)
        self.assertEqual(st, 200)
        self.assertEqual(m_prev['eligible_count'], 2)
        self.assertEqual(m_prev['blocked_count'], 1)
        self.assertTrue(m_prev['can_send'])

        canonical_send = {
            'recipients': [{'id': r['id'], 'name': r['name']} for r in m_prev['recipients']],
            'subject': m_prev['subject'],
            'body': m_prev['body'],
            'rewards': [{'kind': rw['kind'], 'id': rw['id'], 'quantity': rw['quantity']} for rw in m_prev['rewards']],
            'request_id': 'req_http_bulk_mail_1',
            'preview_token': m_prev['preview_token'],
        }
        st, _, m_send = self._req('POST', '/api/admin/mail/bulk_send', canonical_send, cookie=cookie, csrf=csrf)
        self.assertEqual(st, 200)
        self.assertEqual(m_send['sent_count'], 2)
        self.assertEqual(m_send['skipped_count'], 1)

        # Re-sending the exact same request_id hits deterministic sub_req_id idempotency (duplicate_count=2)
        st, _, m_retry = self._req('POST', '/api/admin/mail/bulk_send', canonical_send, cookie=cookie, csrf=csrf)
        self.assertEqual(st, 200)
        self.assertEqual(m_retry['duplicate_count'], 2)
        self.assertEqual(m_retry['sent_count'], 0)

        # Bulk account ban + unban over HTTP
        st, _, acct_list = self._req('GET', '/api/admin/accounts?q=http_bulk_&status=active', cookie=cookie)
        self.assertEqual(st, 200)
        self.assertEqual(acct_list['total'], 2)
        targets = [{'username': r['username'], 'profile_id': r['profile_id'], 'revision': r['revision']} for r in acct_list['rows']]
        ban_intent = {'action': 'ban', 'request_id': 'req_http_ban_1', 'targets': targets, 'reason': 'HTTP bulk ban', 'duration_hours': 2}
        st, _, b_prev = self._req('POST', '/api/admin/accounts/bulk_preview', ban_intent, cookie=cookie, csrf=csrf)
        self.assertEqual(st, 200)
        self.assertEqual(b_prev['eligible_count'], 2)

        st, _, b_exec = self._req(
            'POST',
            '/api/admin/accounts/bulk_execute',
            {'intent': ban_intent, 'preview_token': b_prev['preview_token']},
            cookie=cookie,
            csrf=csrf,
        )
        self.assertEqual(st, 200)
        self.assertEqual(b_exec['result']['succeeded'], 2)
        self.assertFalse(store.login('http_bulk_1', 'secret123')['success'])

    def test_export_bangbang_vie_clean_db_and_fresh_player_start(self) -> None:
        import export_bangbang_vie

        vie_dir = Path(self.tmp.name) / 'BangBangVIE'
        result = export_bangbang_vie.export_vie(
            vie_dir,
            admin_password='VieAdminPass!2026',
            skip_assets=True,
            force=True,
        )
        vie_db = Path(result['database'])
        self.assertTrue(vie_db.is_file())
        self.assertFalse((vie_dir / 'run.bat').exists())
        self.assertTrue((vie_dir / 'run_online.bat').is_file())
        self.assertTrue((vie_dir / 'run_admin.bat').is_file())
        self.assertTrue((vie_dir / 'stop.bat').is_file())
        self.assertTrue((vie_dir / 'config' / 'server_profile.json').is_file())
        profile = json.loads((vie_dir / 'config' / 'server_profile.json').read_text(encoding='utf-8'))
        self.assertEqual(profile['mode'], 'online')
        self.assertEqual(profile['http_port'], 19200)
        self.assertEqual(profile['native_port'], 49200)
        self.assertEqual(profile['admin_port'], 19210)
        self.assertEqual(profile['cookie_prefix'], 'bb_vie_')
        creds_text = Path(result['credentials_file']).read_text(encoding='utf-8')
        self.assertIn('VieAdminPass!2026', creds_text)

        os.environ['BB_DATABASE'] = str(vie_db)
        storage._resolved_database.cache_clear()
        try:
            with storage.connection(vie_db) as db:
                users = [r[0] for r in db.execute('SELECT username FROM users').fetchall()]
                self.assertEqual(users, ['admin'])
                admin_pid = int(db.execute("SELECT profile_id FROM characters WHERE username='admin'").fetchone()[0])
                admin_tanks = [json.loads(r[0]) for r in db.execute('SELECT data FROM garage WHERE profile_id=?', (admin_pid,))]
                self.assertGreaterEqual(len(admin_tanks), 70)
                self.assertEqual(max(t['level'] for t in admin_tanks), 6)

            # A brand-new player registers with a valid key and starts fresh at Level 1 with LV1 tanks + starter skins!
            player_key = access_keys.issue_key('Fresh Player 1', path=vie_db)
            store = auth_service.Store(vie_db, require_access_key=True)
            login_res = store.login('tan_binh_01', 'pass1234', player_key['key'])
            self.assertTrue(login_res['success'])

            pid = character_service.for_username('tan_binh_01')
            with storage.connection(vie_db) as db:
                world = json.loads(db.execute('SELECT state FROM worlds WHERE profile_id=?', (pid,)).fetchone()[0])
                self.assertEqual(world['level'], 1)
                self.assertEqual(world['tank_level'], 1)
                tanks = [json.loads(r[0]) for r in db.execute('SELECT data FROM garage WHERE profile_id=?', (pid,))]
                self.assertGreaterEqual(len(tanks), 70)
                self.assertTrue(all(t['level'] == 1 for t in tanks))
                inv = json.loads(db.execute('SELECT value FROM settings WHERE name=?', (f'profile:{pid}:inventory',)).fetchone()[0])
                self.assertGreaterEqual(len(inv['6']), 10)
                shop_profile = json.loads(db.execute('SELECT value FROM settings WHERE name=?', (f'profile:{pid}:cosmetic_shop_profile',)).fetchone()[0])
                self.assertEqual(shop_profile['currency'], [0, 5000, 2000, 0, 0, 0])

            storage.close_cached_connections()
            keep_res = export_bangbang_vie.export_vie(
                vie_dir,
                skip_assets=True,
                force=True,
                keep_db=True,
            )
            self.assertTrue(keep_res['database_preserved'])
            with storage.connection(vie_db) as db:
                preserved_users = {r[0] for r in db.execute('SELECT username FROM users').fetchall()}
                self.assertEqual(preserved_users, {'admin', 'tan_binh_01'})
        finally:
            os.environ['BB_DATABASE'] = str(self.db_path)
            storage._resolved_database.cache_clear()

    def test_cookie_prefix_isolates_admin_and_web_sessions(self) -> None:
        prev_prefix = os.environ.get('BB_COOKIE_PREFIX')
        os.environ['BB_COOKIE_PREFIX'] = 'bb_vie_'
        try:
            st, hdrs, _ = self._req('POST', '/api/admin/session', {'secret': self.secret})
            self.assertEqual(st, 200)
            set_cookie = hdrs.get('Set-Cookie', '')
            self.assertTrue(set_cookie.startswith('bb_vie_admin_session='))
            self.assertEqual(http_server._web_cookie_name(), 'bb_vie_web_session')

            os.environ.pop('BB_COOKIE_PREFIX', None)
            self.assertEqual(admin_routes._cookie_name(), 'bb_admin_session')
            self.assertEqual(http_server._web_cookie_name(), 'bb_web_session')
        finally:
            if prev_prefix is None:
                os.environ.pop('BB_COOKIE_PREFIX', None)
            else:
                os.environ['BB_COOKIE_PREFIX'] = prev_prefix


if __name__ == '__main__':
    unittest.main()
