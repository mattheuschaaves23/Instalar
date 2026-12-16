const assert = require('node:assert/strict');
const { test } = require('node:test');
const markPanelListOwner = require('../middleware/markPanelListOwner');

test('identifies a private list using the authenticated user, not any client-supplied ID', () => {
  const headers = new Map();
  let calledNext = false;
  markPanelListOwner({ userId: 82, query: { user_id: 99 } }, {
    set: (key, value) => headers.set(key, value),
  }, () => { calledNext = true; });
  assert.equal(headers.get('X-Panel-Owner'), '82');
  assert.equal(headers.get('Cache-Control'), 'private, no-store');
  assert.equal(calledNext, true);
});

// Sem o dono na resposta, o painel nao guarda o plano e volta a abrir a Assinatura sem resposta (call de 15/12/2026).
test('a consulta do plano informa o dono e so depois de autenticar', () => {
  const router = require('../routes/subscriptionRoutes');
  const at = (layer) => router.stack.indexOf(layer);
  const read = router.stack.find(({ route }) => route?.path === '/' && route.methods.get);
  assert.equal(read.route.stack[0].handle, markPanelListOwner);
  const auth = router.stack.find(({ handle }) => handle === require('../middleware/authMiddleware'));
  assert.ok(auth && at(auth) < at(read));
});
