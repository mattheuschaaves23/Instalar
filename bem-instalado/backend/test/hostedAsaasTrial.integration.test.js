const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const managed = require('../services/managedAsaasTrial');

const integration = { skip: !process.env.TEST_PGLITE_MODULE };
const sandbox = {
  environment: 'sandbox', selfService: true, accountId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  identityKey: 'a'.repeat(64), webhookToken: 't'.repeat(40), returnOrigin: 'https://preview.example.com',
};
const walletId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const productionReceiver = {
  VERCEL: '1', VERCEL_ENV: 'production', NODE_ENV: 'production',
  ASAAS_NEXT_API_KEY: '$aact_prod_hosted_fixture_only',
  ASAAS_NEXT_EXPECTED_WALLET_ID: walletId, ASAAS_PILOT_ACCOUNT_ID: sandbox.accountId,
  ASAAS_PILOT_RECEIVER_ENABLED: 'true',
  ASAAS_PILOT_WEBHOOK_TOKEN: 'w'.repeat(40), ASAAS_PILOT_IDENTITY_KEY: 'b'.repeat(64),
};
function pilot(enrollment) {
  return managed.getBillingConfig({
    ...productionReceiver, ASAAS_PILOT_ENROLLMENT_ENABLED: String(enrollment),
    ASAAS_PILOT_SANDBOX_VERIFIED: 'true', ASAAS_PILOT_WEBHOOK_VERIFIED: 'true',
    ASAAS_PILOT_SELF_SERVICE: 'true', ASAAS_PILOT_INSTALLER_ID: '1',
  });
}

// No pilot invitation, preapproval or enrollment flags on the public site.
function site(enabled) {
  return managed.getBillingConfig({ ...productionReceiver, ASAAS_PUBLIC_CHECKOUT_ENABLED: String(enabled) });
}

const webhook = {
  id: 'wh_fixture', enabled: true, interrupted: false, apiVersion: 3,
  url: 'https://instalarpro.com.br/api/subscriptions/webhooks/asaas-managed-trial',
};
// Two fictitious customer records, one synthetic CPF. No external requests.
const cpf = '00000000191';

async function database(t) {
  const { PGlite } = require(process.env.TEST_PGLITE_MODULE);
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE TABLE users (id serial PRIMARY KEY, account_type text NOT NULL, deleted_at timestamptz,
      is_admin boolean NOT NULL, email text NOT NULL, email_verified_at timestamptz);
    CREATE TABLE subscriptions (id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users(id), plan text,
      status text, provider text, provider_subscription_id text, billing_method text, expires_at timestamp, updated_at timestamptz);
    CREATE TABLE payments (user_id int NOT NULL REFERENCES users(id), status text, created_at timestamptz DEFAULT NOW());
    INSERT INTO users(account_type, is_admin, email, email_verified_at) VALUES
      ('installer', false, 'user1@example.com', NOW()), ('installer', false, 'user2@example.com', NOW()),
      ('installer', false, 'unverified@example.com', NULL);
  `);
  for (const migration of ['030_asaas_managed_trial.sql', '035_managed_trial_consent.sql', '036_hosted_trial_checkout.sql']) {
    await db.exec(readFileSync(path.join(__dirname, '../db/migrations', migration), 'utf8'));
  }
  const query = async (sql, args) => {
    const result = await db.query(sql, args);
    return { ...result, rowCount: result.rows.length || result.affectedRows || 0 };
  };
  return { query, connect: async () => ({ query, release() {} }) };
}

async function fixture(t, { config = sandbox, plan = 'monthly', customerEmail, consentVersion = managed.HOSTED_CONSENT } = {}) {
  const pool = await database(t);
  const calls = [];
  const checkouts = [];
  const subscriptions = new Map();
  const payments = [];
  const cycle = plan === 'yearly' ? 'YEARLY' : 'MONTHLY';
  const amount = plan === 'yearly' ? 53892 : 4990;
  const terms = {
    accepted: true, consent_version: consentVersion, amount_cents: amount,
    first_charge_on: managed.firstChargeDate(),
  };
  function created(userId, checkoutSession) {
    const id = 'sub_' + userId;
    const customer = 'cus_' + userId;
    subscriptions.set(id, {
      id, customer, checkoutSession, status: 'ACTIVE', cycle, value: amount / 100,
      billingType: 'CREDIT_CARD', creditCard: { creditCardNumber: '1234' }, nextDueDate: terms.first_charge_on,
    });
    payments.push({
      id: 'pay_' + userId, subscription: id, customer, checkoutSession, status: 'PENDING',
      billingType: 'CREDIT_CARD', value: amount / 100, dueDate: terms.first_charge_on,
    });
    return { id: 'evt_' + id, event: 'SUBSCRIPTION_CREATED', subscription: { id, customer, checkoutSession } };
  }

  async function request(method, url, payload) {
    const { pathname, searchParams } = new URL(url, 'https://asaas.example');
    const [, resource, id, child] = pathname.split('/');
    calls.push(method + ' ' + pathname);
    if (method === 'GET' && url === '/wallets/') return { walletId };
    if (method === 'GET' && url === '/myAccount/status/') return { general: 'APPROVED' };
    if (method === 'GET' && url === '/webhooks?limit=100') {
      return { object: 'list', totalCount: 1, hasMore: false,
        data: [{ ...webhook, events: [...managed.REQUIRED_WEBHOOK_EVENTS] }] };
    }
    if (method === 'POST' && url === '/checkouts') {
      checkouts.push(payload);
      return { id: 'co_' + checkouts.length };
    }
    if (method === 'GET' && resource === 'customers' && /^cus_[12]$/.test(id)) {
      return {
        id, cpfCnpj: cpf, name: 'Instalador fictício', email: customerEmail || 'user' + id.at(-1) + '@example.com',
        phone: '110', address: 'Rua fictícia', addressNumber: '1', postalCode: '00000000', province: 'Teste', city: 1,
      };
    }
    if (method === 'GET' && !id && ['subscriptions', 'payments'].includes(resource)) {
      const all = resource === 'subscriptions' ? [...subscriptions.values()] : payments;
      const data = all.filter(item => ['customer', 'checkoutSession', 'externalReference'].every(
        key => !searchParams.has(key) || searchParams.get(key) === item[key]));
      return { data, hasMore: false };
    }
    if (resource === 'subscriptions' && subscriptions.has(id)) {
      const sub = subscriptions.get(id);
      if (method === 'GET' && child === 'payments') {
        return { data: payments.filter(item => item.subscription === id), hasMore: false };
      }
      if (method === 'GET' && !child) return { ...sub };
      if (method === 'DELETE' && !child) {
        subscriptions.set(id, { ...sub, status: 'EXPIRED', deleted: true });
        return { id, deleted: true };
      }
    }
    assert.fail('unexpected provider call: ' + method + ' ' + url);
  }

  return {
    pool, request, calls, checkouts, created, terms, payments, subscriptions,
    start: (userId, consent = terms) => managed.startTrial(pool, config, userId, plan, consent, 49.9, request),
    send: event => managed.handleManagedEvent(pool, config, config.webhookToken,
      { account: { id: config.accountId }, ...event }, request),
    trial: userId => managed.getTrial(pool, config, userId),
    proUsers: async () => (await pool.query("SELECT user_id FROM subscriptions WHERE plan = 'pro'")).rows,
  };
}

test('checkout hospedado: exige aceite exato e e-mail verificado antes de reservar cadastro ou chamar o Asaas',
  integration, async t => {
    const { start, terms, calls, trial } = await fixture(t);
    for (const mismatch of [{ accepted: false }, { amount_cents: 4991 }, { first_charge_on: '2000-01-01' }]) {
      await assert.rejects(start(1, { ...terms, ...mismatch }), { status: 409 });
    }
    await assert.rejects(start(1, { ...terms, consent_version: managed.PILOT_CONSENT }), { status: 403 });
    await assert.rejects(start(3), { status: 403 });
    assert.deepEqual(calls, []);
    assert.equal(await trial(1), null);
    assert.equal(await trial(3), null);
  });

test('checkout hospedado: expiração sem vínculo permite nova tentativa com outra referência',
  integration, async t => {
    const { start, send, trial, proUsers, calls, created } = await fixture(t);
    await start(1);
    const first = await trial(1);
    const expired = { id: 'evt_expired', event: 'CHECKOUT_EXPIRED', checkout: { id: first.checkout_id } };
    await send(expired);
    assert.equal((await trial(1)).state, 'abandoned');
    await start(1);
    await send({ ...expired, id: 'evt_late_expiration' });
    const retry = await trial(1);
    assert.equal(retry.state, 'pending');
    assert.notEqual(retry.reference, first.reference);
    assert.equal(retry.checkout_id, 'co_2');
    assert.equal(retry.identity_digest, null);
    await send(created(1, first.checkout_id));
    assert.deepEqual(calls.filter(call => call.startsWith('DELETE ')), ['DELETE /subscriptions/sub_1']);
    assert.deepEqual(await trial(1), retry);
    assert.deepEqual(await proUsers(), []);
  });

test('checkout hospedado: não perde o contrato original com outra recorrência na mesma sessão',
  integration, async t => {
    const { start, send, trial, calls, created, subscriptions, proUsers } = await fixture(t);
    await start(1);
    await send(created(1, (await trial(1)).checkout_id));
    const original = await trial(1);
    const duplicate = { ...subscriptions.get('sub_1'), id: 'sub_extra' };
    subscriptions.set(duplicate.id, duplicate);
    const event = { id: 'evt_extra', event: 'SUBSCRIPTION_CREATED', subscription: duplicate };
    await send(event);
    await send(event);
    assert.deepEqual(calls.filter(call => call.startsWith('DELETE ')), ['DELETE /subscriptions/sub_extra']);
    assert.deepEqual(await trial(1), original);
    assert.deepEqual(await proUsers(), [{ user_id: 1 }]);
  });

test('checkout hospedado: consulta o detalhe e aguarda se cartão ainda não consta no retorno',
  integration, async t => {
    const { start, trial, send, created, subscriptions, request, pool, calls, proUsers } = await fixture(t);
    await start(1);
    const event = created(1, (await trial(1)).checkout_id);
    const active = subscriptions.get('sub_1');
    subscriptions.set(active.id, { ...active, creditCard: null });
    await assert.rejects(send(event), { status: 502 });
    assert.equal((await trial(1)).state, 'pending');
    assert.deepEqual(await proUsers(), []);
    subscriptions.set(active.id, active);
    const partialList = async (method, url) => url.startsWith('/subscriptions?')
      ? { data: [{ id: active.id, checkoutSession: active.checkoutSession }], hasMore: false }
      : request(method, url);
    const refreshed = await managed.refreshTrial(pool, sandbox, 1, { request: partialList });
    assert.equal(refreshed.state, 'trial');
    await send(event);
    assert.deepEqual(calls.filter(call => call.startsWith('DELETE ')), []);
    assert.deepEqual(await proUsers(), [{ user_id: 1 }]);
  });

test('checkout hospedado: rejeição de validação libera nova tentativa; resposta incerta não duplica POST',
  integration, async t => {
    const { pool, start, terms, trial, calls } = await fixture(t);
    const reject = status => managed.startTrial(pool, sandbox, 1, 'monthly', terms, 49.9,
      managed.providerClient(sandbox, async () => ({ ok: false, status })));
    await assert.rejects(reject(400), { status: 502 });
    assert.equal((await trial(1)).state, 'abandoned');
    await assert.rejects(reject(503), { status: 502 });
    assert.equal((await trial(1)).state, 'pending');
    await assert.rejects(start(1), { status: 409 });
    assert.deepEqual(calls, []);
  });

test('checkout hospedado: vincula uma única vez e cancela apenas a segunda recorrência do mesmo CPF',
  integration, async t => {
    const { start, send, trial, created, checkouts, calls, terms, proUsers } = await fixture(t);
    const checkout = await start(1);
    await assert.rejects(start(1), { status: 409 });
    assert.deepEqual(calls, ['POST /checkouts']);
    assert.equal('customer' in checkouts[0], false);
    assert.equal('customerData' in checkouts[0], false);
    assert.equal(checkout.url, 'https://sandbox.asaas.com/checkoutSession/show?id=co_1');
    const pending = await trial(1);
    assert.equal(pending.hosted, true);
    assert.equal(pending.state, 'pending');
    assert.equal(pending.checkout_id, 'co_1');
    assert.equal(pending.consent_version, managed.HOSTED_CONSENT);
    assert.equal(pending.first_due_on, terms.first_charge_on);
    assert.equal(pending.amount_cents, terms.amount_cents);
    assert.equal(pending.identity_digest, null);
    assert.equal(pending.customer_id, null);
    assert.equal(pending.verified_at, null);
    assert.deepEqual(await proUsers(), []);

    const first = created(1, pending.checkout_id);
    await send(first);
    assert.ok(calls.includes('GET /subscriptions/sub_1'));
    assert.ok(calls.includes('GET /customers/cus_1'));
    assert.ok(calls.includes('GET /subscriptions/sub_1/payments'));
    const original = await trial(1);
    assert.equal(original.state, 'trial');
    assert.equal(original.identity_digest, managed.identityDigest(sandbox, cpf));
    assert.equal(original.customer_id, 'cus_1');
    assert.equal(original.subscription_id, 'sub_1');
    assert.equal(original.pro_until, terms.first_charge_on);
    assert.ok(original.verified_at);
    const beforeReplay = calls.length;
    await send(first);
    assert.equal(calls.length, beforeReplay);
    assert.deepEqual(await proUsers(), [{ user_id: 1 }]);

    await start(2);
    const second = created(2, (await trial(2)).checkout_id);
    await send(second);
    assert.deepEqual(calls.filter(call => call.startsWith('DELETE ')), ['DELETE /subscriptions/sub_2']);
    const cancellation = calls.indexOf('DELETE /subscriptions/sub_2');
    assert.ok(calls.slice(cancellation + 1).includes('GET /subscriptions/sub_2'));
    const afterCancellation = calls.length;
    await send(second);
    assert.equal(calls.length, afterCancellation);
    const duplicate = await trial(2);
    assert.equal(duplicate.state, 'cancelled');
    assert.equal(duplicate.subscription_id, 'sub_2');
    assert.equal(duplicate.customer_id, null);
    assert.equal(duplicate.identity_digest, null);
    assert.equal(duplicate.entitlement_id, null);
    assert.equal(duplicate.pro_until, null);
    assert.equal(duplicate.trial_confirmed, false);
    assert.deepEqual(await trial(1), original);
    assert.deepEqual(await proUsers(), [{ user_id: 1 }]);
  });

test('checkout hospedado: e-mail diferente do verificado cancela a recorrência sem conceder Pro',
  integration, async t => {
    const { start, send, trial, created, calls, proUsers } = await fixture(t, { customerEmail: 'outro@example.com' });
    await start(1);
    await send(created(1, (await trial(1)).checkout_id));
    const rejected = await trial(1);
    assert.equal(rejected.state, 'cancelled');
    assert.equal(rejected.identity_digest, null);
    assert.equal(rejected.customer_id, null);
    assert.deepEqual(await proUsers(), []);
    assert.deepEqual(calls.slice(-2), ['DELETE /subscriptions/sub_1', 'GET /subscriptions/sub_1']);
  });

test('piloto anual simulado: reserva CPF sem cliente, concilia antes do webhook e preserva o período pago ao cancelar',
  integration, async t => {
    const paused = pilot(false);
    const config = pilot(true);
    const { pool, request, calls, checkouts, terms, start, trial, created, payments, send, proUsers } =
      await fixture(t, { config, plan: 'yearly' });
    assert.equal(paused.enrollment, false);
    assert.equal(config.enrollment, true);
    await assert.rejects(start(1), { status: 403 });
    assert.equal(await trial(1), null);

    await managed.approveVerifiedTrial(pool, paused, 1, null, cpf, request);
    const reserved = await trial(1);
    assert.equal(reserved.hosted, true);
    assert.equal(reserved.state, 'eligible');
    assert.equal(reserved.identity_digest, managed.identityDigest(config, cpf));
    assert.ok(reserved.verified_at);
    assert.equal(reserved.customer_id, null);
    await assert.rejects(managed.startTrial(pool, paused, 1, 'yearly', terms, 49.9, request), { status: 503 });
    assert.equal(checkouts.length, 0);

    const checkout = await start(1);
    assert.equal(checkout.url, 'https://asaas.com/checkoutSession/show?id=co_1');
    assert.equal(checkouts.length, 1);
    assert.equal('customer' in checkouts[0], false);
    assert.equal('customerData' in checkouts[0], false);
    assert.equal(checkouts[0].items[0].value, 538.92);
    assert.equal(checkouts[0].subscription.cycle, 'YEARLY');
    assert.equal((await trial(1)).amount_cents, 53892);
    const notice = created(1, (await trial(1)).checkout_id);
    const refreshed = await managed.refreshTrial(pool, config, 1, { request });
    assert.equal(refreshed.state, 'trial');
    assert.ok(calls.includes('GET /subscriptions'));
    assert.equal((await trial(1)).customer_id, 'cus_1');
    assert.deepEqual(await proUsers(), [{ user_id: 1 }]);
    await send(notice);
    assert.deepEqual(await proUsers(), [{ user_id: 1 }]);

    // Move the first installment to today in this isolated database and provider.
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', dateStyle: 'short' }).format(new Date());
    await pool.query('UPDATE asaas_managed_trials SET first_due_on = $1 WHERE user_id = 1', [today]);
    payments[0] = { ...payments[0], dueDate: today, confirmedDate: today, status: 'CONFIRMED' };
    await send({ id: 'evt_annual_payment', event: 'PAYMENT_CONFIRMED', payment: payments[0] });
    const paid = await trial(1);
    assert.equal(paid.state, 'paid');
    const days = (Date.parse(paid.pro_until) - Date.parse(today)) / 86400000;
    assert.ok([365, 366].includes(days));
    const cancelled = await managed.refreshTrial(pool, paused, 1, { request, cancel: true });
    assert.equal(cancelled.state, 'cancelled');
    assert.equal(cancelled.can_cancel, false);
    assert.equal(cancelled.pro_until, paid.pro_until);
    assert.deepEqual(await proUsers(), [{ user_id: 1 }]);
    assert.deepEqual(calls.filter(call => call.startsWith('DELETE ')), ['DELETE /subscriptions/sub_1']);
    await assert.rejects(start(1), { status: 409 });
  });

test('site público simulado: dispensa convite, preserva o vínculo e permite conciliar e cancelar com adesões pausadas',
  integration, async t => {
    const config = site(true);
    const paused = site(false);
    const { pool, request, calls, checkouts, terms, start, trial, created, proUsers } =
      await fixture(t, { config, consentVersion: managed.PUBLIC_CONSENT });
    assert.equal(config.environment, 'production');
    assert.equal(managed.canOfferHosted(config, 1, null), true);
    assert.equal(managed.canOfferHosted(paused, 1, null), false);
    await assert.rejects(start(1, { ...terms, consent_version: managed.HOSTED_CONSENT }), { status: 409 });
    assert.equal(checkouts.length, 0);
    assert.equal(await trial(1), null);
    const checkout = await start(1);
    assert.equal(checkout.url, 'https://asaas.com/checkoutSession/show?id=co_1');
    const preflight = calls.indexOf('GET /webhooks');
    assert.ok(preflight >= 0 && preflight < calls.indexOf('POST /checkouts'));
    assert.equal('customer' in checkouts[0], false);
    assert.equal('customerData' in checkouts[0], false);
    assert.equal(checkouts[0].items[0].value, 49.9);
    const pending = await trial(1);
    assert.equal(pending.consent_version, 'asaas-site-v1');
    assert.equal(pending.state, 'pending');
    assert.equal(pending.customer_id, null);
    assert.equal(pending.identity_digest, null);
    assert.equal(pending.verified_at, null);
    assert.deepEqual(await proUsers(), []);

    await assert.rejects(managed.startTrial(pool, paused, 2, 'monthly', terms, 49.9, request), { status: 503 });
    assert.equal(await trial(2), null);
    assert.equal(checkouts.length, 1);
    await start(2);
    const sendPaused = event => managed.handleManagedEvent(pool, paused, paused.webhookToken,
      { account: { id: paused.accountId }, ...event }, request);
    await sendPaused(created(1, pending.checkout_id));
    const linked = await trial(1);
    assert.equal(linked.state, 'trial');
    assert.equal(linked.customer_id, 'cus_1');
    assert.equal(linked.identity_digest, managed.identityDigest(config, cpf));
    assert.ok(linked.verified_at);
    assert.deepEqual(await proUsers(), [{ user_id: 1 }]);

    await sendPaused(created(2, (await trial(2)).checkout_id));
    assert.deepEqual(calls.filter(call => call.startsWith('DELETE ')), ['DELETE /subscriptions/sub_2']);
    const rejected = await trial(2);
    assert.equal(rejected.state, 'cancelled');
    assert.equal(rejected.identity_digest, null);
    assert.equal(rejected.entitlement_id, null);
    assert.deepEqual(await trial(1), linked);
    assert.deepEqual(await proUsers(), [{ user_id: 1 }]);

    const cancelled = await managed.refreshTrial(pool, paused, 1, { cancel: true, request });
    assert.equal(cancelled.state, 'cancelled');
    assert.equal(cancelled.can_cancel, false);
    assert.ok(calls.includes('DELETE /subscriptions/sub_1'));
    assert.deepEqual(await proUsers(), []);
  });

test('site público simulado: não emite checkout se o webhook estiver inativo, interrompido ou incompleto',
  integration, async t => {
    const config = site(true);
    const { pool, request, checkouts, terms, trial } = await fixture(t, { config, consentVersion: managed.PUBLIC_CONSENT });
    for (const invalid of [
      { enabled: false }, { interrupted: true }, { events: [] }, { apiVersion: 2 }, { url: 'https://example.com/' },
    ]) {
      const unavailable = async (method, url, payload) => {
        const result = await request(method, url, payload);
        if (url !== '/webhooks?limit=100') return result;
        return { ...result, data: [{ ...result.data[0], ...invalid }] };
      };
      await assert.rejects(managed.startTrial(pool, config, 1, 'monthly', terms, 49.9, unavailable), { status: 503 });
    }
    assert.equal(checkouts.length, 0);
    assert.equal(await trial(1), null);
  });

test('site público simulado: CPF inválido ou e-mail divergente do instalador impede vínculo e cancela a recorrência',
  integration, async t => {
    const config = site(true);
    const { pool, start, created, request, calls, trial, proUsers } =
      await fixture(t, { config, consentVersion: managed.PUBLIC_CONSENT });
    const mismatch = async (method, url, payload) => {
      const result = await request(method, url, payload);
      if (url === '/customers/cus_1') return { ...result, cpfCnpj: '00000000000' };
      if (url === '/customers/cus_2') return { ...result, email: 'outro@example.com' };
      return result;
    };
    for (const userId of [1, 2]) {
      await start(userId);
      const event = created(userId, (await trial(userId)).checkout_id);
      await managed.handleManagedEvent(pool, config, config.webhookToken, { account: { id: config.accountId }, ...event }, mismatch);
      const rejected = await trial(userId);
      assert.equal(rejected.state, 'cancelled');
      assert.equal(rejected.identity_digest, null);
      assert.equal(rejected.customer_id, null);
      assert.equal(rejected.entitlement_id, null);
    }
    assert.deepEqual(calls.filter(call => call.startsWith('DELETE ')), ['DELETE /subscriptions/sub_1', 'DELETE /subscriptions/sub_2']);
    assert.deepEqual(await proUsers(), []);
  });
