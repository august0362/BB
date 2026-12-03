"""Existing local web login semantics, persisted transactionally in SQLite."""
import hashlib
import secrets
import time
from bangbang.persistence.storage import connection
from bangbang.services import access_keys
from bangbang.services.account_lifecycle import account_lock, block_reason, blocked, valid_user


def _maintenance_block(db, username):
    from bangbang.services import server_telemetry
    maint = server_telemetry.get_maintenance(db=db)
    if maint.get('enabled') and not (maint.get('allow_admin') and username == 'admin'):
        return maint.get('message') or 'Server đang bảo trì tạm thời. Vui lòng quay lại sau.'
    return None


def hash_pw(password, salt):
    return hashlib.sha256((salt+password).encode('utf-8')).hexdigest()


class Store:
    def __init__(self, path=None, *, require_access_key=False):
        self.path = path
        self.require_access_key = bool(require_access_key)

    def _mint(self, db, username):
        if not valid_user(db, username):
            return None, None
        if self.require_access_key and not access_keys.user_has_active_key(db, username):
            return None, None
        if _maintenance_block(db, username):
            return None, None
        token,cookie = secrets.token_hex(16),secrets.token_hex(16)
        db.execute('INSERT INTO sessions VALUES (?,?,?,?)',(token,username,cookie,time.time()+300))
        return token,cookie

    def login(self, username, password, access_key=''):
        username = username.strip()
        # Explicit local test account requested by the owner. It still has a
        # stored salted password and follows the same session/identity checks.
        # Disabled when online access-key gating is enforced.
        local_test = (not self.require_access_key) and username == '1' and len(password) >= 1
        if not local_test and (not 3<=len(username)<=32 or len(password)<6):
            return {'success':False,'message':'Tài khoản 3–32 ký tự, mật khẩu ≥ 6.'}
        with account_lock(username, self.path), connection(self.path,write=True) as db:
            maint_msg = _maintenance_block(db, username)
            if maint_msg:
                return {'success':False,'maintenance':True,'message':maint_msg}
            blocked_msg = block_reason(db, username)
            if blocked_msg:
                return {'success':False,'message':blocked_msg}
            user = db.execute('SELECT salt,pw FROM users WHERE username=?',(username,)).fetchone()
            if user is None:
                if self.require_access_key:
                    ok, msg = access_keys.verify_or_bind_in_tx(db, username, access_key, is_new_user=True)
                    if not ok:
                        return {'success':False,'message':msg}
                salt = secrets.token_hex(8)
                db.execute('INSERT INTO users VALUES (?,?,?,?)',
                           (username,salt,hash_pw(password,salt),int(time.time())))
            else:
                if user['pw']!=hash_pw(password,user['salt']):
                    return {'success':False,'message':'Sai tài khoản hoặc mật khẩu.'}
                if self.require_access_key:
                    ok, msg = access_keys.verify_or_bind_in_tx(db, username, access_key, is_new_user=False)
                    if not ok:
                        return {'success':False,'message':msg}
            token,cookie = self._mint(db,username)
        return dict(success=True,username=username,loginToken=token,cookie=cookie)

    def _session(self, field, value, lifetime, expected_username=None):
        if not value:
            return None
        # Resolve the username first, then re-read under the same account lock
        # as resets/deletion.  Never revive a session revoked between the reads.
        with connection(self.path) as db:
            candidate = db.execute(f'SELECT username FROM sessions WHERE {field}=? LIMIT 1', (value,)).fetchone()
        if candidate is None or expected_username is not None and candidate['username'] != expected_username:
            return None
        with account_lock(candidate['username'], self.path), connection(self.path,write=True) as db:
            row = db.execute(f'SELECT * FROM sessions WHERE {field}=? AND exp>=? LIMIT 1',
                             (value,time.time())).fetchone()
            if row is None or not valid_user(db, row['username']) or _maintenance_block(db, row['username']):
                return None
            if self.require_access_key and not access_keys.user_has_active_key(db, row['username']):
                db.execute('DELETE FROM sessions WHERE username=?', (row['username'],))
                return None
            exp = time.time()+lifetime
            db.execute('UPDATE sessions SET exp=? WHERE token=?',(exp,row['token']))
            return dict(username=row['username'],cookie=row['cookie'],exp=exp)

    def session_from_token(self, token, expected_username=None):
        return self._session('token',token,300,expected_username)

    def session_from_cookie(self, cookie):
        return self._session('cookie',cookie,3600)

    def mint_flash_token(self, username):
        with account_lock(username, self.path), connection(self.path,write=True) as db:
            return self._mint(db,username)[0]

    def refresh_from_cookie(self, cookie):
        """Revalidate the source cookie and mint AUTH atomically with resets.

        A prior session_from_cookie result is not an authorization to mint:
        an administrator may have reset the password since that lookup.
        """
        if not cookie:
            return None
        with connection(self.path) as db:
            candidate = db.execute('SELECT username FROM sessions WHERE cookie=? LIMIT 1', (cookie,)).fetchone()
        if candidate is None:
            return None
        with account_lock(candidate['username'], self.path), connection(self.path,write=True) as db:
            row = db.execute('SELECT username,token FROM sessions WHERE cookie=? AND exp>=? LIMIT 1',
                             (cookie,time.time())).fetchone()
            if row is None or not valid_user(db,row['username']) or _maintenance_block(db, row['username']):
                return None
            if self.require_access_key and not access_keys.user_has_active_key(db, row['username']):
                db.execute('DELETE FROM sessions WHERE username=?', (row['username'],))
                return None
            db.execute('UPDATE sessions SET exp=? WHERE token=?', (time.time()+3600,row['token']))
            token = self._mint(db,row['username'])[0]
            return dict(success=True,username=row['username'],loginToken=token) if token else None

    def auto_login(self, username):
        if self.require_access_key:
            return None
        username = (username or '').strip()
        if not username:
            return None
        with account_lock(username, self.path), connection(self.path, write=True) as db:
            if not valid_user(db, username) or _maintenance_block(db, username):
                return None
            browser_token, cookie = secrets.token_hex(16), secrets.token_hex(16)
            db.execute('INSERT INTO sessions VALUES (?,?,?,?)',
                       (browser_token, username, cookie, time.time() + 3600))
            auth_token = self._mint(db, username)[0]
            if not auth_token:
                return None
            return dict(success=True, username=username, loginToken=auth_token, cookie=cookie)

    def logout_cookie(self, cookie):
        if cookie:
            with connection(self.path,write=True) as db:
                db.execute('DELETE FROM sessions WHERE cookie=?',(cookie,))
