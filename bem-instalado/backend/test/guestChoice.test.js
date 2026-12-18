const test = require('node:test');
const assert = require('node:assert/strict');
const { readProof, matchesRequest, rememberChoice, whatsAppSignature, choiceMethod, confirmsAddress } = require('../utils/guestChoice');

const order = { id: 12, status: 'open', client_access_token: 'a'.repeat(48) };

test('o link do WhatsApp só identifica uma oferta enquanto válida e não substitui a prova do navegador', () => {
  const request = { ...order, whatsapp_contact_consent_at: new Date(), expires_at: new Date(Date.now() + 60000) };
  const key = whatsAppSignature(request, 42, 37);
  const { req, res } = browser();
  req.headers['x-whatsapp-choice'] = key;
  const proof = readProof(req, 12);
  assert.equal(matchesRequest(proof, request), false);
  assert.equal(choiceMethod(proof, request, 37), 'whatsapp');
  assert.equal(choiceMethod(proof, request, 38), null);
  assert.equal(choiceMethod({ ...proof, installerId: 43 }, request, 37), null);
  for (const change of [{ id: 13 }, { client_user_id: 5 }, { client_access_token: 'b'.repeat(48) },
    { moderation_hidden_at: new Date() }, { whatsapp_contact_consent_at: null }, { direct_installer_id: 42 },
    { status: 'canceled' }, { expires_at: new Date(Date.now() - 1000) }]) {
    assert.equal(choiceMethod(proof, { ...request, ...change }, 37), null);
  }
  rememberChoice(req, res, request);
  assert.equal(choiceMethod(readProof(req, 12), request, 37), 'browser');
});

test('não aceita confirmação parcial ou pedido antigo sem número estruturado', () => {
  const request = { zip_code: '88130000', direct_quote_details: { house_number: '12 A' } };
  const data = { zip_code: '88130-000', house_number: '12a' };
  assert.equal(confirmsAddress(request, data), true);
  for (const fields of [{}, { zip_code: data.zip_code }, { house_number: '12A' }, { ...data, house_number: ['12A'] },
    { ...data, zip_code: '88130001' }, { ...data, house_number: '13' }]) {
    assert.equal(confirmsAddress(request, fields), false);
  }
  assert.equal(confirmsAddress({ ...request, direct_quote_details: null }, data), false);
});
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
