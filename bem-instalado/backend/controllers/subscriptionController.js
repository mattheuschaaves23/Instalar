const crypto = require('crypto');
const pool = require('../config/database');
const { generatePix, getPixConfig } = require('../utils/pix');
const { logAudit } = require('../utils/auditLog');
const { getInstallerPlanAccess, getInstallerPlanSnapshot } = require('../services/planAccess');
const { DEFAULT_MONTHLY_PRICE, getOfferPreview, legacyCheckoutBlocked } = require('../services/subscriptionOffer');
const { createTrialCheckout, checkNextAccount } = require('../services/subscriptionRollout');
const managedAsaas = require('../services/managedAsaasTrial');
const {
  cancelRecurringSubscription,
  createRecurringCheckout,
  findOrCreateCustomer,
  findPaymentByCheckoutId,
  getPixPayment,
  isAsaasConfigured,
  isAsaasWebhookConfigured,
  parseRecurringCheckout,
  validateWebhookToken,
} = require('../services/asaas');
const {
  isReversalStatus,
  resolvePaymentStatusTransition,
} = require('../utils/paymentState');

const SUBSCRIPTION_AMOUNT = Number(process.env.SUBSCRIPTION_PRICE || DEFAULT_MONTHLY_PRICE);

function getPublicAppUrl(req) {
  const configured = String(process.env.FRONTEND_URL || process.env.APP_URL || '').trim();
  const deploymentHost = String(
    process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL || ''
  ).trim();
  const forwardedProto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
    .split(',')[0]
    .trim();
  const forwardedHost = String(req.headers['x-forwarded-host'] || req.get('host') || '')
    .split(',')[0]
    .trim();
  const fallback = forwardedHost ? `${forwardedProto}://${forwardedHost}` : '';
  const value = configured || (deploymentHost
    ? deploymentHost.includes('://') ? deploymentHost : `https://${deploymentHost}`
    : fallback);

  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('invalid-protocol');
    return url.toString().replace(/\/+$/, '');
  } catch (_error) {
    const error = new Error('URL pública do site não configurada para o checkout.');
    error.code = 'PAYMENT_CALLBACK_URL_REQUIRED';
    throw error;
  }
}

function getPlanBenefits() {
  return [
    'Interesses, clientes e orçamentos sem limite.',
    'Orçamentos com vários ambientes.',
    'PDF profissional com a sua marca.',
    'Dashboard comercial e avaliações avançadas.',
    'Personalização completa do aplicativo.',
  ];
}

function isManualConfirmationEnabled() {
  return process.env.ALLOW_MANUAL_SUBSCRIPTION_CONFIRMATION === 'true' && process.env.NODE_ENV !== 'production';
}

function getPaymentMode(complimentaryAccess = false) {
  if (complimentaryAccess) return 'complimentary';
  if (isAsaasConfigured()) return 'asaas';
  if (isManualConfirmationEnabled()) return 'manual';
  return 'disabled';
}

function getProviderPayload(payment) {
  if (!payment?.provider_payload) return {};

  if (typeof payment.provider_payload === 'string') {
    try {
      return JSON.parse(payment.provider_payload);
    } catch (_error) {
      return {};
    }
  }

  return payment.provider_payload;
}

function providerPayload(paymentData, previousPayload = {}) {
  return {
    ...previousPayload,
    providerStatus: paymentData.providerStatus,
    statusDetail: paymentData.statusDetail,
    ticketUrl: paymentData.ticketUrl,
    expirationDate: paymentData.expirationDate,
    currency: paymentData.currency,
    customerId: paymentData.customerId,
    subscriptionId: paymentData.subscriptionId || previousPayload.subscriptionId || '',
    checkoutId: paymentData.checkoutId || previousPayload.checkoutId || '',
    billingType: paymentData.billingType || previousPayload.billingType || '',
    providerExternalReference: paymentData.externalId
      || previousPayload.providerExternalReference
      || '',
    syncedAt: new Date().toISOString(),
  };
}

function serializeStoredPayment(payment) {
  const payload = getProviderPayload(payment);
  const pixConfig = getPixConfig();
  const automaticConfirmation = String(payment.provider || '').startsWith('asaas');

  return {
    payment: {
      id: payment.id,
      external_id: payment.external_id,
      amount: payment.amount,
      status: payment.status,
      method: payment.method,
      created_at: payment.created_at,
      provider: payment.provider || 'manual',
      provider_payment_id: payment.provider_payment_id || '',
      status_detail: payload.statusDetail || '',
    },
    qrCodeImage: payment.pix_qr_code,
    copyPaste: payment.pix_copy_paste,
    pixKey: automaticConfirmation ? '' : pixConfig.pixKey,
    recipientName: payload.recipientName || (automaticConfirmation ? 'Asaas' : pixConfig.recipientName),
    city: payload.city || (automaticConfirmation ? '' : pixConfig.city),
    description: payload.description || pixConfig.description,
    ticketUrl: payload.ticketUrl || '',
    expirationDate: payload.expirationDate || null,
    manualConfirmation: !automaticConfirmation,
    automaticConfirmation,
    provider: payment.provider || 'manual',
  };
}

async function getLatestSubscription(userId, db = pool) {
  const result = await db.query(
    `
      SELECT *
      FROM subscriptions
      WHERE user_id = $1
      ORDER BY created_at DESC
      LIMIT 1
    `,
    [userId]
  );

  return result.rows[0] || null;
}

async function ensureSubscription(userId, db = pool) {
  const existing = await getLatestSubscription(userId, db);
  if (existing) return existing;

  const created = await db.query(
    `
      INSERT INTO subscriptions (user_id, plan, status, expires_at)
      VALUES ($1, 'free', 'active', NULL)
      RETURNING *
    `,
    [userId]
  );

  return created.rows[0];
}

async function getPendingPayment(userId, db = pool) {
  const result = await db.query(
    `
      SELECT *
      FROM payments
      WHERE user_id = $1
        AND status = 'pending'
        AND created_at > NOW() - INTERVAL '45 days'
      ORDER BY created_at DESC
      LIMIT 1
    `,
    [userId]
  );

  return result.rows[0] || null;
}

async function getPaymentByExternalId(externalId, userId, db = pool) {
  const result = await db.query(
    `
      SELECT *
      FROM payments
      WHERE external_id = $1 AND user_id = $2
      LIMIT 1
    `,
    [externalId, userId]
  );

  return result.rows[0] || null;
}

function assertProviderPaymentMatches(localPayment, providerPayment) {
  const expectedAmount = Number(localPayment.amount);
  const receivedAmount = Number(providerPayment.amount);
  const payload = getProviderPayload(localPayment);
  const expectedReferences = new Set(
    [
      localPayment.external_id,
      payload.providerExternalReference,
      payload.checkoutExternalReference,
    ].filter(Boolean).map(String)
  );
  const providerReference = String(providerPayment.externalId || '');
  const externalReferenceMatches = !providerReference || expectedReferences.has(providerReference);

  if (
    !externalReferenceMatches ||
    !Number.isFinite(receivedAmount) ||
    Math.abs(expectedAmount - receivedAmount) > 0.009 ||
    (providerPayment.currency && providerPayment.currency !== 'BRL')
  ) {
    const error = new Error('Os dados retornados pelo provedor não correspondem à cobrança criada.');
    error.code = 'PAYMENT_PROVIDER_MISMATCH';
    throw error;
  }
}

function normalizeBillingMethod(value) {
  const billingType = String(value || '').trim().toUpperCase();
  if (billingType === 'PIX' || billingType === 'pix') return 'pix';
  if (billingType === 'CREDIT_CARD' || billingType === 'credit_card') return 'credit_card';
  return '';
}

async function updateSubscriptionProviderMetadata(db, payment, paymentData) {
  if (!payment?.subscription_id || !paymentData) return;

  const providerSubscriptionId = String(paymentData.subscriptionId || '').trim();
  const billingMethod = normalizeBillingMethod(paymentData.billingType || paymentData.statusDetail);
  if (!providerSubscriptionId && !billingMethod) return;

  await db.query(
    `
      UPDATE subscriptions
      SET
        provider = 'asaas',
        provider_subscription_id = COALESCE(NULLIF($2, ''), provider_subscription_id),
        billing_method = COALESCE(NULLIF($3, ''), billing_method),
        updated_at = NOW()
      WHERE id = $1
    `,
    [payment.subscription_id, providerSubscriptionId, billingMethod]
  );
}

async function activateSubscription(paymentId, req, paymentData = null) {
  const db = await pool.connect();
  let activated = false;
  let updatedPayment;

  try {
    await db.query('BEGIN');
    const paymentResult = await db.query('SELECT * FROM payments WHERE id = $1 FOR UPDATE', [paymentId]);
    const payment = paymentResult.rows[0];

    if (!payment) {
      const error = new Error('Pagamento local não encontrado.');
      error.code = 'PAYMENT_NOT_FOUND';
      throw error;
    }

    if (payment.status === 'paid') {
      if (paymentData) {
        const payload = providerPayload(paymentData, getProviderPayload(payment));
        const refreshedPayment = await db.query(
          `
            UPDATE payments
            SET
              provider_payment_id = COALESCE($2, provider_payment_id),
              pix_qr_code = COALESCE($3, pix_qr_code),
              pix_copy_paste = COALESCE($4, pix_copy_paste),
              provider_payload = $5::jsonb,
              updated_at = NOW()
            WHERE id = $1
            RETURNING *
          `,
          [
            payment.id,
            paymentData.providerPaymentId || null,
            paymentData.qrCodeImage || null,
            paymentData.copyPaste || null,
            JSON.stringify(payload),
          ]
        );
        updatedPayment = refreshedPayment.rows[0];
        await updateSubscriptionProviderMetadata(db, payment, paymentData);
      }
      await db.query('COMMIT');
      return updatedPayment || payment;
    }

    const payload = paymentData
      ? providerPayload(paymentData, getProviderPayload(payment))
      : getProviderPayload(payment);
    const updatedPaymentResult = await db.query(
      `
        UPDATE payments
        SET
          status = 'paid',
          provider_payment_id = COALESCE($2, provider_payment_id),
          pix_qr_code = COALESCE($3, pix_qr_code),
          pix_copy_paste = COALESCE($4, pix_copy_paste),
          provider_payload = $5::jsonb,
          updated_at = NOW()
        WHERE id = $1
        RETURNING *
      `,
      [
        payment.id,
        paymentData?.providerPaymentId || null,
        paymentData?.qrCodeImage || null,
        paymentData?.copyPaste || null,
        JSON.stringify(payload),
      ]
    );
    updatedPayment = updatedPaymentResult.rows[0];

    await db.query(
      `
        UPDATE subscriptions
        SET
          plan = 'pro',
          status = 'active',
          expires_at = GREATEST(COALESCE(expires_at, NOW()), NOW()) + INTERVAL '1 month',
          updated_at = NOW()
        WHERE id = $1
      `,
      [payment.subscription_id]
    );
    await updateSubscriptionProviderMetadata(db, payment, paymentData);

    await db.query(
      `
        INSERT INTO notifications (user_id, title, message, type, read)
        VALUES ($1, $2, $3, 'success', false)
      `,
      [payment.user_id, 'Pagamento confirmado', 'Sua assinatura foi ativada com sucesso.']
    );

    await db.query('COMMIT');
    activated = true;

    await logAudit({
      actorUserId: req?.userId || null,
      action: 'subscription.payment_activated',
      db,
      entityType: 'payment',
      entityId: payment.id,
      metadata: {
        userId: payment.user_id,
        subscriptionId: payment.subscription_id,
        provider: payment.provider || 'manual',
      },
      req,
    });

    return updatedPayment;
  } catch (error) {
    if (!activated) await db.query('ROLLBACK').catch(() => null);
    throw error;
  } finally {
    db.release();
  }
}

async function applyPaymentReversal(localPayment, providerPayment, req, nextStatus) {
  const db = await pool.connect();
  let reversedSubscription = false;

  try {
    await db.query('BEGIN');
    const lockedPaymentResult = await db.query(
      'SELECT * FROM payments WHERE id = $1 FOR UPDATE',
      [localPayment.id]
    );
    const lockedPayment = lockedPaymentResult.rows[0];

    if (!lockedPayment) {
      const error = new Error('Pagamento local não encontrado.');
      error.code = 'PAYMENT_NOT_FOUND';
      throw error;
    }

    const payload = providerPayload(providerPayment, getProviderPayload(lockedPayment));
    const updatedPaymentResult = await db.query(
      `
        UPDATE payments
        SET
          status = $2,
          provider_payment_id = COALESCE($3, provider_payment_id),
          pix_qr_code = COALESCE($4, pix_qr_code),
          pix_copy_paste = COALESCE($5, pix_copy_paste),
          provider_payload = $6::jsonb,
          updated_at = NOW()
        WHERE id = $1
        RETURNING *
      `,
      [
        lockedPayment.id,
        nextStatus,
        providerPayment.providerPaymentId || null,
        providerPayment.qrCodeImage || null,
        providerPayment.copyPaste || null,
        JSON.stringify(payload),
      ]
    );

    if (lockedPayment.status === 'paid' && lockedPayment.subscription_id) {
      const originalPlan = String(payload.subscriptionPlan || '').trim();
      const originalStatus = String(payload.subscriptionStatus || '').trim();
      const originalExpiresAt = payload.subscriptionExpiresAt || null;

      if (originalPlan && originalStatus) {
        await db.query(
          `
            UPDATE subscriptions
            SET
              plan = $2,
              status = $3,
              expires_at = $4,
              updated_at = NOW()
            WHERE id = $1
          `,
          [lockedPayment.subscription_id, originalPlan, originalStatus, originalExpiresAt]
        );
      } else {
        await db.query(
          `
            UPDATE subscriptions
            SET
              expires_at = CASE
                WHEN expires_at IS NULL OR expires_at - INTERVAL '1 month' <= NOW()
                  THEN NULL
                ELSE expires_at - INTERVAL '1 month'
              END,
              status = 'active',
              plan = CASE
                WHEN expires_at IS NULL OR expires_at - INTERVAL '1 month' <= NOW()
                  THEN 'free'
                ELSE plan
              END,
              updated_at = NOW()
            WHERE id = $1
          `,
          [lockedPayment.subscription_id]
        );
      }
      await db.query(
        `
          INSERT INTO notifications (user_id, title, message, type, read)
          VALUES ($1, $2, $3, 'warning', false)
        `,
        [
          lockedPayment.user_id,
          'Pagamento revertido',
          'A Asaas informou um estorno ou cancelamento. A validade da assinatura foi atualizada.',
        ]
      );
      reversedSubscription = true;
    }

    await db.query('COMMIT');

    if (reversedSubscription) {
      await logAudit({
        actorUserId: req?.userId || null,
        action: 'subscription.payment_reversed',
        db,
        entityType: 'payment',
        entityId: lockedPayment.id,
        metadata: {
          userId: lockedPayment.user_id,
          subscriptionId: lockedPayment.subscription_id,
          provider: lockedPayment.provider,
          status: nextStatus,
        },
        req,
      });
    }

    return updatedPaymentResult.rows[0];
  } catch (error) {
    await db.query('ROLLBACK').catch(() => null);
    throw error;
  } finally {
    db.release();
  }
}

async function updatePaymentFromProvider(localPayment, providerPayment, req) {
  assertProviderPaymentMatches(localPayment, providerPayment);
  await updateSubscriptionProviderMetadata(pool, localPayment, providerPayment);

  if (providerPayment.status === 'paid') {
    return activateSubscription(localPayment.id, req, providerPayment);
  }

  const nextStatus = resolvePaymentStatusTransition(localPayment.status, providerPayment.status);
  if (isReversalStatus(nextStatus)) {
    return applyPaymentReversal(localPayment, providerPayment, req, nextStatus);
  }

  const payload = providerPayload(providerPayment, getProviderPayload(localPayment));
  const result = await pool.query(
    `
      UPDATE payments
      SET
        status = $2,
        provider_payment_id = COALESCE($3, provider_payment_id),
        pix_qr_code = COALESCE($4, pix_qr_code),
        pix_copy_paste = COALESCE($5, pix_copy_paste),
        provider_payload = $6::jsonb,
        updated_at = NOW()
      WHERE id = $1
      RETURNING *
    `,
    [
      localPayment.id,
      nextStatus,
      providerPayment.providerPaymentId || null,
      providerPayment.qrCodeImage || null,
      providerPayment.copyPaste || null,
      JSON.stringify(payload),
    ]
  );

  return result.rows[0];
}

async function syncAsaasPayment(localPayment, req) {
  if (!String(localPayment.provider || '').startsWith('asaas') || !localPayment.provider_payment_id) {
    return localPayment;
  }

  const payload = getProviderPayload(localPayment);
  const providerPayment = localPayment.provider === 'asaas_checkout'
    ? await findPaymentByCheckoutId(payload.checkoutId || localPayment.provider_payment_id)
    : await getPixPayment(localPayment.provider_payment_id, {
      includePixQrCode: !localPayment.pix_copy_paste,
    });
  if (!providerPayment) return localPayment;
  return updatePaymentFromProvider(localPayment, providerPayment, req);
}

async function findOrCreateRecurringPayment(providerPayment) {
  const existingResult = await pool.query(
    `
      SELECT *
      FROM payments
      WHERE provider_payment_id = $1
        OR (
          $2 <> ''
          AND provider_payload->>'checkoutId' = $2
        )
        OR (
          $3 <> ''
          AND external_id = $3
          AND (
            status <> 'paid'
            OR COALESCE(provider_payload->>'subscriptionId', '') = ''
          )
        )
      ORDER BY
        CASE WHEN provider_payment_id = $1 THEN 0 ELSE 1 END,
        created_at DESC
      LIMIT 1
    `,
    [
      providerPayment.providerPaymentId,
      providerPayment.checkoutId || '',
      providerPayment.externalId || '',
    ]
  );
  if (existingResult.rows[0]) return existingResult.rows[0];

  const providerSubscriptionId = String(providerPayment.subscriptionId || '').trim();
  if (!providerSubscriptionId) return null;

  const subscriptionResult = await pool.query(
    `
      SELECT *
      FROM subscriptions
      WHERE provider = 'asaas'
        AND provider_subscription_id = $1
      ORDER BY created_at DESC
      LIMIT 1
    `,
    [providerSubscriptionId]
  );
  const subscription = subscriptionResult.rows[0];
  if (!subscription) return null;

  const providerPaymentId = String(providerPayment.providerPaymentId || '').trim();
  const billingMethod = normalizeBillingMethod(
    providerPayment.billingType || providerPayment.statusDetail
  ) || subscription.billing_method || 'pix';
  const externalId = `asaas_${providerPaymentId}`.slice(0, 120);
  const createdResult = await pool.query(
    `
      INSERT INTO payments (
        user_id, subscription_id, amount, method, status, external_id, provider,
        provider_payment_id, provider_payload
      )
      VALUES ($1, $2, $3, $4, 'pending', $5, 'asaas', $6, $7::jsonb)
      ON CONFLICT (provider_payment_id) WHERE provider_payment_id IS NOT NULL
      DO NOTHING
      RETURNING *
    `,
    [
      subscription.user_id,
      subscription.id,
      Number(providerPayment.amount || SUBSCRIPTION_AMOUNT),
      billingMethod,
      externalId,
      providerPaymentId,
      JSON.stringify({
        providerStatus: 'received_from_webhook',
        providerExternalReference: providerPayment.externalId || '',
        subscriptionId: providerSubscriptionId,
        checkoutId: providerPayment.checkoutId || '',
        billingType: providerPayment.billingType || providerPayment.statusDetail || '',
        subscriptionPlan: subscription.plan,
        subscriptionStatus: subscription.status,
        subscriptionExpiresAt: subscription.expires_at,
      }),
    ]
  );

  if (createdResult.rows[0]) return createdResult.rows[0];
  const concurrentResult = await pool.query(
    'SELECT * FROM payments WHERE provider_payment_id = $1 LIMIT 1',
    [providerPaymentId]
  );
  return concurrentResult.rows[0] || null;
}

async function findCheckoutPayment(checkoutId) {
  const result = await pool.query(
    `
      SELECT *
      FROM payments
      WHERE provider = 'asaas_checkout'
        AND (
          provider_payment_id = $1
          OR provider_payload->>'checkoutId' = $1
        )
      ORDER BY created_at DESC
      LIMIT 1
    `,
    [checkoutId]
  );
  return result.rows[0] || null;
}

async function markWebhookEventProcessed(eventId) {
  await pool.query(
    `
      UPDATE payment_webhook_events
      SET processed = TRUE, processed_at = NOW()
      WHERE id = $1
    `,
    [eventId]
  );
}

async function readSubscriptionView(userId, managedConfig) {
  if (!managedConfig) return getInstallerPlanSnapshot(userId);

  // A webhook updates the trial and entitlement together. Read that same
  // version of both, even if a reversal arrives while we count usage.
  const db = await pool.connect();
  try {
    await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    const view = await getInstallerPlanSnapshot(userId, db);
    const trial = await managedAsaas.getTrial(db, managedConfig, userId);
    await db.query('COMMIT');
    return { ...view, managedTrial: managedAsaas.summarizeTrial(trial, new Date(), managedConfig),
      hosted: trial?.hosted === true, canHost: managedAsaas.canOfferHosted(managedConfig, userId, trial) };
  } catch (error) {
    await db.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    db.release();
  }
}

exports.getSubscription = async (req, res) => {
  try {
    const adminAccess = Boolean(req.user?.is_admin);
    const managedConfig = adminAccess ? null : managedAsaas.getBillingConfig(process.env);
    const [pendingPayment, { planAccess, subscription, managedTrial, hosted, canHost }] = await Promise.all([
      getPendingPayment(req.userId),
      readSubscriptionView(req.userId, managedConfig),
    ]);
    const complimentaryAccess = adminAccess;
    const signupsPaused = legacyCheckoutBlocked(process.env);
    const paymentMode = signupsPaused && !complimentaryAccess ? 'disabled' : getPaymentMode(complimentaryAccess);
    const offer = getOfferPreview(process.env, SUBSCRIPTION_AMOUNT, adminAccess);
    if (offer && (managedTrial || canHost)) {
      const eligible = !planAccess.is_pro && (canHost || (!managedConfig.publicCheckout && !hosted && managedTrial?.state === 'eligible' &&
        managedAsaas.canStartManagedTrial(managedConfig, req.userId)));
      offer.previous_billing = eligible && (Boolean(pendingPayment) || await managedAsaas.hasEarlierBilling(pool, req.userId));
      offer.checkout_available = eligible && !offer.previous_billing;
      offer.managed_trial = managedTrial ?? null;
      if (canHost || hosted) offer.self_service = true;
      if (managedConfig.environment === 'production' || offer.self_service) {
        offer.checkout_environment = managedConfig.environment;
        offer.consent_version = managedConfig.publicCheckout ? managedAsaas.PUBLIC_CONSENT :
          offer.self_service ? managedAsaas.HOSTED_CONSENT : managedAsaas.PILOT_CONSENT;
        offer.first_charge_on = managedAsaas.firstChargeDate();
      }
    }

    return res.json({
      ...subscription,
      plan: planAccess.plan,
      status: 'active',
      can_use_app: true,
      can_use_premium: planAccess.can_use_premium,
      is_expired: false,
      requires_payment: false,
      access_mode: planAccess.access_mode,
      pricing: {
        amount: SUBSCRIPTION_AMOUNT,
        currency: 'BRL',
        period: 'mês',
        label: 'InstalarPro Pro',
      },
      offer_preview: offer,
      plan_benefits: getPlanBenefits(),
      plan_access: planAccess,
      limits: planAccess.limits,
      usage: planAccess.usage,
      remaining: planAccess.remaining,
      features: planAccess.features,
      plans: {
        free: {
          label: 'InstalarPro Grátis',
          price: 0,
          description: 'Acesso às ferramentas essenciais, sem cobrança automática.',
        },
        pro: {
          label: 'InstalarPro Pro',
          price: SUBSCRIPTION_AMOUNT,
          description: 'Recursos avançados e uso sem limites.',
        },
      },
      payment_mode: paymentMode,
      provider_error: !signupsPaused && paymentMode === 'disabled'
        ? 'O provedor de pagamento ainda não possui credenciais de produção.'
        : null,
      payment_notice: adminAccess
        ? 'Acesso administrativo liberado sem cobrança.'
        : planAccess.is_pro
              ? 'Seu plano Pro está ativo.'
            : offer?.checkout_available ? 'Escolha o plano e confira a data da primeira cobrança.'
            : signupsPaused
              ? 'A contratação de novas assinaturas ainda não está disponível.'
            : paymentMode === 'asaas'
              ? 'O plano Grátis não expira. Quando quiser, assine o Pro por Pix ou cartão mensal com segurança pela Asaas.'
              : paymentMode === 'manual'
                ? 'Pagamento manual habilitado apenas para desenvolvimento.'
                : 'Pagamento indisponível até a configuração das credenciais da Asaas.',
      pending_payment: pendingPayment ? serializeStoredPayment(pendingPayment) : null,
    });
  } catch (_error) {
    return res.status(500).json({ error: 'Erro ao buscar assinatura.' });
  }
};

exports.createTrialCheckout = async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const managedConfig = managedAsaas.getBillingConfig(process.env);
    if (managedConfig && !req.user?.is_admin) {
      const accepted = managedConfig.environment === 'production' || managedConfig.selfService ? req.body : req.body?.accepted;
      const data = await managedAsaas.startTrial(pool, managedConfig, req.userId, req.body?.plan, accepted,
        SUBSCRIPTION_AMOUNT);
      return res.status(201).json(data);
    }
    const result = await createTrialCheckout({
      env: process.env,
      isAdmin: Boolean(req.user?.is_admin),
      plan: req.body?.plan,
      accepted: req.body?.accepted,
      monthlyPrice: SUBSCRIPTION_AMOUNT,
    });
    return res.status(result.status).json(result.data);
  } catch (error) {
    if (error instanceof managedAsaas.BillingError) return res.status(error.status).json({ error: error.message });
    return res.status(502).json({
      error: 'Não foi possível gerar o checkout. Confira o status no Asaas antes de tentar novamente.',
      code: 'TRIAL_CHECKOUT_ERROR',
    });
  }
};

exports.refreshManagedTrial = async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const config = managedAsaas.getBillingConfig(process.env);
  if (!config) return res.sendStatus(404);
  try {
    return res.json(await managedAsaas.refreshTrial(pool, config, req.userId));
  } catch (error) {
    if (error instanceof managedAsaas.BillingError) return res.status(error.status).json({ error: error.message });
    return res.status(502).json({ error: 'A consulta ao Asaas não foi concluída. Tente novamente em instantes.' });
  }
};

exports.receiveManagedTrialEvent = async (req, res) => {
  const config = managedAsaas.getBillingConfig(process.env);
  if (!config) return res.sendStatus(404);
  try {
    await managedAsaas.handleManagedEvent(pool, config, req.get('asaas-access-token'), req.body);
    return res.sendStatus(200);
  } catch (error) {
    if (error instanceof managedAsaas.BillingError && error.status === 401) return res.sendStatus(401);
    // No request bodies, payer data, provider responses or credentials in logs.
    return res.sendStatus(503);
  }
};

exports.getLaunchBillingStatus = async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!req.user?.is_admin) return res.status(403).json({ error: 'Acesso não autorizado.' });
  const destination = await checkNextAccount(process.env);
  const config = managedAsaas.getBillingConfig(process.env);
  return res.json({
    destination, real_checkout_available: destination === 'verified_destination' && config?.publicCheckout === true,
    pilot_receiver_enabled: config?.environment === 'production',
    pilot_enrollment_configured: destination === 'verified_destination' && config?.environment === 'production' && config.enrollment,
  });
};

async function createManualPayment(req, subscription, db) {
  const manualPix = await generatePix(SUBSCRIPTION_AMOUNT, crypto.randomBytes(12).toString('hex'));
  const paymentResult = await db.query(
    `
      INSERT INTO payments (
        user_id, subscription_id, amount, method, status, external_id, provider,
        pix_qr_code, pix_copy_paste, provider_payload
      )
      VALUES ($1, $2, $3, 'pix', 'pending', $4, 'manual', $5, $6, $7::jsonb)
      RETURNING *
    `,
    [
      req.userId,
      subscription.id,
      SUBSCRIPTION_AMOUNT,
      manualPix.externalId,
      manualPix.qrCodeImage,
      manualPix.copyPaste,
      JSON.stringify({
        provider: 'manual',
        description: manualPix.description,
        recipientName: manualPix.recipientName,
        city: manualPix.city,
        subscriptionPlan: subscription.plan,
        subscriptionStatus: subscription.status,
        subscriptionExpiresAt: subscription.expires_at,
      }),
    ]
  );

  return paymentResult.rows[0];
}

exports.createPayment = async (req, res) => {
  if (legacyCheckoutBlocked(process.env)) {
    return res.status(503).json({
      error: 'A contratação de novas assinaturas ainda não está disponível.',
      code: 'SUBSCRIPTION_SIGNUPS_PAUSED',
    });
  }
  let db;
  let localPayment;
  const useAsaas = isAsaasConfigured();

  try {
    if (!useAsaas && !isManualConfirmationEnabled()) {
      return res.status(503).json({
        error: 'Pagamento indisponível até a configuração das credenciais da Asaas.',
        code: 'PAYMENT_PROVIDER_DISABLED',
      });
    }

    db = await pool.connect();
    await db.query('BEGIN');
    await db.query('SELECT pg_advisory_xact_lock($1)', [Number(req.userId)]);

    const pendingPayment = await getPendingPayment(req.userId, db);
    if (pendingPayment) {
      await db.query('COMMIT');
      return res.json(serializeStoredPayment(pendingPayment));
    }

    const planAccess = await getInstallerPlanAccess(req.userId, db, { includeUsage: false });
    const subscription = await ensureSubscription(req.userId, db);

    if (planAccess.is_pro && !req.user?.is_admin) {
      await db.query('COMMIT');
      return res.status(409).json({
        error: 'Seu plano Pro já está ativo.',
        code: 'SUBSCRIPTION_ALREADY_PRO',
      });
    }

    if (!useAsaas) {
      localPayment = await createManualPayment(req, subscription, db);
      await db.query('COMMIT');
    } else {
      const externalId = `instalapro_${req.userId}_${crypto.randomUUID()}`.slice(0, 64);
      const paymentResult = await db.query(
        `
          INSERT INTO payments (
            user_id, subscription_id, amount, method, status, external_id, provider, provider_payload
          )
          VALUES ($1, $2, $3, 'pix_credit_card', 'pending', $4, 'asaas_checkout', $5::jsonb)
          RETURNING *
        `,
        [
          req.userId,
          subscription.id,
          SUBSCRIPTION_AMOUNT,
          externalId,
          JSON.stringify({
            providerStatus: 'creating',
            idempotencyKey: externalId,
            billingType: 'PIX,CREDIT_CARD',
            subscriptionPlan: subscription.plan,
            subscriptionStatus: subscription.status,
            subscriptionExpiresAt: subscription.expires_at,
          }),
        ]
      );
      localPayment = paymentResult.rows[0];
      await db.query('COMMIT');
    }
  } catch (error) {
    await db?.query('ROLLBACK').catch(() => null);
    console.error('Erro ao preparar pagamento.', error);
    return res.status(500).json({ error: 'Erro ao preparar pagamento.' });
  } finally {
    db?.release();
  }

  try {
    if (useAsaas) {
      const userResult = await pool.query(
        `
          SELECT name, email, phone, document_id, asaas_customer_id
          FROM users
          WHERE id = $1 AND deleted_at IS NULL
          LIMIT 1
        `,
        [req.userId]
      );
      const user = userResult.rows[0];
      if (!user) {
        const error = new Error('Usuário não encontrado para gerar a cobrança.');
        error.code = 'PAYMENT_CUSTOMER_REQUIRED';
        throw error;
      }

      let customerId = String(user.asaas_customer_id || '').trim();
      if (!customerId) {
        const customer = await findOrCreateCustomer({
          userId: req.userId,
          name: user.name,
          email: user.email,
          phone: user.phone,
          cpfCnpj: user.document_id,
        });
        customerId = customer.id;
        await pool.query(
          `
            UPDATE users
            SET asaas_customer_id = $2, updated_at = NOW()
            WHERE id = $1
          `,
          [req.userId, customerId]
        );
      }

      const providerPayment = await createRecurringCheckout({
        customerId,
        amount: SUBSCRIPTION_AMOUNT,
        externalId: localPayment.external_id,
        callbackBaseUrl: getPublicAppUrl(req),
      });
      localPayment = await updatePaymentFromProvider(localPayment, providerPayment, req);
    }

    await logAudit({
      actorUserId: req.userId,
      action: `subscription.payment_created_${localPayment.provider}`,
      entityType: 'payment',
      entityId: localPayment.id,
      metadata: {
        provider: localPayment.provider,
        externalId: localPayment.external_id,
        providerPaymentId: localPayment.provider_payment_id || null,
        status: localPayment.status,
      },
      req,
    });

    return res.json(serializeStoredPayment(localPayment));
  } catch (error) {
    if (localPayment?.id) {
      await pool.query(
        `
          UPDATE payments
          SET status = 'failed',
              provider_payload = provider_payload || $2::jsonb,
              updated_at = NOW()
          WHERE id = $1
        `,
        [
          localPayment.id,
          JSON.stringify({
            providerStatus: 'creation_failed',
            errorCode: error.code || 'PAYMENT_CREATION_FAILED',
          }),
        ]
      ).catch(() => null);
    }

    console.error('Erro ao gerar pagamento no provedor.', error.code || error.message);
    const customerErrorCodes = new Set([
      'PAYMENT_CUSTOMER_REQUIRED',
      'PAYMENT_CUSTOMER_NAME_REQUIRED',
      'PAYMENT_CUSTOMER_DOCUMENT_REQUIRED',
    ]);
    const status = customerErrorCodes.has(error.code) ? 400 : 502;
    return res.status(status).json({
      error: customerErrorCodes.has(error.code)
        ? error.message
        : 'Não foi possível abrir a assinatura mensal na Asaas. Tente novamente.',
      code: error.code || 'PAYMENT_PROVIDER_ERROR',
    });
  }
};

exports.checkPayment = async (req, res) => {
  try {
    let payment = await getPaymentByExternalId(req.params.externalId, req.userId);

    if (!payment) {
      return res.status(404).json({ error: 'Pagamento não encontrado.' });
    }

    if (String(payment.provider || '').startsWith('asaas') && payment.status === 'pending') {
      payment = await syncAsaasPayment(payment, req);
    }

    return res.json({ status: payment.status, ...serializeStoredPayment(payment) });
  } catch (error) {
    console.error('Erro ao verificar pagamento.', error.code || error.message);
    return res.status(502).json({ error: 'Não foi possível verificar o pagamento agora.' });
  }
};

exports.confirmPayment = async (req, res) => {
  try {
    if (!isManualConfirmationEnabled()) {
      return res.status(403).json({ error: 'Confirmação manual desativada neste ambiente.' });
    }

    const payment = await getPaymentByExternalId(req.params.externalId, req.userId);
    if (!payment) return res.status(404).json({ error: 'Pagamento não encontrado.' });
    if (payment.provider !== 'manual') {
      return res.status(403).json({ error: 'Este pagamento exige confirmação automática do provedor.' });
    }

    const updatedPayment = payment.status === 'paid'
      ? payment
      : await activateSubscription(payment.id, req);

    await logAudit({
      actorUserId: req.userId,
      action: 'subscription.payment_confirmed_manual',
      entityType: 'payment',
      entityId: payment.id,
      metadata: { provider: 'manual', externalId: payment.external_id },
      req,
    });

    return res.json({ status: updatedPayment.status });
  } catch (_error) {
    return res.status(500).json({ error: 'Erro ao confirmar pagamento.' });
  }
};

exports.cancelSubscription = async (req, res) => {
  try {
    await getInstallerPlanAccess(req.userId);
    const subscription = await ensureSubscription(req.userId);

    if (subscription.provider === managedAsaas.PROVIDER || req.query?.managed_trial === '1') {
      const config = managedAsaas.getBillingConfig(process.env);
      if (!config) return res.status(503).json({ error: 'Não foi possível acessar a conta Asaas para cancelar. Fale com o suporte.' });
      const trial = await managedAsaas.refreshTrial(pool, config, req.userId, { cancel: true });
      return res.json({ trial, message: 'Recorrência cancelada no Asaas. Seus dados continuam salvos.' });
    }

    if (subscription.provider === 'asaas' && subscription.provider_subscription_id) {
      await cancelRecurringSubscription(subscription.provider_subscription_id);
    }

    const result = await pool.query(
      `
        UPDATE subscriptions
        SET
          plan = 'free',
          status = 'active',
          expires_at = NULL,
          provider_subscription_id = NULL,
          billing_method = NULL,
          updated_at = NOW()
        WHERE id = $1
        RETURNING *
      `,
      [subscription.id]
    );

    await pool.query(
      `
        INSERT INTO notifications (user_id, title, message, type, read)
        VALUES ($1, 'Plano alterado', 'Seu plano voltou para o InstalarPro Grátis. Nenhum dado foi apagado.', 'info', FALSE)
      `,
      [req.userId]
    );

    await logAudit({
      actorUserId: req.userId,
      action: 'subscription.downgraded_to_free',
      entityType: 'subscription',
      entityId: subscription.id,
      metadata: { previousPlan: subscription.plan, provider: subscription.provider || null },
      req,
    });

    return res.json({
      subscription: result.rows[0],
      message: 'Plano Grátis ativado. Seus dados continuam salvos.',
    });
  } catch (error) {
    if (error instanceof managedAsaas.BillingError) return res.status(error.status).json({ error: error.message });
    console.error('Erro ao cancelar assinatura.', error.code || error.message);
    return res.status(error?.code?.startsWith('ASAAS_') ? 502 : 500).json({
      error: 'Não foi possível cancelar a recorrência agora. Tente novamente ou fale com o suporte.',
      code: error.code || 'SUBSCRIPTION_CANCEL_FAILED',
    });
  }
};

exports.handleAsaasWebhook = async (req, res) => {
  const eventId = String(req.body?.id || '').trim().slice(0, 160);
  const eventType = String(req.body?.event || '').trim().slice(0, 60);
  const isCheckoutEvent = eventType.startsWith('CHECKOUT_');
  const providerPaymentId = String(
    isCheckoutEvent ? req.body?.checkout?.id : req.body?.payment?.id
  ).trim().slice(0, 120);
  const webhookToken = String(req.headers['asaas-access-token'] || '').trim();

  if (!isAsaasWebhookConfigured()) {
    return res.status(503).json({ error: 'Token do webhook da Asaas não configurado.' });
  }

  if (!validateWebhookToken(webhookToken)) {
    return res.status(401).json({ error: 'Token do webhook inválido.' });
  }

  if (!eventId || !eventType || !providerPaymentId) {
    return res.status(400).json({ error: 'Notificação de pagamento inválida.' });
  }

  try {
    const eventResult = await pool.query(
      `
        INSERT INTO payment_webhook_events (
          provider, event_id, event_type, provider_payment_id, payload
        )
        VALUES ('asaas', $1, $2, $3, $4::jsonb)
        ON CONFLICT (provider, event_id)
        DO UPDATE SET
          event_type = EXCLUDED.event_type,
          provider_payment_id = EXCLUDED.provider_payment_id,
          payload = EXCLUDED.payload
        RETURNING *
      `,
      [eventId, eventType, providerPaymentId, JSON.stringify(req.body || {})]
    );
    const event = eventResult.rows[0];

    if (event.processed) {
      return res.status(200).json({ received: true, duplicate: true });
    }

    let localPayment;
    let providerPayment;

    if (isCheckoutEvent) {
      localPayment = await findCheckoutPayment(providerPaymentId);

      if (localPayment) {
        const previousPayload = getProviderPayload(localPayment);
        const checkoutPayment = parseRecurringCheckout(req.body?.checkout, {
          amount: localPayment.amount,
          customerId: previousPayload.customerId,
          externalId: localPayment.external_id,
          ticketUrl: previousPayload.ticketUrl,
        });

        if (eventType === 'CHECKOUT_PAID') {
          providerPayment = await findPaymentByCheckoutId(providerPaymentId).catch(() => null);
          providerPayment = providerPayment || checkoutPayment;
        } else if (localPayment.status !== 'paid') {
          providerPayment = checkoutPayment;
        }
      }
    } else {
      providerPayment = await getPixPayment(providerPaymentId, {
        includePixQrCode: true,
      });
      localPayment = await findOrCreateRecurringPayment(providerPayment);
    }

    if (!localPayment) {
      await markWebhookEventProcessed(event.id);
      return res.status(200).json({ received: true, matched: false });
    }

    if (providerPayment) {
      await updatePaymentFromProvider(localPayment, providerPayment, req);
    }
    await markWebhookEventProcessed(event.id);

    return res.status(200).json({ received: true, matched: true });
  } catch (error) {
    console.error('Erro ao processar webhook da Asaas.', error.code || error.message);
    return res.status(500).json({ error: 'Falha ao processar notificação.' });
  }
};
