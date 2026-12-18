const test = require('node:test');
const assert = require('node:assert/strict');
const { readProof, matchesRequest, rememberChoice } = require('../utils/guestChoice');

const order = { id: 12, status: 'open', client_access_token: 'a'.repeat(48) };
function browser() {
  const req = { headers: { 'x-guest-choice': '42' } };
  const res = {
    cookie(name, value, options) {
      assert.equal(options.httpOnly, true);
      assert.equal(options.sameSite, 'strict');
      assert.equal(options.maxAge, undefined);
      req.headers.cookie = name + '=' + encodeURIComponent(value);
    },
  };
  return { req, res };
}

test('prova de escolha não sobrevive à troca de chave, de titular ou de pedido', () => {
  const { req, res } = browser();
  rememberChoice(req, res, order);
  assert.equal(readProof(req, 13), null);
  const proof = readProof(req, 12);
  assert.ok(matchesRequest(proof, order));
  for (const change of [{ id: 13 }, { client_user_id: 5 }, { moderation_hidden_at: new Date() },
    { client_access_token: 'b'.repeat(48) }]) {
    assert.equal(matchesRequest(proof, { ...order, ...change }), false);
  }
  req.headers.cookie = req.headers.cookie.replace(/\.\d{13}\./, '.9999999999999.');
  assert.equal(matchesRequest(readProof(req, 12), order), false);
});

test('duas abas com pedidos distintos respeitam o vencimento de cada pedido e o prazo de 24h', (t) => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const { req, res } = browser();
  rememberChoice(req, res, { ...order, expires_at: new Date(now + 60000).toISOString() });
  const other = { ...order, id: 13, client_access_token: 'c'.repeat(48) };
  rememberChoice(req, res, other);
  assert.ok(matchesRequest(readProof(req, 12), order));
  now += 60000;
  assert.equal(readProof(req, 12), null);
  assert.ok(matchesRequest(readProof(req, 13), other));
  now += 24 * 60 * 60 * 1000;
  assert.equal(readProof(req, 13), null);
});
