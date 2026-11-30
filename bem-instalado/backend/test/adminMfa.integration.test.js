const test = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createHmac, randomBytes } = require('node:crypto');

test('PostgreSQL: cadastro, bloqueio sem 2FA e recuperação de uso único no ADM', { skip: !process.env.TEST_DATABASE_URL }, async () => {
  const database = new URL(process.env.TEST_DATABASE_URL);
  assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(database.hostname));
  process.env.DATABASE_URL = database.toString();
  process.env.DATABASE_SSL = 'false';
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET ||= 'admin-mfa-integration-only-secret-local';
  const key = randomBytes(32);
  process.env.ADMIN_MFA_ENCRYPTION_KEY = key.toString('hex');
  const jwt = require('jsonwebtoken');
  const mfa = require('../utils/adminMfa');
  const pool = require('../config/database');
  const { app, ensureRuntimeSchema } = require('../server');
  let server;
  let user;
  try {
    await ensureRuntimeSchema();
    const { rows } = await pool.query(
      "INSERT INTO users (name, email, password, is_admin, email_verified_at) VALUES ('ADM fictício', $1, 'fixture', TRUE, NOW()) RETURNING id, auth_version",
      [`admin-mfa-local-${randomBytes(8).toString('hex')}@example.test`]
    );
    user = rows[0];
    const invite = randomBytes(32).toString('base64url');
    process.env.ADMIN_MFA_ENROLL_USER_ID = String(user.id);
    process.env.ADMIN_MFA_ENROLL_CODE_SHA256 = mfa.digest(invite);
    const token = jwt.sign({ id: user.id, v: user.auth_version }, process.env.JWT_SECRET, { expiresIn: '5m' });
    const csrf = randomBytes(32).toString('base64url');
    const session = `instalapro_session=${token}; instalapro_csrf=${csrf}`;
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const invoke = (path, body, proof) => fetch(`http://127.0.0.1:${server.address().port}/api${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { Cookie: proof ? `${session}; ${proof}` : session, 'X-CSRF-Token': csrf, 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const ready = await (await invoke('/auth/admin-mfa')).json();
    assert.equal(ready.canEnroll, true);
    const created = await invoke('/auth/admin-mfa/start', { invite });
    assert.equal(created.status, 200);
    const { setup, qr } = await created.json();
    assert.match(qr, /^data:image\/png;base64,/);
    const seed = Buffer.from(mfa.open(setup, key, 'instalapro:admin-setup:v1').seed, 'base64url');
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
    const mac = createHmac('sha1', seed).update(counter).digest();
    const code = String((mac.readUInt32BE(mac[mac.length - 1] & 15) & 0x7fffffff) % 1000000).padStart(6, '0');
    const confirmed = await invoke('/auth/admin-mfa/confirm', { setup, code });
    assert.equal(confirmed.status, 200);
    const { recovery } = await confirmed.json();
    assert.equal(recovery.length, 8);
    assert.equal((await invoke('/admin/recommended-stores')).status, 403);
    const valid = await invoke('/auth/admin-mfa/verify', { code: recovery[0] });
    assert.equal(valid.status, 200);
    const proof = valid.headers.getSetCookie().find((cookie) => cookie.startsWith(mfa.COOKIE + '=')).split(';')[0];
    assert.equal((await invoke('/admin/recommended-stores', undefined, proof)).status, 200);
    assert.equal((await invoke('/auth/admin-mfa/verify', { code: recovery[0] })).status, 400);
  } finally {
    if (server) await new Promise((done) => server.close(done));
    if (user) await pool.query('DELETE FROM users WHERE id = $1', [user.id]);
    await pool.end();
  }
});
