import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

globalThis.location = { href: 'https://bangbang.example.com/html5/', protocol: 'https:' };

const { LobbyConnection } = await import('../client/src/network/connection_client.js');

// 1. M8/LobbyConnection tracks requireAccessKey across restore, emptyState, and sends accessKey on login
{
  const requests = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    requests.push({ url: String(url), body: init.body ? JSON.parse(init.body) : null });
    if (String(url).endsWith('/api/session')) {
      return { ok: true, status: 200, json: async () => ({ success: false, requireAccessKey: true }) };
    }
    if (String(url).endsWith('/api/login')) {
      return { ok: true, status: 200, json: async () => ({ success: false, requireAccessKey: true, message: 'Mã truy cập không khớp' }) };
    }
    throw new Error(`Unexpected fetch ${url}`);
  };
  try {
    const conn = new LobbyConnection();
    assert.equal(conn.snapshot().requireAccessKey, false);

    await conn.restore();
    assert.equal(conn.snapshot().requireAccessKey, true);
    assert.match(conn.snapshot().message, /mã truy cập/i);

    await conn.login('alice_bb', 'secret123', 'BB-ABCD-EFGH-JKLM');
    const loginReq = requests.find((r) => r.url.endsWith('/api/login'));
    assert.ok(loginReq, 'Expected /api/login request');
    assert.deepEqual(loginReq.body, {
      username: 'alice_bb',
      password: 'secret123',
      accessKey: 'BB-ABCD-EFGH-JKLM',
    });
    assert.equal(conn.snapshot().requireAccessKey, true);
  } finally {
    globalThis.fetch = origFetch;
  }
}

// 2. Shell router, index.html, and admin UI contain the access key controls cleanly
{
  const shellRouter = fs.readFileSync(path.join(ROOT, 'client/src/application/shell_router.js'), 'utf8');
  assert.match(shellRouter, /m8-access-key/);
  assert.match(shellRouter, /loginKeyField/);

  const indexHtml = fs.readFileSync(path.join(ROOT, 'client/index.html'), 'utf8');
  assert.match(indexHtml, /id="access-key-field"/);
  assert.match(indexHtml, /id="access-key"/);

  const adminHtml = fs.readFileSync(path.join(ROOT, 'client/admin/buff/index.html'), 'utf8');
  assert.match(adminHtml, /id="access-keys-panel"/);
  assert.match(adminHtml, /id="admin-tabs"/);
  assert.match(adminHtml, /class="kpi-strip"/);
  assert.match(adminHtml, /id="unlock-toggle-vis"/);
  assert.match(adminHtml, /id="account-panel"/);
  assert.match(adminHtml, /id="mail-panel"/);
  assert.match(adminHtml, /id="system-panel"/);
  assert.match(adminHtml, /\.\/access_keys\.js/);
  assert.equal(/\sstyle\s*=/.test(adminHtml), false, 'Admin HTML must stay CSP-clean without inline style attributes');
  assert.equal(/<script(?![^>]*\bsrc=)[^>]*>/i.test(adminHtml), false, 'Admin HTML must stay CSP-clean without inline scripts');

  const adminKeysJs = fs.readFileSync(path.join(ROOT, 'client/admin/buff/access_keys.js'), 'utf8');
  assert.match(adminKeysJs, /access_keys\/issue/);
  assert.match(adminKeysJs, /access_keys\/revoke/);
  assert.match(adminKeysJs, /access_keys\/reactivate/);
}

console.log('ONLINE_ACCESS_KEYS_FRONTEND_OK');
