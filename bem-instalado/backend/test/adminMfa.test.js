const test = require('node:test');
const assert = require('node:assert/strict');
const pool = require('../config/database');
const admin = require('../middleware/adminMiddleware');

function res() {
  return { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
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
