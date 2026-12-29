const assert = require('node:assert/strict');
const test = require('node:test');
const { buildManagedCheckout, getBillingConfig, providerClient, startTrial } = require('../services/managedAsaasTrial');

const walletId = '11111111-1111-4111-8111-111111111111';
const env = {
  VERCEL: '1', VERCEL_ENV: 'production', NODE_ENV: 'production',
  ASAAS_NEXT_API_KEY: '$aact_prod_fixture_key_test_only',
  ASAAS_NEXT_EXPECTED_WALLET_ID: walletId,
  ASAAS_PILOT_RECEIVER_ENABLED: 'true',
  ASAAS_PILOT_ACCOUNT_ID: '33333333-3333-4333-8333-333333333333',
  ASAAS_PILOT_WEBHOOK_TOKEN: 'valid_pilot_fixture_token_at_least_32_chars',
  ASAAS_PILOT_IDENTITY_KEY: 'a'.repeat(64),
  ASAAS_PILOT_INSTALLER_ID: '42',
  ASAAS_PILOT_ENROLLMENT_ENABLED: 'true',
  ASAAS_PILOT_SANDBOX_VERIFIED: 'true',
  ASAAS_PILOT_WEBHOOK_VERIFIED: 'true',
};
const sale = { plan: 'yearly', reference: 'instalapro-fixture', customer_id: 'cus_fixture' };
const noPool = new Proxy({}, { get() { assert.fail('nenhuma consulta ao banco esperada'); } });
const noProvider = async () => assert.fail('nenhuma requisição ao provedor esperada');
const publicEnv = {
  ...env, ASAAS_PUBLIC_CHECKOUT_ENABLED: 'true', ASAAS_PILOT_INSTALLER_ID: '',
  ASAAS_PILOT_ENROLLMENT_ENABLED: 'false', ASAAS_PILOT_SANDBOX_VERIFIED: 'false',
  ASAAS_PILOT_WEBHOOK_VERIFIED: 'false',
};
const consent = { accepted: true, consent_version: 'asaas-pilot-v2', amount_cents: 53892,
  first_charge_on: require('../scripts/asaasTrialSandbox').firstChargeDate() };

test('piloto de produção é isolado do Preview e bloqueia chaves de teste ou do contrato antigo', () => {
  assert.equal(typeof getBillingConfig, 'function', 'Configuração de piloto ainda não existe');
  assert.equal(getBillingConfig(env)?.environment, 'production');
  assert.equal(getBillingConfig({ ...env, VERCEL_ENV: 'preview' }), null);
  assert.equal(getBillingConfig({ ...env, ASAAS_NEXT_API_KEY: '$aact_hmlg_fixture_key_test_only' }), null);
  assert.equal(getBillingConfig({ ...env, ASAAS_API_KEY: env.ASAAS_NEXT_API_KEY }), null);
  assert.equal(getBillingConfig({ ...env, ASAAS_PILOT_RECEIVER_ENABLED: 'false' }), null);
});

test('mais de um piloto exige primeiro pagamento conferido, lista restrita e configuração inequívoca', () => {
  const { canStartManagedTrial } = require('../services/managedAsaasTrial');
  const expanded = { ...env, ASAAS_PILOT_INSTALLER_ID: undefined, ASAAS_PILOT_INSTALLER_IDS: '42, 43',
    ASAAS_PILOT_FIRST_PAYMENT_VERIFIED: 'true' };
  const config = getBillingConfig(expanded);
  assert.ok(canStartManagedTrial(config, 42));
  assert.ok(canStartManagedTrial(config, 43));
  assert.equal(canStartManagedTrial(config, 44), false);
  for (const changes of [
    { ASAAS_PILOT_FIRST_PAYMENT_VERIFIED: 'false' }, { ASAAS_PILOT_INSTALLER_ID: '42' },
    { ASAAS_PILOT_INSTALLER_IDS: '42,*' }, { ASAAS_PILOT_INSTALLER_IDS: '42,42' },
    { ASAAS_PILOT_INSTALLER_IDS: Array.from({ length: 21 }, (_, i) => i + 1).join(',') },
  ]) assert.equal(getBillingConfig({ ...expanded, ...changes }).enrollment, false);
});

test('piloto sem homologação preserva o webhook e não inicia checkout', async () => {
  const config = getBillingConfig({ ...env, ASAAS_PILOT_SANDBOX_VERIFIED: 'false' });
  assert.equal(config.environment, 'production');
  await assert.rejects(startTrial(noPool, config, 42, 'yearly', consent, 49.9, noProvider), { status: 503 });
});

test('somente o site oficial com adesão explícita oferece contratação sem convite', async () => {
  const { canOfferHosted, canStartManagedTrial, PUBLIC_CONSENT } = require('../services/managedAsaasTrial');
  const config = getBillingConfig(publicEnv);
  assert.equal(canStartManagedTrial(config, 97), false, 'não amplia o piloto pré-vinculado');
  assert.equal(canOfferHosted(config, 97, null), true);
  for (const change of [{ VERCEL_ENV: 'preview' }, { ASAAS_PUBLIC_CHECKOUT_ENABLED: '1' },
    { ASAAS_PILOT_RECEIVER_ENABLED: 'false' }, { ASAAS_NEXT_EXPECTED_WALLET_ID: '' }]) {
    assert.equal(canOfferHosted(getBillingConfig({ ...publicEnv, ...change }), 97, null), false);
  }
  for (const change of [{ accepted: false }, { amount_cents: 4990 }, { first_charge_on: '2000-01-01' },
    { consent_version: consent.consent_version }]) {
    await assert.rejects(startTrial(noPool, config, 97, 'yearly',
      { ...consent, consent_version: PUBLIC_CONSENT, ...change }, 49.9, noProvider), { status: 409 });
  }
});

test('publicação confere o recebedor e eventos apenas por leitura; pausar não depende do Asaas', async () => {
  const check = require('../scripts/checkPublicCheckout');
  assert.equal(await check(env, noProvider), false);
  assert.equal(await check({ ...publicEnv, VERCEL_ENV: 'preview' }, noProvider), false);
  await assert.rejects(check({ ...publicEnv, ASAAS_PILOT_RECEIVER_ENABLED: 'false' }, noProvider), /receiver/);
  const paths = [];
  const client = config => async (method, path) => {
    paths.push([method, path]);
    if (path === '/wallets/') return { walletId };
    if (path === '/myAccount/status/') return { general: 'APPROVED' };
    return { data: [{ enabled: true, interrupted: false, apiVersion: 3,
      url: config.returnOrigin + '/api/subscriptions/webhooks/asaas-managed-trial',
      events: require('../services/managedAsaasTrial').REQUIRED_WEBHOOK_EVENTS }] };
  };
  assert.equal(await check(publicEnv, client), true);
  assert.deepEqual(paths, [['GET', '/wallets/'], ['GET', '/myAccount/status/'], ['GET', '/webhooks?limit=100']]);
});

test('produção exige o instalador autorizado e aceite do valor e da recorrência antes de consultar o Asaas', async () => {
  const config = getBillingConfig(env);
  await assert.rejects(startTrial(noPool, config, 43, 'yearly', consent, 49.9, noProvider), { status: 403 });
  await assert.rejects(startTrial(noPool, config, 42, 'yearly', { ...consent, amount_cents: 4990 }, 49.9, noProvider), { status: 409 });
  await assert.rejects(startTrial(noPool, config, 42, 'yearly', true, 49.9, noProvider), { status: 409 });
  await assert.rejects(startTrial(noPool, config, 42, 'yearly', { ...consent, first_charge_on: '2000-01-01' }, 49.9, noProvider), { status: 409 });
});

test('a carteira esperada é conferida antes de qualquer tentativa; uma chave de outra conta não pode cobrar', async () => {
  const config = getBillingConfig(env);
  await assert.rejects(startTrial(noPool, config, 42, 'yearly', consent, 49.9, async (method, path) => {
    assert.equal(method, 'GET');
    assert.equal(path, '/wallets/');
    return { walletId: '22222222-2222-4222-8222-222222222222' };
  }), { status: 503 });
});

test('checkout real do piloto usa nome e retorno oficiais, valores do servidor e endpoint de produção', async () => {
  const config = getBillingConfig(env);
  const payload = buildManagedCheckout(config, sale, new Date('2026-11-26T15:00:00Z'), 49.9);
  assert.equal(payload.items[0].name, 'InstalarPro Pro anual');
  assert.equal(payload.items[0].value, 538.92);
  assert.equal(new URL(payload.callback.successUrl).origin, 'https://instalarpro.com.br');
  const request = providerClient(config, async (url, options) => {
    assert.equal(url, 'https://api.asaas.com/v3/wallets/');
    assert.equal(options.headers.access_token, env.ASAAS_NEXT_API_KEY);
    return Response.json({ walletId });
  });
  assert.deepEqual(await request('GET', '/wallets/'), { walletId });
});
