const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');

process.env.JWT_SECRET ||= 'email-verification-test-secret-not-for-use-in-deployments';

const pool = require('../config/database');
const { verifyEmail } = require('../controllers/authController');

const fixtureToken = 'email-verification-unit-test-token-00000000001';
const fixtureHash = createHash('sha256').update(fixtureToken).digest('hex');
const accountId = 17;
const authVersion = 3;

function responseRecorder() {
  return {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

function mockVerificationDb(t, { tokenAvailable = true, currentVersion = authVersion } = {}) {
  const actions = [];
  t.mock.method(pool, 'query', async () => ({ rows: [], rowCount: 1 }));
  t.mock.method(pool, 'connect', async () => ({
    async query(sql, args = []) {
      const statement = sql.trim();
      if (/^(BEGIN|COMMIT|ROLLBACK)$/.test(statement)) {
        actions.push(statement);
        return { rows: [], rowCount: 0 };
      }
      if (statement.startsWith('SELECT')) {
        actions.push('read-token');
        const found = tokenAvailable && args[0] === fixtureHash && args[1] === accountId;
        return { rows: found ? [{ id: 41, user_id: accountId }] : [], rowCount: Number(found) };
      }
      if (statement.startsWith('UPDATE users')) {
        actions.push('confirm-account');
        return { rowCount: Number(args[0] === accountId && args[1] === currentVersion) };
      }
      if (statement.startsWith('UPDATE email_verification_tokens')) {
        actions.push('consume-token');
        return { rowCount: 1 };
      }
      throw new Error('Consulta inesperada');
    },
    release() { actions.push('release'); },
  }));
  return actions;
}

test('confirmação sem sessão é recusada sem consultar ou consumir o link', async (t) => {
  const connect = t.mock.method(pool, 'connect', async () => { throw new Error('Não deve consultar'); });
  const res = responseRecorder();
  await verifyEmail({ body: { token: fixtureToken } }, res);
  assert.equal(res.statusCode, 401);
  assert.equal(connect.mock.callCount(), 0);
});

test('link válido confirma apenas a conta autenticada e é consumido na transação', async (t) => {
  const actions = mockVerificationDb(t);
  const res = responseRecorder();
  await verifyEmail({ userId: accountId, authVersion, headers: {}, ip: '127.0.0.1', body: { token: fixtureToken } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.success, true);
  assert.deepEqual(actions, ['BEGIN', 'read-token', 'confirm-account', 'consume-token', 'COMMIT', 'release']);
});

test('link de outra conta ou expirado não altera nenhuma conta', async (t) => {
  for (const { userId, tokenAvailable } of [{ userId: 26 }, { userId: accountId, tokenAvailable: false }]) {
    await t.test(`link recusado para a conta ${userId}`, async (subtest) => {
      const actions = mockVerificationDb(subtest, { tokenAvailable });
      const res = responseRecorder();
      await verifyEmail({ userId, authVersion, body: { token: fixtureToken } }, res);
      assert.equal(res.statusCode, 400);
      assert.deepEqual(actions, ['BEGIN', 'read-token', 'ROLLBACK', 'release']);
    });
  }
});

test('sessão revogada durante a confirmação não consome o link', async (t) => {
  const actions = mockVerificationDb(t, { currentVersion: authVersion + 1 });
  const res = responseRecorder();
  await verifyEmail({ userId: accountId, authVersion, body: { token: fixtureToken } }, res);
  assert.equal(res.statusCode, 401);
  assert.deepEqual(actions, ['BEGIN', 'read-token', 'confirm-account', 'ROLLBACK', 'release']);
});
