const assert = require('node:assert/strict');
const test = require('node:test');
const lifecycle = require('../services/subscriptionRollout');
const managed = require('../services/managedAsaasTrial');

const intent = {
  customer_id: 'cus_homologacao', subscription_id: 'sub_homologacao', first_due_on: '2026-12-04',
  plan: 'monthly', amount_cents: 4990, trial_confirmed: false,
};
const providerSub = {
  id: 'sub_homologacao', customer: 'cus_homologacao', status: 'ACTIVE', deleted: false,
  billingType: 'CREDIT_CARD', value: 49.90, cycle: 'MONTHLY', nextDueDate: '2026-12-04',
};
const first = {
  id: 'pay_primeira', customer: providerSub.customer, subscription: providerSub.id,
  billingType: 'CREDIT_CARD', value: 49.90, originalDueDate: '2026-12-04',
  dueDate: '2026-12-04', status: 'CONFIRMED', confirmedDate: '2026-12-04',
};

test('a confirmação do checkout sozinha não concede Pro; uma assinatura verificada libera o teste até o vencimento', () => {
  assert.equal(typeof lifecycle.projectTrialAccess, 'function', 'A projeção de acesso ainda não existe');
  assert.deepEqual(lifecycle.projectTrialAccess(intent, null, [], '2026-11-28'), {
    state: 'pending', trialConfirmed: false, proUntil: null,
  });
  assert.deepEqual(lifecycle.projectTrialAccess(intent, providerSub, [], '2026-11-28'), {
    state: 'trial', trialConfirmed: true, proUntil: '2026-12-04',
  });
});

test('Asaas pode adiantar o próximo vencimento interno sem ter debitado a primeira cobrança', () => {
  const next = { ...providerSub, nextDueDate: '2027-02-04' };
  const pending = { ...first, status: 'PENDING', confirmedDate: null, paymentDate: null };
  assert.deepEqual(lifecycle.projectTrialAccess(intent, next, [pending], '2026-11-27'), {
    state: 'trial', trialConfirmed: true, proUntil: '2026-12-04',
  });
  assert.deepEqual(lifecycle.projectTrialAccess(intent, next, [pending], '2026-12-04'), {
    state: 'unpaid', trialConfirmed: true, proUntil: null,
  });
  for (const invalid of [
    { ...pending, customer: 'cus_outro' },
    { ...pending, deleted: true },
    { ...pending, status: 'OVERDUE' },
    { ...pending, dueDate: '2026-12-03' },
  ]) {
    assert.equal(lifecycle.projectTrialAccess(intent, next, [invalid], '2026-11-27').state, 'review');
  }
  for (const value of [49.90, 1]) {
    assert.equal(lifecycle.projectTrialAccess(intent, next, [pending, {
      ...pending, value, id: 'pay_adiantada', originalDueDate: '2026-12-02', dueDate: '2026-12-02',
    }], '2026-11-27').state, 'review');
  }
});

test('cobrança pendente, recusada, anterior ao vencimento ou de outra assinatura não estende Pro', () => {
  const started = { ...intent, trial_confirmed: true };
  for (const invalid of [
    { ...first, status: 'PENDING' },
    { ...first, status: 'OVERDUE' },
    { ...first, confirmedDate: '2026-12-03' },
    { ...first, confirmedDate: null },
    { ...first, value: 49.91 },
    { ...first, billingType: 'PIX' },
    { ...first, subscription: 'sub_outra' },
  ]) {
    assert.deepEqual(lifecycle.projectTrialAccess(started, providerSub, [invalid], '2026-12-05'),
      { state: 'unpaid', trialConfirmed: true, proUntil: null });
  }
});

test('a confirmação tardia não encobre débito antecipado ou datas de pagamento incoerentes', () => {
  const started = { ...intent, trial_confirmed: true };
  for (const fields of [
    { clientPaymentDate: '2026-12-01', paymentDate: '2026-12-01' },
    { clientPaymentDate: '2026-12-01' },
    { paymentDate: '2026-12-01' },
    { paymentDate: '2026-12-08' },
    { paymentDate: 'inválida' },
    { dueDate: '2026-12-03' },
  ]) {
    const payment = { ...first, ...fields };
    for (const today of ['2026-12-04', '2026-12-05']) {
      assert.deepEqual(lifecycle.projectTrialAccess(started, providerSub, [payment], today),
        { state: 'unpaid', trialConfirmed: true, proUntil: null });
    }
  }
});

test('cancelamento antes do primeiro aviso, sem a parcela removida, não fica em revisão', () => {
  const cancelled = { ...providerSub, deleted: true, status: 'EXPIRED', nextDueDate: '2027-01-04' };
  const result = lifecycle.projectTrialAccess(intent, cancelled, [], '2026-11-28');
  assert.deepEqual(result, { state: 'cancelled', trialConfirmed: false, proUntil: null });
  assert.equal(managed.summarizeTrial({ ...intent, state: result.state }).can_cancel, false);
  assert.equal(lifecycle.projectTrialAccess(intent, { ...cancelled, customer: 'cus_outro' }, [], '2026-11-28').state, 'review');
});

test('débito confirmado libera o ciclo certo; nunca soma duas vezes o mesmo pagamento', () => {
  assert.deepEqual(lifecycle.projectTrialAccess(intent, providerSub, [first, first], '2026-12-04'),
    { state: 'paid', trialConfirmed: true, proUntil: '2027-01-04' });
  const renew = { ...first, id: 'pay_segunda', originalDueDate: '2027-01-04', confirmedDate: '2027-01-04' };
  const next = { ...providerSub, nextDueDate: '2027-02-04' };
  assert.deepEqual(lifecycle.projectTrialAccess({ ...intent, trial_confirmed: true }, next, [renew, first], '2027-01-04'),
    { state: 'paid', trialConfirmed: true, proUntil: '2027-02-04' });
});

test('cancelamento sem débito encerra o teste; com débito mantém só o ciclo quitado; estorno retira o ciclo', () => {
  const started = { ...intent, trial_confirmed: true };
  const cancelled = { ...providerSub, deleted: true, status: 'EXPIRED' };
  assert.deepEqual(lifecycle.projectTrialAccess(started, cancelled, [], '2026-11-28'),
    { state: 'cancelled', trialConfirmed: true, proUntil: null });
  assert.deepEqual(lifecycle.projectTrialAccess(started, cancelled, [first], '2026-12-05'),
    { state: 'cancelled', trialConfirmed: true, proUntil: '2027-01-04' });
  assert.deepEqual(lifecycle.projectTrialAccess(started, cancelled, [{ ...first, status: 'REFUNDED' }], '2026-12-05'),
    { state: 'cancelled', trialConfirmed: true, proUntil: null });
});

test('ciclo anual usa uma cobrança de R$ 538,92 e acerta fevereiro bissexto', () => {
  const annual = { ...intent, plan: 'yearly', amount_cents: 53892, first_due_on: '2028-02-29' };
  const subscription = { ...providerSub, value: 538.92, cycle: 'YEARLY', nextDueDate: '2028-02-29' };
  const payment = { ...first, value: 538.92, originalDueDate: '2028-02-29', dueDate: '2028-02-29', confirmedDate: '2028-02-29' };
  assert.deepEqual(lifecycle.projectTrialAccess(annual, subscription, [payment], '2028-02-29'),
    { state: 'paid', trialConfirmed: true, proUntil: '2029-02-28' });
});

test('contrato divergente do preço, ciclo, titular ou primeiro vencimento fica em revisão sem Pro', () => {
  for (const bad of [
    { ...providerSub, nextDueDate: '2026-12-03' },
    { ...providerSub, value: 1 },
    { ...providerSub, cycle: 'YEARLY' },
    { ...providerSub, customer: 'cus_outro' },
  ]) {
    assert.deepEqual(lifecycle.projectTrialAccess(intent, bad, [], '2026-11-28'),
      { state: 'review', trialConfirmed: false, proUntil: null });
  }
});

test('a revisão bloqueia acesso quando o Asaas adianta o vencimento de um teste já ativo', () => {
  const started = { ...intent, trial_confirmed: true };
  const early = { ...providerSub, nextDueDate: '2026-12-02' };
  assert.deepEqual(lifecycle.projectTrialAccess(started, early, [], '2026-11-28'),
    { state: 'review', trialConfirmed: true, proUntil: null });
});

const configEnv = {
  VERCEL: '1', VERCEL_ENV: 'preview', NODE_ENV: 'production',
  ASAAS_MANAGED_TRIAL_SANDBOX: 'true',
  ASAAS_MANAGED_TRIAL_ISOLATED_DB: 'true',
  ASAAS_TRIAL_SANDBOX_API_KEY: '$aact_hmlg_fixture_key_for_tests_only',
  ASAAS_MANAGED_TRIAL_WEBHOOK_TOKEN: 'fixture_token_for_tests_at_least_32_chars',
  ASAAS_MANAGED_TRIAL_ACCOUNT_ID: '11111111-1111-4111-8111-111111111111',
  ASAAS_MANAGED_TRIAL_IDENTITY_KEY: 'c'.repeat(64),
  ASAAS_MANAGED_TRIAL_RETURN_ORIGIN: 'https://instalapro-fixture.vercel.app',
};

function mockSandboxOffer(t, env = configEnv) {
  const config = managed.getManagedTrialConfig(env);
  t.mock.method(managed, 'getBillingConfig', () => config);
  const previous = process.env.ASAAS_MANAGED_TRIAL_SANDBOX;
  process.env.ASAAS_MANAGED_TRIAL_SANDBOX = 'true';
  t.after(() => {
    if (previous == null) delete process.env.ASAAS_MANAGED_TRIAL_SANDBOX;
    else process.env.ASAAS_MANAGED_TRIAL_SANDBOX = previous;
  });
  return config;
}

test('instalador sem cliente no Asaas recebe oferta hospedada e envia o aceite completo no sandbox',
  t => hostedOfferContract(t, mockSandboxOffer(t, { ...configEnv, ASAAS_MANAGED_TRIAL_SELF_SERVICE: 'true' })));

test('site: oferta sem convite usa a versão pública e não expõe dados do recebedor', async t => {
  const config = managed.getBillingConfig({
    NODE_ENV: 'production', VERCEL: '1', VERCEL_ENV: 'production',
    ASAAS_PUBLIC_CHECKOUT_ENABLED: 'true', ASAAS_PILOT_RECEIVER_ENABLED: 'true',
    ASAAS_NEXT_API_KEY: '$aact_prod_fixture_key_for_tests_only',
    ASAAS_NEXT_EXPECTED_WALLET_ID: '22222222-2222-4222-8222-222222222222',
    ASAAS_PILOT_ACCOUNT_ID: configEnv.ASAAS_MANAGED_TRIAL_ACCOUNT_ID,
    ASAAS_PILOT_WEBHOOK_TOKEN: 'prod_fixture_token_for_tests_at_least_32_chars',
    ASAAS_PILOT_IDENTITY_KEY: 'a'.repeat(64),
  });
  t.mock.method(managed, 'getBillingConfig', () => config);
  const previous = process.env.VERCEL;
  process.env.VERCEL = '1';
  t.after(() => {
    if (previous == null) delete process.env.VERCEL;
    else process.env.VERCEL = previous;
  });
  await hostedOfferContract(t, config);
});

async function hostedOfferContract(t, config) {
  const pool = require('../config/database');
  const { getSubscription, createTrialCheckout } = require('../controllers/subscriptionController');
  const req = { userId: 17, user: { is_admin: false, account_type: 'installer', email: 'privado@example.com' } };
  const firstCharge = managed.firstChargeDate();
  t.mock.method(managed, 'firstChargeDate', () => firstCharge);
  let trial = null;
  t.mock.method(managed, 'getTrial', async () => trial);
  t.mock.method(managed, 'hasEarlierBilling', async () => false);
  const query = async sql => {
    if (sql.startsWith('BEGIN') || sql === 'COMMIT' || sql === 'ROLLBACK') return;
    if (sql.includes('FROM payments')) return { rows: [] };
    if (sql.includes('FROM users')) return { rows: [req.user] };
    if (sql.includes('FROM subscriptions')) return { rows: [{ status: 'active', plan: 'free' }] };
    if (sql.includes('FROM clients')) return { rows: [{}] };
    assert.fail('Consulta inesperada: ' + sql);
  };
  t.mock.method(pool, 'query', query);
  t.mock.method(pool, 'connect', async () => ({ query, release() {} }));

  const view = await getSubscription(req, { json: body => body });
  const offer = view.offer_preview;
  assert.equal(view.plan_access.is_pro, false);
  assert.equal(offer.self_service, true);
  assert.equal(offer.checkout_environment, config.environment);
  assert.equal(offer.checkout_available, true);
  assert.equal(offer.previous_billing, false);
  assert.equal(offer.managed_trial, null);
  assert.equal(offer.consent_version, config.publicCheckout ? 'asaas-site-v1' : managed.HOSTED_CONSENT);
  assert.equal(offer.first_charge_on, firstCharge);
  assert.equal(offer.trial_days, 7);
  assert.equal(offer.options.monthly.amount, view.pricing.amount);
  assert.ok(offer.options.yearly.amount > offer.options.monthly.amount);

  const amount = offer.options.yearly.amount;
  const body = Object.freeze({
    plan: 'yearly', accepted: true, consent_version: offer.consent_version,
    amount_cents: Math.round(amount * 100), first_charge_on: offer.first_charge_on,
  });
  const origin = config.publicCheckout ? 'https://asaas.com' : 'https://sandbox.asaas.com';
  const checkout = { url: origin + '/checkoutSession/show?id=co_fixture', amount, first_charge_on: firstCharge };
  const start = t.mock.method(managed, 'startTrial', async () => checkout);
  const res = {
    set(key, value) { this[key] = value; },
    status(code) { this.statusCode = code; return this; },
    json: data => data,
  };
  const created = await createTrialCheckout({ ...req, body }, res);
  assert.equal(res.statusCode, 201);
  assert.equal(res['Cache-Control'], 'no-store');
  assert.deepEqual(created, checkout);
  assert.equal(start.mock.callCount(), 1);
  const [db, billing, ...terms] = start.mock.calls[0].arguments;
  assert.ok(db === pool && billing === config);
  assert.deepEqual(terms, [req.userId, 'yearly', body, view.pricing.amount]);

  trial = {
    hosted: true, state: 'pending', plan: 'yearly', first_due_on: firstCharge, consented_at: new Date(),
    checkout_id: 'co_fixture', customer_id: null, identity_digest: null, reference: 'referencia-interna',
  };
  const pending = await getSubscription(req, { json: data => data });
  assert.equal(pending.offer_preview.checkout_available, false);
  assert.equal(pending.offer_preview.managed_trial.state, 'pending');
  assert.equal(pending.offer_preview.managed_trial.checkout_url, checkout.url);
  assert.equal(pending.plan_access.is_pro, false);
  const serialized = JSON.stringify([view, created, pending]);
  assert.doesNotMatch(serialized, /customer_id|identity_digest|referencia-interna/);
  for (const secret of [config.apiKey, config.webhookToken, config.identityKey, config.accountId, req.user.email]) {
    assert.equal(serialized.includes(secret), false);
  }
}

test('um estorno no meio da leitura não mistura o acesso anterior com o novo estado da assinatura', async (t) => {
  const pool = require('../config/database');
  const { getSubscription } = require('../controllers/subscriptionController');
  mockSandboxOffer(t);
  let paid = true;
  let released = 0;
  const query = async (sql, snapshot = paid) => {
    if (sql.includes('FROM payments')) return { rows: [] };
    if (sql.includes('FROM users')) return { rows: [{ is_admin: false }] };
    if (sql.includes('FROM subscriptions')) return { rows: [{ provider: managed.PROVIDER,
      status: 'active', plan: snapshot ? 'pro' : 'free', expires_at: snapshot ? '2099-01-01T03:00:00Z' : null }] };
    if (sql.includes('FROM clients')) {
      paid = false; // the webhook commits on a separate connection
      return { rows: [{}] };
    }
    if (sql.includes('FROM asaas_managed_trials')) return { rows: [{
      state: snapshot ? 'paid' : 'unpaid', plan: 'monthly', pro_until: snapshot ? '2099-01-01' : null,
    }] };
    throw new Error('Consulta inesperada');
  };
  t.mock.method(pool, 'query', (sql) => query(sql));
  t.mock.method(pool, 'connect', async () => {
    let snapshot;
    return {
      async query(sql) {
        if (sql === 'BEGIN ISOLATION LEVEL REPEATABLE READ') { snapshot = paid; return; }
        if (sql === 'COMMIT' || sql === 'ROLLBACK') return;
        return query(sql, snapshot);
      },
      release() { released++; },
    };
  });
  for (const active of [true, false]) {
    const result = await getSubscription({ userId: 1 }, { json: (body) => body });
    assert.equal(result.offer_preview.managed_trial.state, active ? 'paid' : 'unpaid');
    assert.equal(result.plan_access.is_pro, active);
    assert.equal(Boolean(result.expires_at), active);
  }
  assert.equal(released, 2);
});

test('checkout de homologação não usa credencial de produção nem é habilitado no site oficial', () => {
  assert.equal(typeof managed.getManagedTrialConfig, 'function', 'Falta a trava do ambiente');
  assert.equal(managed.getManagedTrialConfig(configEnv)?.environment, 'sandbox');
  assert.equal(managed.getManagedTrialConfig({ ...configEnv, VERCEL_ENV: 'production' }), null);
  assert.equal(managed.getManagedTrialConfig({ ...configEnv, ASAAS_TRIAL_SANDBOX_API_KEY: '$aact_prod_fixture_for_tests_only' }), null);
  assert.equal(managed.getManagedTrialConfig({ ...configEnv, ASAAS_MANAGED_TRIAL_ACCOUNT_ID: '' }), null);
  assert.equal(managed.getManagedTrialConfig({ ...configEnv, ASAAS_MANAGED_TRIAL_RETURN_ORIGIN: 'https://instalarpro.com.br' }), null);
});

test('aviso da conta nova precisa ter token e conta esperada; payload antigo não autoriza nada', () => {
  const config = managed.getManagedTrialConfig(configEnv);
  const event = { id: 'evt_exemplo&1982', event: 'PAYMENT_CONFIRMED', account: { id: config.accountId } };
  assert.equal(managed.isTrustedBillingEvent(config, config.webhookToken, event), true);
  assert.equal(managed.isTrustedBillingEvent(config, 'token_errado', event), false);
  assert.equal(managed.isTrustedBillingEvent(config, config.webhookToken, { ...event, account: { id: 'outra' } }), false);
});

test('checkout pré-associa o cadastro conferido, preserva o preço anual e só retorna para o Preview', () => {
  const config = managed.getManagedTrialConfig(configEnv);
  const checkout = managed.buildManagedCheckout(config, {
    plan: 'yearly', reference: 'instalapro-fixture', customer_id: 'cus_homologacao',
  }, new Date('2026-11-26T15:00:00Z'));
  assert.equal(checkout.customer, 'cus_homologacao');
  assert.deepEqual(checkout.billingTypes, ['CREDIT_CARD']);
  assert.deepEqual(checkout.subscription, { cycle: 'YEARLY', nextDueDate: '2026-12-04' });
  assert.equal(checkout.items[0].value, 538.92);
  assert.equal(new URL(checkout.callback.successUrl).origin, 'https://instalapro-fixture.vercel.app');
});
