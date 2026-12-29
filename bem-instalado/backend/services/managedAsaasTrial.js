const { createHmac, randomUUID, timingSafeEqual } = require('node:crypto');
const { firstChargeDate, makeCheckout, parseCheckoutLink } = require('../scripts/asaasTrialSandbox');
const { projectTrialAccess, readAsaasWalletId } = require('./subscriptionRollout');
const { getOfferPrices } = require('./subscriptionOffer');

const PROVIDER = 'asaas_trial_v2';
const SANDBOX_API = 'https://api-sandbox.asaas.com/v3';
const PRODUCTION_API = 'https://api.asaas.com/v3';
const PILOT_CONSENT = 'asaas-pilot-v2';
const HOSTED_CONSENT = 'asaas-hosted-v1';
const PUBLIC_CONSENT = 'asaas-site-v1';
const REQUIRED_WEBHOOK_EVENTS = Object.freeze([
  'CHECKOUT_PAID', 'CHECKOUT_CANCELED', 'CHECKOUT_EXPIRED', 'SUBSCRIPTION_CREATED',
  'SUBSCRIPTION_INACTIVATED', 'SUBSCRIPTION_DELETED', 'PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED',
  'PAYMENT_OVERDUE', 'PAYMENT_REFUNDED', 'PAYMENT_CREDIT_CARD_CAPTURE_REFUSED',
]);
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const ID = /^[A-Za-z0-9_-]{1,120}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const EVENT = /^(CHECKOUT_(CREATED|PAID|CANCELED|EXPIRED)|SUBSCRIPTION_(CREATED|UPDATED|INACTIVATED|DELETED)|PAYMENT_(CREATED|UPDATED|CONFIRMED|RECEIVED|OVERDUE|DELETED|RESTORED|REFUNDED|PARTIALLY_REFUNDED|CHARGEBACK_\w+|CREDIT_CARD_CAPTURE_REFUSED|.*RISK_ANALYSIS))$/;
const saoPaulo = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' });
const SELECT_TRIAL = `SELECT idata.*, to_char(first_due_on, 'YYYY-MM-DD') AS first_due_on,
  to_char(pro_until, 'YYYY-MM-DD') AS pro_until FROM asaas_managed_trials AS idata`;

function getManagedTrialConfig(env) {
  // Neither a preview flag nor Sandbox credentials may create a real charge.
  const isTest = env.VERCEL ? env.VERCEL_ENV === 'preview' : ['development', 'test'].includes(env.NODE_ENV);
  if (!isTest || env.VERCEL_ENV === 'production' || env.ASAAS_MANAGED_TRIAL_SANDBOX !== 'true' ||
      env.ASAAS_MANAGED_TRIAL_ISOLATED_DB !== 'true') return null;
  const apiKey = env.ASAAS_TRIAL_SANDBOX_API_KEY;
  const webhookToken = env.ASAAS_MANAGED_TRIAL_WEBHOOK_TOKEN;
  const accountId = env.ASAAS_MANAGED_TRIAL_ACCOUNT_ID;
  const identityKey = env.ASAAS_MANAGED_TRIAL_IDENTITY_KEY;
  if (!/^\$aact_hmlg_[A-Za-z0-9_+/=-]{12,}$/.test(apiKey || '') ||
      !/^[!-~]{32,255}$/.test(webhookToken || '') || apiKey === webhookToken ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(accountId || '') ||
      !/^[a-f0-9]{64}$/i.test(identityKey || '')) return null;
  let returnUrl;
  try { returnUrl = new URL(env.ASAAS_MANAGED_TRIAL_RETURN_ORIGIN); } catch { return null; }
  if (returnUrl.protocol !== 'https:' || returnUrl.username || returnUrl.password ||
      returnUrl.href !== returnUrl.origin + '/' ||
      ['instalarpro.com.br', 'www.instalarpro.com.br', 'instalar-sigma.vercel.app', 'app.instalarpro.com.br'].includes(returnUrl.hostname)) return null;
  return { environment: 'sandbox', apiKey, webhookToken, accountId, identityKey, returnOrigin: returnUrl.origin,
    selfService: env.ASAAS_MANAGED_TRIAL_SELF_SERVICE === 'true' };
}

// Expanding beyond the first pilot needs a separate, explicit approval.
// Malformed or ambiguous configuration pauses signups, not cancellations.
function authorizedPilotIds(env) {
  const list = env.ASAAS_PILOT_INSTALLER_IDS;
  const single = env.ASAAS_PILOT_INSTALLER_ID;
  if (list !== undefined && (single || env.ASAAS_PILOT_FIRST_PAYMENT_VERIFIED !== 'true')) return [];
  const ids = list === undefined ? [single] : list.split(',').map(value => value.trim());
  if (ids.length > 20 || new Set(ids).size !== ids.length ||
      ids.some(id => !/^[1-9]\d{0,9}$/.test(id || '') || Number(id) > 2147483647)) return [];
  return ids.map(Number);
}

function getBillingConfig(env) {
  if (env.VERCEL !== '1' || env.VERCEL_ENV !== 'production' || env.NODE_ENV !== 'production') {
    return getManagedTrialConfig(env);
  }
  const { ASAAS_NEXT_API_KEY: apiKey, ASAAS_NEXT_EXPECTED_WALLET_ID: walletId,
    ASAAS_PILOT_ACCOUNT_ID: accountId, ASAAS_PILOT_WEBHOOK_TOKEN: webhookToken,
    ASAAS_PILOT_IDENTITY_KEY: identityKey } = env;

  if (env.ASAAS_PILOT_RECEIVER_ENABLED !== 'true' ||
      !/^\$aact_prod_[A-Za-z0-9_+/=-]{12,}$/.test(apiKey || '') ||
      apiKey === env.ASAAS_API_KEY ||
      !UUID.test(walletId || '') || !UUID.test(accountId || '') ||
      !/^[!-~]{32,255}$/.test(webhookToken || '') || apiKey === webhookToken ||
      webhookToken === env.ASAAS_WEBHOOK_TOKEN || webhookToken === env.ASAAS_MANAGED_TRIAL_WEBHOOK_TOKEN ||
      !/^[a-f0-9]{64}$/i.test(identityKey || '') || identityKey.toLowerCase() === env.ASAAS_MANAGED_TRIAL_IDENTITY_KEY?.toLowerCase()) return null;
  const installerIds = authorizedPilotIds(env);
  const publicCheckout = env.ASAAS_PUBLIC_CHECKOUT_ENABLED === 'true';
  return {
    environment: 'production', apiKey, walletId, accountId, webhookToken, identityKey,
    returnOrigin: 'https://instalarpro.com.br',
    publicCheckout,
    selfService: publicCheckout || env.ASAAS_PILOT_SELF_SERVICE === 'true',
    installerIds,
    enrollment: installerIds.length > 0 && env.ASAAS_PILOT_ENROLLMENT_ENABLED === 'true' &&
      env.ASAAS_PILOT_SANDBOX_VERIFIED === 'true' && env.ASAAS_PILOT_WEBHOOK_VERIFIED === 'true',
  };
}

function canStartManagedTrial(config, userId) {
  return Boolean(config && (config.environment !== 'production' ||
    (config.enrollment && config.installerIds.includes(Number(userId)))));
}

// Only the hosted checkout can accept a new installer without a pilot invite.
// The pilot and prelinked-customer paths keep their independent restrictions.
function canOfferHosted(config, userId, trial) {
  if (!config?.selfService || (!config.publicCheckout && !canStartManagedTrial(config, userId))) return false;
  const open = config.environment === 'sandbox' || config.publicCheckout === true;
  if (!trial) return open;
  return trial.hosted === true && !trial.customer_id && !trial.subscription_id &&
    ['eligible', 'abandoned'].includes(trial.state) &&
    (open || Boolean(trial.identity_digest && trial.verified_at));
}

async function assertProductionDestination(config, request) {
  if (config.environment !== 'production') return;
  if (readAsaasWalletId(await request('GET', '/wallets/')) !== config.walletId.toLowerCase()) {
    throw new BillingError(503, 'Carteira do Asaas diferente da esperada. Contratação pausada.');
  }
  const status = await request('GET', '/myAccount/status/');
  if (status?.general !== 'APPROVED') throw new BillingError(503, 'A conta de recebimento ainda não está aprovada.');
  if (config.publicCheckout) {
    const hooks = await request('GET', '/webhooks?limit=100');
    const endpoint = config.returnOrigin + '/api/subscriptions/webhooks/asaas-managed-trial';
    const ready = Array.isArray(hooks?.data) && hooks.data.some(hook =>
      hook?.url === endpoint && hook.enabled === true && hook.interrupted === false &&
      hook.apiVersion === 3 && Array.isArray(hook.events) &&
      REQUIRED_WEBHOOK_EVENTS.every(event => hook.events.includes(event)));
    if (!ready) throw new BillingError(503, 'Confirmação de assinaturas indisponível. Tente novamente mais tarde.');
  }
}

function isTrustedBillingEvent(config, token, event) {
  if (!config || typeof token !== 'string' || token.length > 255 || !event ||
      event.account?.id !== config.accountId || !/^[A-Za-z0-9_&-]{1,180}$/.test(event.id || '')) return false;
  const actual = Buffer.from(token);
  const expected = Buffer.from(config.webhookToken);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function identityDigest(config, cpf) {
  if (typeof cpf !== 'string' || !/^\d{11}$|^\d{3}\.\d{3}\.\d{3}-\d{2}$/.test(cpf)) {
    throw new BillingError(422, 'Documento inválido para a conferência.');
  }
  const digits = cpf.replace(/\D/g, '');
  if (/^(\d)\1{10}$/.test(digits)) throw new BillingError(422, 'Documento inválido para a conferência.');
  for (const n of [9, 10]) {
    const sum = [...digits.slice(0, n)].reduce((acc, digit, idx) => acc + Number(digit) * (n + 1 - idx), 0);
    if ((sum * 10 % 11) % 10 !== Number(digits[n])) throw new BillingError(422, 'Documento inválido para a conferência.');
  }
  const namespace = config.environment === 'production' ? 'production' : 'sandbox';
  return createHmac('sha256', Buffer.from(config.identityKey, 'hex')).update('asaas-' + namespace + ':cpf:' + digits).digest('hex');
}

function validateCheckoutCustomer(config, customer, customerId, expectedDigest) {
  if (customer?.id !== customerId || customer.deleted || identityDigest(config, customer.cpfCnpj) !== expectedDigest) {
    throw new BillingError(422, 'O cadastro no Asaas diverge da identidade conferida pelo operador.');
  }
  const filled = (value) => typeof value === 'string' && value.trim().length > 0;
  const missing = [];
  if (!filled(customer.name)) missing.push('nome');
  if (!filled(customer.email) || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(customer.email.trim())) missing.push('e-mail');
  // Asaas already normalizes phone numbers; the linked checkout requires
  // this field to be present, not a second local format rule.
  if (!filled(customer.phone)) missing.push('telefone');
  if (!filled(customer.address) || !filled(customer.addressNumber) || !filled(customer.province) ||
      !filled(customer.postalCode) || !/^\d{8}$/.test(customer.postalCode.replace(/\D/g, '')) ||
      !Number.isSafeInteger(customer.city) || customer.city <= 0) missing.push('endereço completo');
  if (missing.length) throw new BillingError(422, 'Complete no Asaas os dados do cadastro: ' + missing.join(', ') + '.');
}

async function approveVerifiedTrial(db, config, userId, customerId, verifiedCpf, request = providerClient(config)) {
  const hosted = customerId === null && config.selfService === true;
  if (!Number.isSafeInteger(userId) || userId < 1 || (!hosted && !providerId(customerId, 'cus_'))) {
    throw new BillingError(400, 'Identificador de instalador ou cliente de teste inválido.');
  }
  if (config.environment === 'production') {
    if (!config.installerIds.includes(userId)) throw new BillingError(403, 'Apenas o instalador autorizado pode aderir ao piloto.');
    if (hosted && config.enrollment) throw new BillingError(409, 'Pause as adesões antes de reservar uma identidade.');
    await assertProductionDestination(config, request);
  }
  const digest = identityDigest(config, verifiedCpf);
  if (hosted) {
    const { rowCount } = await db.query(`INSERT INTO asaas_managed_trials (account_id, user_id, identity_digest, hosted)
      SELECT $1, id, $3, TRUE FROM users WHERE id = $2 AND account_type = 'installer'
        AND email_verified_at IS NOT NULL AND deleted_at IS NULL AND NOT is_admin
      ON CONFLICT DO NOTHING`, [config.accountId, userId, digest]);
    if (!rowCount) throw new BillingError(409, 'Verifique a conta de instalador e a disponibilidade do teste.');
    return;
  }
  const customer = await request('GET', '/customers/' + customerId);
  validateCheckoutCustomer(config, customer, customerId, digest);
  const { rowCount } = await db.query(`INSERT INTO asaas_managed_trials (account_id, user_id, identity_digest, customer_id)
    SELECT $1, id, $3, $4 FROM users WHERE id = $2 AND account_type = 'installer' AND deleted_at IS NULL AND NOT is_admin
    ON CONFLICT DO NOTHING`, [config.accountId, userId, digest, customerId]);
  if (!rowCount) throw new BillingError(409, 'Identidade ou cadastro já reservado, ou instalador de teste não encontrado.');
}

function buildManagedCheckout(config, trial, now, monthlyPrice) {
  const hosted = trial.hosted === true && config.selfService === true && !trial.customer_id;
  if (!['monthly', 'yearly'].includes(trial.plan) || (!hosted && !/^cus_[A-Za-z0-9_-]{1,115}$/.test(trial.customer_id))) {
    throw new BillingError(422, 'Dados do checkout de teste inválidos.');
  }
  const payload = makeCheckout(trial.plan === 'yearly' ? 'anual' : 'mensal', now, trial.reference, monthlyPrice);
  if (config.environment === 'production') {
    payload.items[0].name = trial.plan === 'yearly' ? 'InstalarPro Pro anual' : 'InstalarPro Pro mensal';
  }
  // Omitting both customer fields makes Asaas collect the payer's data.
  if (!hosted) payload.customer = trial.customer_id;
  payload.callback = Object.fromEntries(['success', 'cancel', 'expired'].map((state) => [
    state + 'Url', new URL('/subscription?trial_checkout=' + state, config.returnOrigin).href,
  ]));
  return payload;
}

class BillingError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function providerClient(config, fetchImpl = fetch) {
  const api = config.environment === 'production' ? PRODUCTION_API : SANDBOX_API;
  return async (method, path, body) => {
    const response = await fetchImpl(api + path, {
      method, redirect: 'error', signal: AbortSignal.timeout(6500),
      headers: { accept: 'application/json', 'content-type': 'application/json',
        'user-agent': 'InstalarPro-Trial/1.0', access_token: config.apiKey },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!response.ok) {
      const error = new BillingError(502, 'Não foi possível consultar o Asaas. Confira o status antes de repetir.');
      error.providerStatus = response.status;
      throw error;
    }
    return response.json();
  };
}

async function transaction(pool, work) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const result = await work(db);
    await db.query('COMMIT');
    return result;
  } catch (error) {
    await db.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { db.release(); }
}

async function getTrial(db, config, userId) {
  const { rows } = await db.query(SELECT_TRIAL + ' WHERE account_id = $1 AND user_id = $2', [config.accountId, userId]);
  return rows[0] || null;
}

function summarizeTrial(trial, now = new Date(), config = null) {
  if (!trial) return null;
  let state = trial.state;
  if (['trial', 'paid'].includes(state) && (!trial.pro_until || trial.pro_until <= saoPaulo.format(now))) state = 'unpaid';
  return { state, plan: trial.plan, first_due_on: trial.first_due_on, pro_until: trial.pro_until,
    checkout_url: state === 'pending' && trial.checkout_id &&
      new Date(trial.consented_at).getTime() + 30 * 60_000 > now.getTime()
      ? parseCheckoutLink({ id: trial.checkout_id }, config?.environment === 'production') : null,
    can_cancel: Boolean(trial.subscription_id || trial.checkout_id) && !['eligible', 'cancelled', 'abandoned'].includes(state) };
}

// The payment history only shows recent attempts. Age alone cannot establish
// that a payment or an old recurring contract was cancelled by the provider.
async function hasEarlierBilling(db, userId) {
  const { rowCount } = await db.query(`
    SELECT 1 WHERE
      EXISTS (SELECT 1 FROM payments WHERE user_id = $1 AND status = 'pending')
      OR EXISTS (SELECT 1 FROM subscriptions WHERE user_id = $1 AND (
        provider_subscription_id IS NOT NULL OR
        (plan IN ('pro','monthly') AND status = 'active' AND (expires_at IS NULL OR expires_at > NOW()))
      ))
      OR EXISTS (SELECT 1 FROM asaas_managed_trials WHERE user_id = $1
        AND state NOT IN ('eligible', 'cancelled', 'abandoned'))`, [userId]);
  return rowCount > 0;
}

async function startTrial(pool, config, userId, plan, accepted, monthlyPrice, request = providerClient(config)) {
  if (!['monthly', 'yearly'].includes(plan)) throw new BillingError(400, 'Escolha um plano válido.');
  const hosted = config.publicCheckout === true || (config.selfService === true && accepted?.consent_version === HOSTED_CONSENT);
  const version = config.publicCheckout ? PUBLIC_CONSENT : hosted ? HOSTED_CONSENT : PILOT_CONSENT;
  if (config.environment === 'production' && !config.publicCheckout) {
    if (!config.enrollment) throw new BillingError(503, 'Novas assinaturas estão pausadas.');
    if (!canStartManagedTrial(config, userId)) throw new BillingError(403, 'A assinatura ainda não está disponível para esta conta.');
  }
  if (config.environment === 'production' || hosted) {
    const prices = getOfferPrices(monthlyPrice);
    const expectedCents = plan === 'yearly' ? prices.yearlyCents : prices.monthlyCents;
    if (accepted?.accepted !== true || accepted.consent_version !== version ||
        accepted.amount_cents !== expectedCents || accepted.first_charge_on !== firstChargeDate()) {
      throw new BillingError(409, 'Atualize a página e confirme a data e o valor da cobrança recorrente.');
    }
    await assertProductionDestination(config, request);
  } else if (accepted !== true && accepted?.accepted !== true) {
    throw new BillingError(400, 'Escolha o plano e confirme o teste.');
  }
  // This GET cannot create a checkout. Keep it outside the transaction so a
  // slow provider does not occupy the production database connection.
  const candidate = await getTrial(pool, config, userId);
  if (candidate && candidate.state !== 'eligible' && !(hosted && candidate.state === 'abandoned')) {
    throw new BillingError(409, 'Já existe uma tentativa para esta identidade. Confira o status ou fale com suporte.');
  }
  if (hosted ? !canOfferHosted(config, userId, candidate) : (!candidate || candidate.hosted)) {
    throw new BillingError(403, 'Sua identidade precisa ser confirmada antes de assinar.');
  }
  if (!hosted) {
    const customer = await request('GET', '/customers/' + candidate.customer_id);
    validateCheckoutCustomer(config, customer, candidate.customer_id, candidate.identity_digest);
  }
  const reservation = await transaction(pool, async (db) => {
    const allowed = await db.query(`SELECT id FROM users WHERE id = $1 AND account_type = 'installer'
      AND deleted_at IS NULL AND NOT is_admin ${hosted ? 'AND email_verified_at IS NOT NULL' : ''} FOR UPDATE`, [userId]);
    if (!allowed.rowCount) throw new BillingError(403, 'Use uma conta de instalador com e-mail confirmado e sem acesso administrativo.');
    const { rows: [trial] } = await db.query(SELECT_TRIAL + ' WHERE account_id = $1 AND user_id = $2 FOR UPDATE', [config.accountId, userId]);
    if ((hosted ? !canOfferHosted(config, userId, trial) : trial?.state !== 'eligible') ||
        trial?.customer_id !== candidate?.customer_id || trial?.identity_digest !== candidate?.identity_digest ||
        trial?.reference !== candidate?.reference) {
      throw new BillingError(409, 'O cadastro aprovado mudou. Confira os dados antes de continuar.');
    }
    if (await hasEarlierBilling(db, userId)) {
      throw new BillingError(409, 'Há uma assinatura ou cobrança anterior. Confira o status com o suporte antes de continuar.');
    }
    if (hosted && trial?.state === 'abandoned' && trial.checkout_id) {
      await db.query(`INSERT INTO asaas_abandoned_trial_checkouts (account_id, checkout_id, reference)
        VALUES ($1, $2, $3)`, [trial.account_id, trial.checkout_id, trial.reference]);
    }
    const reference = 'instalapro-managed-' + randomUUID();
    const payload = buildManagedCheckout(config, { ...trial, hosted, reference, plan }, new Date(), monthlyPrice);
    if ((config.environment === 'production' || hosted) && accepted.first_charge_on !== payload.subscription.nextDueDate) {
      throw new BillingError(409, 'A data da primeira cobrança mudou. Atualize a página antes de aceitar.');
    }
    const values = [config.accountId, userId, reference, plan, Math.round(payload.items[0].value * 100),
      payload.subscription.nextDueDate, (config.environment === 'production' || hosted) ? version : null];
    const { rowCount } = await db.query(trial ? `UPDATE asaas_managed_trials SET state = 'pending', checkout_id = NULL,
      reference = $3, plan = $4, amount_cents = $5, first_due_on = $6, consented_at = NOW(), consent_version = $7
      WHERE account_id = $1 AND user_id = $2 AND state IN ('eligible','abandoned')` :
      `INSERT INTO asaas_managed_trials (account_id, user_id, reference, plan, amount_cents, first_due_on,
         consent_version, consented_at, state, hosted, verified_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,NOW(),'pending',TRUE,NULL) ON CONFLICT DO NOTHING`, values);
    if (!rowCount) throw new BillingError(409, 'Já existe um checkout para esta identidade.');
    return { reference, payload };
  });
  // Don't retry automatically: a timeout can happen after Asaas creates it.
  const { reference, payload } = reservation;
  let checkout;
  try {
    checkout = await request('POST', '/checkouts', payload);
  } catch (error) {
    // A definitive validation rejection created no session. A timeout, a
    // conflict or a server error is ambiguous: keep the original reservation.
    if (hosted && error instanceof BillingError && [400, 422].includes(error.providerStatus)) {
      await pool.query(`UPDATE asaas_managed_trials SET state = 'abandoned', updated_at = NOW()
        WHERE reference = $1 AND state = 'pending' AND checkout_id IS NULL AND subscription_id IS NULL`, [reference]);
    }
    throw error;
  }
  const url = parseCheckoutLink(checkout, config.environment === 'production');
  const stored = await pool.query(`UPDATE asaas_managed_trials SET checkout_id = $2
    WHERE reference = $1 AND (checkout_id IS NULL OR checkout_id = $2) AND state = 'pending'`, [reference, checkout.id]);
  if (!stored.rowCount) throw new BillingError(409, 'O estado da assinatura mudou. Atualize a página.');
  return { url, first_charge_on: payload.subscription.nextDueDate, amount: payload.items[0].value };
}

function providerId(value, prefix) {
  return typeof value === 'string' && value.startsWith(prefix) && ID.test(value) ? value : null;
}

// The recurring checkout may leave externalReference empty on the contract.
// In that case use checkoutSession from Asaas, never email, price or dates.
async function hostedSubscription(trial, request, hint) {
  if (!trial.checkout_id || !ID.test(trial.checkout_id)) return null;
  const bound = sub => sub?.checkoutSession === trial.checkout_id &&
    (!sub.externalReference || sub.externalReference === trial.reference);
  const detail = async id => {
    const sub = await request('GET', '/subscriptions/' + id);
    if (sub?.id !== id || !bound(sub)) throw new BillingError(502, 'Não foi possível confirmar a assinatura vinculada.');
    return sub;
  };
  const id = trial.subscription_id || hint;
  if (providerId(id, 'sub_')) {
    try {
      return await detail(id);
    } catch (error) {
      // Some deleted contracts are only returned by includeDeleted.
      if (error.providerStatus !== 404) throw error;
    }
  }
  // Bounded fallback on browser return before the webhook, for the pilot.
  let found;
  for (let offset = 0; offset <= 400; offset += 100) {
    const page = await request('GET', '/subscriptions?' + new URLSearchParams({
      includeDeleted: 'true', limit: '100', offset: String(offset),
    }));
    if (!Array.isArray(page?.data) || typeof page.hasMore !== 'boolean') break;
    for (const sub of page.data) {
      if (sub?.checkoutSession !== trial.checkout_id) continue;
      if (!bound(sub) || !providerId(sub.id, 'sub_') || (id && id !== sub.id) || (found && found.id !== sub.id)) {
        throw new BillingError(409, 'A vinculação da assinatura precisa ser conferida.');
      }
      found = sub;
    }
    if (!page.hasMore) {
      if (!found && id) throw new BillingError(502, 'Aguarde a confirmação da assinatura no Asaas.');
      if (!found || found.deleted === true) return found || null;
      // List responses can omit the card and other subscription details.
      return detail(found.id);
    }
  }
  throw new BillingError(502, 'Conciliação incompleta no Asaas.');
}

async function providerSnapshot(trial, request, hint) {
  let id = trial.subscription_id;
  const list = (value) => {
    if (!Array.isArray(value?.data) || value.hasMore !== false) throw new BillingError(502, 'Conciliação incompleta no Asaas.');
    return value.data;
  };
  let sub;
  async function subscriptions(extra) {
    const params = new URLSearchParams({ customer: trial.customer_id, includeDeleted: 'true', limit: '100', ...extra });
    return list(await request('GET', '/subscriptions?' + params));
  }
  if (trial.hosted) {
    sub = await hostedSubscription(trial, request, hint);
    if (!sub) return null;
    if (!providerId(sub.customer, 'cus_') || (trial.customer_id && sub.customer !== trial.customer_id)) {
      throw new BillingError(409, 'O cliente não corresponde à assinatura.');
    }
  } else if (!id) {
    const byRef = (await subscriptions({ externalReference: trial.reference })).filter((item) =>
      item.customer === trial.customer_id && item.externalReference === trial.reference);
    if (byRef.length > 1) throw new BillingError(409, 'Mais de uma assinatura vinculada. Acione o suporte.');
    if (byRef.length === 1) sub = byRef[0];
    else if (trial.checkout_id) {
      // Recurring charges can be missing from the checkout filter even though
      // their records include its ID. Scan the customer's pages and match both IDs.
      const ids = new Set();
      for (let offset = 0; offset <= 400; offset += 100) {
        const query = new URLSearchParams({ customer: trial.customer_id, limit: '100', offset: String(offset) });
        const page = await request('GET', '/payments?' + query);
        if (!Array.isArray(page?.data) || typeof page.hasMore !== 'boolean' || (page.hasMore && offset === 400)) {
          throw new BillingError(502, 'Conciliação incompleta no Asaas.');
        }
        for (const item of page.data) {
          if (item.checkoutSession !== trial.checkout_id || item.customer !== trial.customer_id) continue;
          const linkedId = providerId(item.subscription, 'sub_');
          if (linkedId) ids.add(linkedId);
        }
        if (!page.hasMore) break;
      }
      if (ids.size > 1) throw new BillingError(409, 'Mais de uma assinatura vinculada. Acione o suporte.');
      [id] = ids;
    }
  }
  if (!sub && id) sub = (await subscriptions({})).find((item) => item.id === id && item.customer === trial.customer_id);
  if (!sub) {
    if (id) throw new BillingError(502, 'O Asaas não devolveu a assinatura vinculada.');
    return null;
  }
  id = providerId(sub.id, 'sub_');
  if (!id) throw new BillingError(502, 'O Asaas não devolveu um identificador de assinatura válido.');
  const start = trial.first_due_on;
  if (!DATE.test(start || '')) throw new BillingError(409, 'Assinatura sem vencimento inicial confirmado.');
  // A missing page can hide a refund or confirmed payment. Fail closed.
  const payments = [];
  for (let offset = 0; offset <= 400; offset += 100) {
    const result = await request('GET', '/subscriptions/' + id + '/payments?' + new URLSearchParams({ limit: '100', offset: String(offset) }));
    if (!Array.isArray(result?.data) || typeof result.hasMore !== 'boolean') {
      throw new BillingError(502, 'Conciliação incompleta no Asaas.');
    }
    payments.push(...result.data);
    if (!result.hasMore) return { sub, payments };
  }
  throw new BillingError(502, 'Conciliação incompleta no Asaas.');
}

async function saveProjection(db, trial, snapshot, now = new Date()) {
  if (!snapshot) return trial;
  const { sub, payments } = snapshot;
  const projection = projectTrialAccess({ ...trial, subscription_id: trial.subscription_id || sub.id },
    sub, payments, saoPaulo.format(now));
  await db.query(`UPDATE asaas_managed_trials SET subscription_id = $2, state = $3,
    trial_confirmed = $4, pro_until = $5, updated_at = NOW() WHERE reference = $1`,
    [trial.reference, sub.id, projection.state, projection.trialConfirmed, projection.proUntil]);
  if (trial.user_id && (projection.proUntil || trial.entitlement_id)) {
    // subscriptions.expires_at stores UTC without a timezone. Convert São Paulo
    // midnight before binding: PostgreSQL discards offsets on plain timestamps.
    const expiresAt = projection.proUntil ? new Date(projection.proUntil + 'T00:00:00-03:00').toISOString() : null;
    if (trial.entitlement_id) {
      await db.query(`UPDATE subscriptions SET plan = $2, status = 'active', expires_at = $3, updated_at = NOW()
        WHERE id = $1 AND provider = $4`, [trial.entitlement_id, expiresAt ? 'pro' : 'free', expiresAt, PROVIDER]);
    } else {
      const created = await db.query(`INSERT INTO subscriptions (user_id, plan, status, expires_at, provider, billing_method)
        VALUES ($1, 'pro', 'active', $2, $3, 'credit_card') RETURNING id`, [trial.user_id, expiresAt, PROVIDER]);
      await db.query('UPDATE asaas_managed_trials SET entitlement_id = $2 WHERE reference = $1', [trial.reference, created.rows[0].id]);
    }
  }
  return { ...trial, state: projection.state, subscription_id: sub.id, pro_until: projection.proUntil };
}

// A rejected hosted checkout has already created a recurring contract. Stop
// only the contract that Asaas links to THIS session, and verify the result.
// Throw on uncertainty so the webhook transaction can be retried.
async function stopHostedContract(trial, sub, request) {
  if (!trial.checkout_id || sub.checkoutSession !== trial.checkout_id || !providerId(sub.id, 'sub_')) {
    throw new BillingError(409, 'Vínculo inválido para cancelamento.');
  }
  if (!sub.deleted && !['INACTIVE', 'EXPIRED'].includes(sub.status)) {
    const removed = await request('DELETE', '/subscriptions/' + sub.id);
    if (removed?.id !== sub.id || removed.deleted === false) {
      throw new BillingError(502, 'O cancelamento ainda não foi confirmado.');
    }
    const checked = await hostedSubscription({ ...trial, subscription_id: sub.id }, request);
    if (checked?.deleted !== true || checked.customer !== sub.customer) {
      throw new BillingError(502, 'Aguarde a confirmação do cancelamento.');
    }
  }
}

async function stopUnbound(db, trial, { sub }, request) {
  await stopHostedContract(trial, sub, request);
  await db.query(`UPDATE asaas_managed_trials SET subscription_id = $2, state = 'cancelled',
    updated_at = NOW() WHERE reference = $1`, [trial.reference, sub.id]);
  return { ...trial, subscription_id: sub.id, state: 'cancelled' };
}

async function bindHostedCustomer(db, config, trial, snapshot, request) {
  const { sub } = snapshot;
  const stop = () => stopUnbound(db, trial, snapshot, request);
  if (sub.deleted || ['INACTIVE', 'EXPIRED'].includes(sub.status) || ['abandoned', 'cancelled'].includes(trial.state)) return stop();
  const customer = await request('GET', '/customers/' + sub.customer);
  if (customer?.id !== sub.customer) throw new BillingError(502, 'O Asaas não confirmou o cadastro.');
  const { rows: [user] } = await db.query(`SELECT email FROM users WHERE id = $1 AND account_type = 'installer'
    AND deleted_at IS NULL AND email_verified_at IS NOT NULL AND NOT is_admin`, [trial.user_id]);
  const normalize = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
  // A partial provider response isn't proof of a mismatch. Leave the
  // reservation unchanged and let the next notification/refresh retry.
  if (!normalize(customer.email) || !customer.cpfCnpj || !sub.billingType || !sub.cycle ||
      !Number.isFinite(sub.value) || !sub.status || !sub.creditCard?.creditCardNumber || !sub.nextDueDate) {
    throw new BillingError(502, 'O Asaas ainda está confirmando os dados da assinatura. Confira novamente em instantes.');
  }
  // Use the consent saved when this checkout was created, not today's switch.
  // A pause must not cancel an already accepted subscription. Provider matching
  // confirms a unique CPF and the verified account email, not legal ownership.
  const siteConsent = trial.consent_version === PUBLIC_CONSENT && trial.consented_at && trial.hosted;
  if (!user || !normalize(user.email) || normalize(user.email) !== normalize(customer.email) ||
      (config.environment === 'production' && !siteConsent && (!trial.identity_digest || !trial.verified_at))) return stop();
  let digest;
  try {
    digest = identityDigest(config, customer.cpfCnpj);
  } catch (error) {
    if (error instanceof BillingError && error.status === 422) return stop();
    throw error;
  }
  if (customer.deleted || (trial.identity_digest && digest !== trial.identity_digest) ||
      sub.billingType !== 'CREDIT_CARD' || sub.cycle !== (trial.plan === 'yearly' ? 'YEARLY' : 'MONTHLY') ||
      Math.abs(sub.value * 100 - trial.amount_cents) > 0.000001 || sub.nextDueDate < trial.first_due_on) return stop();

  // The unique constraints arbitrate simultaneous checkouts, including those
  // on two different installer accounts. Never attach to the previous owner.
  await db.query('SAVEPOINT bind_hosted');
  try {
    await db.query(`UPDATE asaas_managed_trials SET identity_digest = $2, customer_id = $3,
      verified_at = COALESCE(verified_at, NOW()), updated_at = NOW() WHERE reference = $1`,
    [trial.reference, digest, sub.customer]);
    await db.query('RELEASE SAVEPOINT bind_hosted');
  } catch (error) {
    if (error.code !== '23505') throw error;
    await db.query('ROLLBACK TO SAVEPOINT bind_hosted');
    return stop();
  }
  return saveProjection(db, { ...trial, customer_id: sub.customer, identity_digest: digest }, snapshot);
}

async function reconcile(db, config, trial, request, hint) {
  const snapshot = await providerSnapshot(trial, request, hint);
  if (!snapshot) return null;
  if (trial.hosted && !trial.customer_id) return bindHostedCustomer(db, config, trial, snapshot, request);
  return saveProjection(db, trial, snapshot);
}

async function cancelLockedTrial(db, trial, request) {
  let snapshot = await providerSnapshot(trial, request);
  if (!snapshot) {
    // A reservation without an ID may be a POST still in flight. Never detach it.
    if (!trial.checkout_id || !ID.test(trial.checkout_id) || !trial.reference) {
      throw new BillingError(409, 'Ainda estamos confirmando a contratação. Tente novamente ou fale com o suporte.');
    }
    const result = await request('POST', '/checkouts/' + trial.checkout_id + '/cancel', {});
    if (result?.id !== trial.checkout_id || result.status !== 'CANCELED') {
      throw new BillingError(502, 'O Asaas ainda não confirmou o cancelamento do checkout.');
    }
    // A payment racing cancellation must not strand a recurring subscription.
    snapshot = await providerSnapshot(trial, request);
    if (!snapshot) {
      await db.query("UPDATE asaas_managed_trials SET state = 'abandoned', updated_at = NOW() WHERE reference = $1", [trial.reference]);
      return { ...trial, state: 'abandoned' };
    }
  }
  if (trial.hosted && !trial.customer_id) return stopUnbound(db, trial, snapshot, request);
  if (snapshot.sub.deleted !== true) {
    const removed = await request('DELETE', '/subscriptions/' + snapshot.sub.id);
    if (removed?.id !== snapshot.sub.id || removed.deleted === false) {
      throw new BillingError(502, 'O Asaas ainda não confirmou o cancelamento.');
    }
    snapshot = await providerSnapshot({ ...trial, subscription_id: snapshot.sub.id }, request);
    if (snapshot?.sub.deleted !== true) throw new BillingError(502, 'Cancelamento solicitado; confirme a atualização no Asaas.');
  }
  return saveProjection(db, trial, snapshot);
}

async function refreshTrial(pool, config, userId, { cancel = false, request = providerClient(config) } = {}) {
  return transaction(pool, async (db) => {
    const { rows: [trial] } = await db.query(SELECT_TRIAL + ' WHERE account_id = $1 AND user_id = $2 FOR UPDATE', [config.accountId, userId]);
    if (!trial || !trial.plan) throw new BillingError(404, 'Assinatura de teste não encontrada.');
    if (cancel && trial.state === 'abandoned' && !trial.subscription_id) return summarizeTrial(trial);
    const updated = cancel
      ? await cancelLockedTrial(db, trial, request)
      : (await reconcile(db, config, trial, request)) || trial;
    return summarizeTrial(updated, new Date(), config);
  });
}

// Caller holds the same users row lock as startTrial, through deletion. Look
// across accounts even when enrollment is paused or credentials were rotated.
async function cancelForAccountDeletion(db, userId, config = getBillingConfig(process.env), request) {
  const { rows } = await db.query(SELECT_TRIAL + ' WHERE user_id = $1 FOR UPDATE', [userId]);
  const pending = rows.filter((t) => !(t.state === 'eligible' && !t.reference && !t.checkout_id && !t.subscription_id) &&
    !(t.state === 'abandoned' && !t.subscription_id));
  if (!pending.length) return;
  if (!config || pending.some((t) => t.account_id !== config.accountId.toLowerCase())) {
    throw new BillingError(503, 'Confirme a conta de recebimento com o suporte antes da exclusão.');
  }
  const send = request || providerClient(config);
  if (config.environment === 'production' && readAsaasWalletId(await send('GET', '/wallets/')) !== config.walletId.toLowerCase()) {
    throw new BillingError(503, 'Não foi possível confirmar a carteira da assinatura.');
  }
  for (const trial of pending) await cancelLockedTrial(db, trial, send);
}

async function handleManagedEvent(pool, config, token, event, request = providerClient(config)) {
  if (!isTrustedBillingEvent(config, token, event)) throw new BillingError(401, 'Notificação não autorizada.');
  if (!EVENT.test(event.event || '')) return;
  const reference = [event.checkout?.externalReference, event.subscription?.externalReference, event.payment?.externalReference]
    .find((ref) => typeof ref === 'string' && /^instalapro-managed-[a-f0-9-]{36}$/.test(ref)) || null;
  const checkoutId = [event.checkout?.id, event.payment?.checkoutSession, event.subscription?.checkoutSession]
    .find((id) => typeof id === 'string' && ID.test(id)) || null;
  const subId = providerId(event.subscription?.id || event.payment?.subscription, 'sub_');
  const customerId = providerId(event.subscription?.customer || event.payment?.customer || event.checkout?.customer, 'cus_');
  if (!reference && !checkoutId && !subId && !customerId) return;
  await transaction(pool, async (db) => {
    const { rows } = await db.query(`${SELECT_TRIAL} WHERE account_id = $1 AND reference IS NOT NULL
      AND (reference = $2 OR checkout_id = $3 OR subscription_id = $4 OR customer_id = $5) FOR UPDATE`,
      [config.accountId, reference, checkoutId, subId, customerId]);
    // A second checkout may reuse a provider customer. Match a specific
    // session first, never the old contract merely because the payer matches.
    const exact = rows.filter(t => t.reference === reference || (checkoutId && t.checkout_id === checkoutId) ||
      (subId && t.subscription_id === subId));
    if (!exact.length && checkoutId && (subId || event.event === 'CHECKOUT_PAID')) {
      const { rows: [archived] } = await db.query(`SELECT checkout_id, reference FROM asaas_abandoned_trial_checkouts
        WHERE account_id = $1 AND checkout_id = $2 FOR UPDATE`, [config.accountId, checkoutId]);
      if (archived) {
        // A terminal session was replaced. A late contract must not be left
        // billing or change access on the installer's newer attempt.
        const late = await hostedSubscription(archived, request, subId);
        if (!late) throw new BillingError(502, 'Aguarde a conferência do checkout encerrado.');
        await stopHostedContract(archived, late, request);
        return;
      }
    }
    const candidates = exact.length ? exact : rows.filter(t => !t.hosted);
    if (candidates.length !== 1) return;
    const trial = candidates[0];
    if (trial.hosted && checkoutId && trial.checkout_id && trial.checkout_id !== checkoutId) return;
    const { rowCount } = await db.query(`INSERT INTO asaas_managed_trial_events (account_id, event_id)
      VALUES ($1, $2) ON CONFLICT DO NOTHING`, [config.accountId, event.id]);
    if (!rowCount) return;
    if (trial.hosted && trial.subscription_id && subId && subId !== trial.subscription_id) {
      // Never apply another contract's event to the original subscription.
      // Stop only an additional contract independently tied to this session.
      const duplicate = await hostedSubscription({ ...trial, subscription_id: subId }, request);
      if (!duplicate || (trial.customer_id && duplicate.customer !== trial.customer_id)) {
        throw new BillingError(409, 'Assinatura adicional em análise.');
      }
      await stopHostedContract(trial, duplicate, request);
      return;
    }
    // This only records a checkout ID when authenticated Asaas returns the
    // exact reference and customer we originally reserved.
    if (!trial.checkout_id && checkoutId && reference === trial.reference && (trial.hosted || customerId === trial.customer_id) && event.checkout?.id === checkoutId) {
      await db.query('UPDATE asaas_managed_trials SET checkout_id = $2 WHERE reference = $1', [trial.reference, checkoutId]);
      trial.checkout_id = checkoutId;
    }
    if (trial.hosted && event.event === 'CHECKOUT_CREATED') return;
    const updated = await reconcile(db, config, trial, request, subId);
    if (!updated && trial.hosted && event.event === 'CHECKOUT_PAID') {
      throw new BillingError(502, 'Aguardando o vínculo da assinatura com o checkout.');
    }
    if (!updated && checkoutId && checkoutId === trial.checkout_id && ['CHECKOUT_CANCELED', 'CHECKOUT_EXPIRED'].includes(event.event)) {
      await db.query("UPDATE asaas_managed_trials SET state = 'abandoned', updated_at = NOW() WHERE reference = $1 AND subscription_id IS NULL", [trial.reference]);
    }
  });
}

module.exports = { BillingError, PILOT_CONSENT, HOSTED_CONSENT, PUBLIC_CONSENT, REQUIRED_WEBHOOK_EVENTS, PROVIDER,
  assertProductionDestination, approveVerifiedTrial, buildManagedCheckout, canStartManagedTrial, canOfferHosted, firstChargeDate, getBillingConfig, getManagedTrialConfig, getTrial, handleManagedEvent,
  cancelForAccountDeletion, hasEarlierBilling, identityDigest, isTrustedBillingEvent, providerClient, refreshTrial, startTrial, summarizeTrial };
