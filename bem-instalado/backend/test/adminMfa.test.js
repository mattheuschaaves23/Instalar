const test = require('node:test');
const assert = require('node:assert/strict');
process.env.JWT_SECRET ||= 'fixture-admin-mfa-belongs-only-to-local-tests';
const pool = require('../config/database');
const admin = require('../middleware/adminMiddleware');
const mfa = require('../utils/adminMfa');
const controller = require('../controllers/adminMfaController');

function res() {
  return {
    statusCode: 200, cookies: [], headers: {},
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
    cookie(...args) { this.cookies.push(args); },
    setHeader(name, value) { this.headers[name] = value; },
  };
}

test('ADM com 2FA já ativado não acessa o painel antes da segunda etapa', async (t) => {
  t.mock.method(pool, 'query', async () => ({ rows: [{ id: 7, is_admin: true, admin_mfa_enabled: true }] }));
  const response = res();
  const next = t.mock.fn();
  await admin({ userId: 7 }, response, next);
  assert.equal(response.statusCode, 403);
  assert.equal(response.body.code, 'ADMIN_MFA_REQUIRED');
  assert.equal(next.mock.callCount(), 0);
});

test('ADM com prova válida pode acessar o painel', async (t) => {
  t.mock.method(pool, 'query', async () => ({ rows: [{ id: 7, is_admin: true, admin_mfa_enabled: true }] }));
  const next = t.mock.fn();
  await admin({ userId: 7, adminMfa: { verified: true } }, res(), next);
  assert.equal(next.mock.callCount(), 1);
});

test('a exigência global mantém contas ADM ainda não cadastradas fora do painel', async (t) => {
  const old = process.env.ADMIN_MFA_REQUIRED;
  process.env.ADMIN_MFA_REQUIRED = 'true';
  t.after(() => {
    if (old === undefined) delete process.env.ADMIN_MFA_REQUIRED;
    else process.env.ADMIN_MFA_REQUIRED = old;
  });
  t.mock.method(pool, 'query', async () => ({ rows: [{ id: 7, is_admin: true, admin_mfa_enabled: false }] }));
  const response = res();
  await admin({ userId: 7 }, response, () => assert.fail('painel não pode abrir'));
  assert.equal(response.body.code, 'ADMIN_MFA_REQUIRED');
});

test('autenticador usa o vetor RFC 6238 com seis dígitos e uma janela curta', () => {
  const seed = Buffer.from('12345678901234567890');
  assert.equal(mfa.encodeBase32(seed), 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  assert.equal(mfa.matchingCounter(seed, '287082', 59000), 1);
  assert.equal(mfa.matchingCounter(seed, '287082', 180000), null);
  assert.equal(mfa.matchingCounter(seed, 'abc', 59000), null);
});

test('a prova pertence à mesma sessão, conta e janela de tempo', (t) => {
  const key = Buffer.alloc(32, 1);
  const session = mfa.digest('sessao-local');
  const otherSession = mfa.digest('outra-sessao-local');
  const initial = Date.now();
  const proof = mfa.issueProof(key, 7, session);
  assert.ok(mfa.proofExpiry(proof, key, 7, session) > initial);
  assert.equal(mfa.proofExpiry(proof, key, 7, otherSession), 0);
  assert.equal(mfa.proofExpiry(proof, key, 8, session), 0);
  t.mock.method(Date, 'now', () => initial + (mfa.TTL + 1) * 1000);
  assert.equal(mfa.proofExpiry(proof, key, 7, session), 0);
});

test('criptografia liga o segredo à conta administrativa correta', () => {
  const key = Buffer.alloc(32, 1);
  const sealed = mfa.seal({ seed: 'ficticio' }, key, 'admin:7');
  assert.deepEqual(mfa.open(sealed, key, 'admin:7'), { seed: 'ficticio' });
  assert.equal(mfa.open(sealed, key, 'admin:8'), null);
  assert.equal(mfa.open(sealed, Buffer.alloc(32, 2), 'admin:7'), null);
});

function fixtureKey(t) {
  const before = process.env.ADMIN_MFA_ENCRYPTION_KEY;
  const key = Buffer.alloc(32, 1);
  process.env.ADMIN_MFA_ENCRYPTION_KEY = key.toString('hex');
  t.after(() => {
    if (before === undefined) delete process.env.ADMIN_MFA_ENCRYPTION_KEY;
    else process.env.ADMIN_MFA_ENCRYPTION_KEY = before;
  });
  return key;
}

test('a recuperação é usada uma vez e o cookie não fica disponível ao JavaScript', async (t) => {
  fixtureKey(t);
  const recovery = Buffer.alloc(16, 3).toString('base64url');
  let available = true;
  t.mock.method(pool, 'query', async (sql, params) => {
    if (!sql.includes('UPDATE admin_mfa_credentials')) return { rowCount: 1, rows: [] };
    assert.match(sql, /array_remove/);
    assert.deepEqual(params, [7, mfa.digest(recovery)]);
    const rowCount = available ? 1 : 0;
    available = false;
    return { rowCount };
  });
  const req = { userId: 7, body: { code: recovery }, adminMfa: { enabled: true, sessionHash: 'sessao-local' }, headers: {} };
  const first = res();
  await controller.verify(req, first);
  assert.equal(first.statusCode, 200);
  assert.equal(first.cookies[0][0], mfa.COOKIE);
  assert.equal(first.cookies[0][2].httpOnly, true);
  const second = res();
  await controller.verify(req, second);
  assert.equal(second.statusCode, 400);
  assert.equal(second.cookies.length, 0);
});

test('conta comum não inicia ativação e sessão nativa não recebe prova administrativa', () => {
  const noAdmin = res();
  const next = () => assert.fail('não pode avançar');
  controller.guard({ userId: 8 }, noAdmin, next);
  assert.equal(noAdmin.statusCode, 403);
  assert.equal(noAdmin.headers['Cache-Control'], 'no-store');
  const native = res();
  controller.browserOnly({ userId: 7, adminMfa: { enabled: true, sessionHash: '' } }, native, next);
  assert.equal(native.body.code, 'ADMIN_MFA_BROWSER_REQUIRED');
});

test('a ativação confirma a posse do autenticador e grava só o segredo cifrado e hashes', async (t) => {
  const key = fixtureKey(t);
  const names = ['ADMIN_MFA_ENROLL_USER_ID', 'ADMIN_MFA_ENROLL_CODE_SHA256'];
  const previous = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  t.after(() => {
    for (const name of names) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
  });
  process.env.ADMIN_MFA_ENROLL_USER_ID = '7';
  process.env.ADMIN_MFA_ENROLL_CODE_SHA256 = mfa.digest('convite-de-teste-local');
  t.mock.method(Date, 'now', () => 59000);
  const seed = Buffer.from('12345678901234567890').toString('base64url');
  const setup = mfa.seal({
    user: 7, session: 'sessao-local', inviteHash: process.env.ADMIN_MFA_ENROLL_CODE_SHA256,
    expiresAt: 120000, seed,
  }, key, 'instalapro:admin-setup:v1');
  const writes = [];
  t.mock.method(pool, 'query', async (sql, params) => {
    if (sql.includes('INSERT INTO admin_mfa_credentials')) writes.push(params);
    return { rowCount: 1, rows: [{ user_id: 7 }] };
  });
  const req = { userId: 7, body: { setup, code: '000000' }, adminMfa: { enabled: false, sessionHash: 'sessao-local' }, headers: {} };
  const rejected = res();
  await controller.confirm(req, rejected);
  assert.equal(rejected.statusCode, 400);
  assert.equal(writes.length, 0);
  req.body.code = '287082';
  const confirmed = res();
  await controller.confirm(req, confirmed);
  assert.equal(confirmed.statusCode, 200);
  assert.equal(writes.length, 1);
  assert.equal(confirmed.body.recovery.length, 8);
  assert.notEqual(writes[0][1], seed);
  assert.equal(mfa.open(writes[0][1], key, 'instalapro:admin-credential:v1:7').seed, seed);
  assert.equal(writes[0][2], 1);
  assert.deepEqual(writes[0][3], confirmed.body.recovery.map(mfa.digest));
});
