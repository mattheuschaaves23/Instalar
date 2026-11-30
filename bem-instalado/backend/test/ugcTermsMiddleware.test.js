const test = require('node:test');
const assert = require('node:assert/strict');
const { createTermsGuard, requireRequestUploadConsent } = require('../middleware/ugcTermsMiddleware');

function response() {
  return {
    set() { return this; },
    status(status) { this.statusCode = status; return this; },
    json(body) { this.body = body; return this; },
  };
}

test('conteúdo autenticado exige aceite atual e ignora uma versão que veio pelo formulário', async () => {
  const res = response();
  const guard = createTermsGuard(async (id) => {
    assert.equal(id, 9);
    return false;
  }, 'version-test');
  await guard({ userId: 9, body: { terms_version: 'version-test' } }, res, () => assert.fail('não aceitou'));
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.code, 'UGC_TERMS_REQUIRED');
  assert.equal(res.body.version, 'version-test');
});

test('aceite aceito segue uma única vez; falha de consulta não publica conteúdo', async () => {
  let count = 0;
  await createTermsGuard(async () => true, 'v')({ userId: 9 }, response(), () => { count++; });
  assert.equal(count, 1);
  const res = response();
  await createTermsGuard(async () => { throw Error('DB'); }, 'v')({ userId: 9 }, res, () => assert.fail());
  assert.equal(res.statusCode, 503);
});

test('sem sessão não usa o banco e uma foto de pedido precisa de aceite explícito', async () => {
  const res = response();
  await createTermsGuard(async () => assert.fail(), 'v')({}, res, () => assert.fail());
  assert.equal(res.statusCode, 401);
  for (const invalid of [undefined, 'false', '1', ['true']]) {
    const upload = response();
    requireRequestUploadConsent({ body: { privacy_consent: invalid } }, upload, () => assert.fail());
    assert.equal(upload.statusCode, 400);
  }
  let next = 0;
  requireRequestUploadConsent({ body: { privacy_consent: 'true' } }, response(), () => { next++; });
  assert.equal(next, 1);
});
