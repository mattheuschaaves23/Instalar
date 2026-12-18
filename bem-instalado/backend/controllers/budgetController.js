const fs = require('fs/promises');
const pool = require('../config/database');
const generateBudgetPDF = require('../utils/generatePDF');
const generateWhatsAppLink = require('../utils/whatsapp');
const { buildInterestWhatsAppLink } = require('../utils/interestContact');
const { blockPairAllowedSql, activeModerationProfileSql } = require('../services/moderationAccess');
const { normalizeBrazilianWhatsApp } = require('../utils/installerEligibility');
const { parseLocalDateTime } = require('../utils/appTimeZone');
const productLimits = require('../../shared/quoteProducts.json');
const {
  getInstallerPlanAccess,
  isLimitReached,
  upgradeRequired,
} = require('../services/planAccess');

const DEFAULT_ROLL_AREA = 4.5;
const MAX_ROLL_AREA = 1000;
const MAX_INSTALLATION_ROLLS = 2147483647; // INTEGER
const MAX_REMOVAL_ROLLS = 1000;
const MAX_BUDGET_AMOUNT = 99_999_999.99; // NUMERIC(10, 2)
const UPFRONT_PAYMENT_METHODS = new Set([
  'pix',
  'boleto',
  'debit_card',
  'credit_card',
  'cash',
  'bank_transfer',
]);
const UPFRONT_PAYMENT_LABELS = {
  pix: 'Pix',
  boleto: 'Boleto',
  debit_card: 'Cartão de débito',
  credit_card: 'Cartão à vista',
  cash: 'Dinheiro',
  bank_transfer: 'Transferência',
};

function normalizeNumber(value) {
  return Number(value || 0);
}

function normalizeInteger(value) {
  const parsed = Number(value);
  return Number.isInteger(parsed) ? parsed : null;
}

function normalizeBoolean(value) {
  if (typeof value === 'boolean') {
    return value;
  }

  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    return normalized === 'true' || normalized === '1' || normalized === 'sim' || normalized === 'yes';
  }

  if (typeof value === 'number') {
    return value === 1;
  }

  return false;
}

function normalizeString(value) {
  return String(value || '').trim();
}

function normalizePricingMode(value) {
  const normalized = normalizeString(value).toLowerCase();
  if (normalized === 'fixed') return 'fixed';
  if (normalized === 'square_meter' || normalized === 'm2') {
    return 'square_meter';
  }
  return 'roll';
}

function normalizeUpfrontPaymentTerms(value) {
  if (value === undefined || value === null) {
    return [];
  }

  if (!Array.isArray(value)) {
    throw new Error('VALIDATION_UPFRONT_PAYMENT_TERMS');
  }

  const methods = new Set();

  return value.map((term) => {
    const method = normalizeString(term?.method).toLowerCase();
    const discountPercent = term?.discount_percent === undefined || term?.discount_percent === null || term?.discount_percent === ''
      ? 0
      : Number(term.discount_percent);

    if (
      !UPFRONT_PAYMENT_METHODS.has(method) ||
      methods.has(method) ||
      !Number.isFinite(discountPercent) ||
      discountPercent < 0 ||
      discountPercent > 100
    ) {
      throw new Error('VALIDATION_UPFRONT_PAYMENT_TERMS');
    }

    methods.add(method);
    return {
      method,
      label: UPFRONT_PAYMENT_LABELS[method],
      discount_percent: Math.round(discountPercent * 100) / 100,
    };
  });
}

function formatUpfrontPaymentTerms(value) {
  try {
    return normalizeUpfrontPaymentTerms(value)
      .map((term) => `${term.label}${term.discount_percent > 0 ? ` (${term.discount_percent}% de desconto)` : ''}`)
      .join(', ');
  } catch (_error) {
    return '';
  }
}

function firstFilled(...values) {
  for (const value of values) {
    const normalized = normalizeString(value);
    if (normalized) {
      return normalized;
    }
  }

  return '';
}

function buildServiceLocation(client) {
  const street = normalizeString(client?.street);
  const number = normalizeString(client?.house_number);
  const neighborhood = normalizeString(client?.neighborhood);
  const city = normalizeString(client?.city);
  const state = normalizeString(client?.state);
  const zipCode = normalizeString(client?.zip_code);
  const reference = firstFilled(client?.address_reference, client?.address);

  const line1 = [street, number && `Nº ${number}`].filter(Boolean).join(', ');
  const line2 = [neighborhood, [city, state].filter(Boolean).join(' - ')].filter(Boolean).join(', ');
  const baseAddress = [line1, line2, zipCode && `CEP ${zipCode}`].filter(Boolean).join(' • ');
  const fullAddress = firstFilled(baseAddress, client?.address, 'Endereço não informado');

  return {
    street: street || null,
    number: number || null,
    neighborhood: neighborhood || null,
    city: city || null,
    state: state || null,
    zipCode: zipCode || null,
    reference: reference || null,
    fullAddress,
  };
}

function isPositiveNumber(value) {
  return Number.isFinite(value) && value > 0;
}

// O app e o site mandam o horario do datetime-local sem fuso ("2026-11-19 09:00:00"),
// que e horario de Sao Paulo. Grava o instante exato (coluna TIMESTAMPTZ).
function parseScheduleDateTime(value) {
  const raw = normalizeString(value);
  if (!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(raw)) {
    return null;
  }

  const parsed = parseLocalDateTime(raw);
  if (!parsed) {
    return null;
  }

  return {
    parsed,
    dbTimestamp: parsed,
  };
}

const ACTIVE_DRAFT_REQUEST_STATUSES = ['selected', 'proposal_sent', 'scheduled', 'in_progress'];

async function findDraftRequest(db, budgetId, installerId, lock = false) {
  const { rows } = await db.query(
    `SELECT sr.id, sr.status, sr.client_name, sr.client_phone, sr.client_email, sr.city, sr.state,
            sr.neighborhood, sr.zip_code, sr.address_reference, sr.service_label, sr.place_label,
            sr.rooms, sr.measurement_detail, sr.wall_size, sr.roll_count, sr.material_label, sr.details,
            sr.direct_quote_details, (sr.direct_installer_id IS NOT NULL) AS is_direct,
            (SELECT i.quote_preview FROM service_request_interests i
              WHERE i.request_id = sr.id AND i.installer_id = b.user_id AND i.status = 'selected') AS quote_preview
       FROM service_requests sr
       JOIN budgets b ON b.source_service_request_id = sr.id
      WHERE b.id = $1 AND b.user_id = $2 AND b.status = 'draft'
        AND sr.selected_installer_id = b.user_id
      ${lock ? 'FOR UPDATE OF sr, b' : ''}`,
    [budgetId, installerId]
  );
  return rows[0];
}

async function attachDraftClient(db, installerId, request, planAccess) {
  const name = request.client_name.trim().slice(0, 100);
  const reference = request.direct_quote_details?.complement !== undefined
    ? request.direct_quote_details.complement || null : request.address_reference || null;
  const email = request.client_email || null;
  const street = request.direct_quote_details?.street || null;
  const number = request.direct_quote_details?.house_number || null;
  const address = street
    ? buildServiceLocation({ ...request, street, house_number: number, address_reference: reference }).fullAddress
    : reference;
  const values = [
    installerId, name, request.client_phone, email, request.city, request.state,
    request.neighborhood, request.zip_code, reference, street, number, address,
  ];
  // Match contact AND location, without replacing any saved client data.
  const existing = await db.query(
    `SELECT id FROM clients
      WHERE user_id = $1 AND name = $2
        AND regexp_replace(phone, '[^0-9]', '', 'g') = regexp_replace($3, '[^0-9]', '', 'g')
        AND COALESCE(email, '') = COALESCE($4, '')
        AND COALESCE(city, '') = COALESCE($5, '')
        AND COALESCE(state, '') = COALESCE($6, '')
        AND COALESCE(neighborhood, '') = COALESCE($7, '')
        AND COALESCE(zip_code, '') = COALESCE($8, '')
        AND COALESCE(address_reference, '') = COALESCE($9, '')
        AND COALESCE(street, '') = COALESCE($10, '')
        AND COALESCE(house_number, '') = COALESCE($11, '')
        AND COALESCE(address, '') = COALESCE($12, '')
      ORDER BY id LIMIT 1 FOR KEY SHARE`,
    values
  );
  if (existing.rows[0]) return existing.rows[0].id;
  if (isLimitReached(planAccess, 'clients')) return null;

  const created = await db.query(
    `INSERT INTO clients (
       user_id, name, phone, email, city, state, neighborhood, zip_code, address_reference, street, house_number, address, whatsapp
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id`,
    [...values, request.is_direct ? request.client_phone : null]
  );
  return created.rows[0].id;
}

exports.getBudgetDraft = async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0 || id > 2147483647) {
      return res.status(400).json({ error: 'Rascunho inválido.' });
    }
    const request = await findDraftRequest(pool, id, req.userId);
    if (!request) return res.status(404).json({ error: 'Rascunho não encontrado ou já concluído.' });
    if (!ACTIVE_DRAFT_REQUEST_STATUSES.includes(request.status)) {
      return res.status(409).json({ error: 'Este pedido foi encerrado e o rascunho não pode ser concluído.' });
    }
    return res.set('Cache-Control', 'private, no-store').json({ request });
  } catch (_error) {
    return res.status(500).json({ error: 'Não foi possível abrir o rascunho.' });
  }
};

function money(value) {
  return typeof value === 'number' && value > 0 && value <= MAX_BUDGET_AMOUNT && Math.round(value * 100) / 100 === value;
}

function requestedProducts(value) {
  if (!Array.isArray(value) || !value.length || value.length > productLimits.maximumItems) return null;
  const items = [];
  const ids = new Set();
  for (const item of value) {
    const id = item?.product_id;
    const quantity = item?.quantity;
    if (!Number.isInteger(id) || id < 1 || id > 2147483647 || ids.has(id) ||
        !Number.isInteger(quantity) || quantity < 1 || quantity > productLimits.maximumQuantity) return null;
    ids.add(id);
    items.push({ product_id: id, quantity });
  }
  return items;
}

// No contact details or access credentials are returned to the quote editor.
// Lock the request first, just like the selection flow, then the interest.
async function findOpportunityQuote(db, req, lock = false) {
  const requestId = Number(req.params.requestId);
  if (!Number.isInteger(requestId) || requestId < 1 || requestId > 2147483647) return null;
  const result = await db.query(
    `SELECT sr.id, sr.service_label, sr.place_label, sr.neighborhood, sr.city, sr.state, sr.rooms,
            sr.material_label, sr.measurement_detail, sr.wall_size, sr.roll_count, sr.details,
            sr.direct_quote_details->'environments' AS request_environments,
            sr.status, sr.expires_at, sr.client_phone, sr.whatsapp_contact_consent_at, sr.client_user_id, sr.client_access_token,
            i.id AS interest_id, i.quote_preview, u.name, u.business_name,
            u.city AS installer_city, u.state AS installer_state
       FROM service_requests sr
       JOIN service_request_interests i ON i.request_id = sr.id AND i.installer_id = $2
       JOIN users u ON u.id = i.installer_id
      WHERE sr.id = $1 AND sr.status = 'open' AND i.status = 'interested'
        AND sr.selected_installer_id IS NULL AND sr.direct_installer_id IS NULL
        AND (sr.expires_at IS NULL OR sr.expires_at > NOW()) AND sr.whatsapp_contact_consent_at IS NOT NULL
        AND sr.moderation_hidden_at IS NULL AND u.deleted_at IS NULL AND u.moderation_hidden_at IS NULL
        AND ${activeModerationProfileSql('sr.client_user_id')} AND ${blockPairAllowedSql('sr.client_user_id', '$2')}
      ${lock ? 'FOR UPDATE OF sr, i' : ''}`,
    [requestId, req.userId]
  );
  return result.rows[0];
}

const real = (value) => Number(value).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\u00a0/g, ' ');

async function quoteMessage(budget, service = '') {
  const { installmentInfo, installmentAmountLabel, installmentConditionsLabel } = await import('../../shared/installmentTerms.mjs');
  const installment = installmentInfo(budget);
  const upfront = formatUpfrontPaymentTerms(budget.payment_terms);
  const items = budget.product_items?.length
    ? budget.product_items.map((product) => `• ${product.quantity} × ${product.name} — ${real(product.unit_price * product.quantity)}`)
    : (budget.environments || []).map((room) => {
      const rolls = Number(room.rolls_manual ?? room.rolls_auto);
      const measure = budget.pricing_mode === 'square_meter' && Number(room.area) > 0
        ? `${Number(room.area).toLocaleString('pt-BR')} m²`
        : rolls > 0 ? `${rolls} ${rolls === 1 ? 'rolo' : 'rolos'}` : '';
      return `• ${room.name}${measure ? ' · ' + measure : ''} — ${real(room.total)}`;
    });
  const heading = budget.id ? `Orçamento #${budget.id}` : `Orçamento · ${service || 'Instalação de papel de parede'}`;
  return [
    [`*${heading}*`, ...items].join('\n'),
    [
      `*Total: ${real(budget.total_amount)}*`,
      Number(budget.removal_cost) > 0 && `Remoção já incluída no total: ${real(budget.removal_cost)}`,
      upfront && `À vista: ${upfront}`,
      installment.enabled && `Cartão: até ${installmentAmountLabel(installment)}. ${installmentConditionsLabel(installment)}`,
    ].filter(Boolean).join('\n'),
  ].join('\n\n');
}

async function opportunityQuoteLink(req, row, quote) {
  return buildInterestWhatsAppLink(req, {
    id: req.userId, name: row.name, business_name: row.business_name, city: row.installer_city, state: row.installer_state,
  }, row, await quoteMessage(quote, row.service_label));
}

exports.getOpportunityQuote = async (req, res) => {
  try {
    const row = await findOpportunityQuote(pool, req);
    if (!row || !normalizeBrazilianWhatsApp(row.client_phone)) {
      return res.status(404).json({ error: 'Pedido indisponível para orçamento pelo WhatsApp.' });
    }
    const { id, service_label, place_label, neighborhood, city, state, rooms, material_label,
      measurement_detail, wall_size, roll_count, details, quote_preview } = row;
    return res.set('Cache-Control', 'private, no-store').json({ request: {
      id, client_name: `Cliente do pedido #${id}`, service_label, place_label, neighborhood, city, state, rooms,
      material_label, measurement_detail, wall_size, roll_count, details, quote_preview,
      // Antes da escolha, compartilhe só as paredes, nunca o endereço privado do pedido.
      ...(row.request_environments && { direct_quote_details: { environments: row.request_environments } }),
    } });
  } catch {
    return res.status(500).json({ error: 'Não foi possível abrir o orçamento deste pedido.' });
  }
};

async function writeBudget(req, res, editing = false, preview = false) {
  let db;
  let transactionStarted = false;

  try {
    db = await pool.connect();
    const {
      client_id,
      environments: requestedEnvironments,
      pricing_mode,
      fixed_price,
      roll_area,
      price_per_roll,
      price_per_square_meter,
      installment_enabled,
      installments_count,
      interest_free_installments,
      installment_interest_rate,
      upfront_payment_terms,
      removal_included,
      removal_price,
      removal_price_per_roll,
      removal_rolls,
    } = req.body;
    let cleanClientId = Number(client_id);
    const draftId = editing || req.params?.id === undefined ? null : Number(req.params.id);
    const editId = editing ? Number(req.params.id) : null;
    const cleanPricingMode = normalizePricingMode(pricing_mode);
    const fixed = cleanPricingMode === 'fixed';
    const productMode = req.body.product_items !== undefined;
    const productSelections = productMode ? requestedProducts(req.body.product_items) : null;
    const manualMode = !fixed && req.body.manual_price !== undefined;
    const manualPrice = manualMode ? req.body.manual_price : null;
    if (productMode && (!fixed || !productSelections)) {
      return res.status(400).json({ error: 'Escolha itens do seu catálogo e confira as quantidades.' });
    }
    if (manualMode && !money(manualPrice)) {
      return res.status(400).json({ error: 'Informe o total do serviço, maior que zero e com até duas casas decimais.' });
    }
    if (fixed && !productMode && !money(fixed_price)) {
      return res.status(400).json({ error: 'Informe um valor fechado positivo, com até duas casas decimais, dentro do limite suportado.' });
    }
    const noMeasures = fixed || manualMode;
    const environments = noMeasures ? [] : requestedEnvironments;
    const cleanRollArea = noMeasures || roll_area === null || roll_area === undefined || String(roll_area).trim() === ''
      ? DEFAULT_ROLL_AREA
      : Number(roll_area);
    const cleanPricePerRoll = normalizeNumber(price_per_roll);
    const cleanPricePerSquareMeter = normalizeNumber(price_per_square_meter);
    const installmentsEnabled = normalizeBoolean(installment_enabled);
    const requestedInstallmentsCount = normalizeInteger(installments_count);
    const installmentsCount = installmentsEnabled ? requestedInstallmentsCount : 1;
    const requestedInterestFreeInstallments = interest_free_installments === undefined || interest_free_installments === null || interest_free_installments === ''
      ? requestedInstallmentsCount
      : normalizeInteger(interest_free_installments);
    const requestedInstallmentInterestRate = installment_interest_rate === undefined || installment_interest_rate === null || installment_interest_rate === ''
      ? 0
      : Number(installment_interest_rate);
    const interestFreeInstallments = installmentsEnabled ? requestedInterestFreeInstallments : 1;
    const installmentInterestRate = installmentsEnabled ? requestedInstallmentInterestRate : 0;
    const upfrontPaymentTerms = normalizeUpfrontPaymentTerms(upfront_payment_terms);
    const usesRemovalPerRoll = !noMeasures && Object.prototype.hasOwnProperty.call(req.body || {}, 'removal_price_per_roll');
    const hasManualRemovalRolls = !noMeasures && removal_rolls !== undefined && removal_rolls !== null;
    const manualRemovalRolls = typeof removal_rolls === 'number' ? removal_rolls : NaN;
    if (hasManualRemovalRolls && (
      !usesRemovalPerRoll ||
      !Number.isInteger(manualRemovalRolls) || manualRemovalRolls < 1 || manualRemovalRolls > MAX_REMOVAL_ROLLS
    )) {
      return res.status(400).json({ error: 'Informe de 1 a 1000 rolos inteiros para a remoção por rolo.' });
    }
    const removalIncludedByRoll = normalizeBoolean(removal_included);
    const rawRemovalPricePerRoll = removal_price_per_roll === null || removal_price_per_roll === undefined || String(removal_price_per_roll).trim() === ''
      ? 0
      : Number(removal_price_per_roll);
    const removalUnitCents = Math.round(rawRemovalPricePerRoll * 100);
    const removalPricePerRoll = hasManualRemovalRolls && rawRemovalPricePerRoll >= 0 ? removalUnitCents / 100 : rawRemovalPricePerRoll;
    const legacyRemovalIncluded = !noMeasures && normalizeBoolean(removal_included);
    const legacyRemovalPrice = removal_price === null || removal_price === undefined || String(removal_price).trim() === ''
      ? 0
      : Number(removal_price);

    if (draftId !== null && (!Number.isSafeInteger(draftId) || draftId <= 0 || draftId > 2147483647)) {
      return res.status(400).json({ error: 'Rascunho inválido.' });
    }

    if (!preview && draftId === null && (!Number.isInteger(cleanClientId) || cleanClientId <= 0)) {
      return res.status(400).json({ error: 'Cliente inválido.' });
    }

    if (editing && (!Number.isInteger(editId) || editId < 1 || editId > 2147483647)) {
      return res.status(400).json({ error: 'Orçamento inválido.' });
    }
    if (!noMeasures && (!Array.isArray(environments) || environments.length === 0)) {
      return res.status(400).json({ error: 'Cliente e ambientes são obrigatórios.' });
    }

    await db.query('BEGIN');
    transactionStarted = true;
    await db.query('SELECT pg_advisory_xact_lock($1)', [req.userId]);

    const opportunity = preview ? await findOpportunityQuote(db, req, true) : null;
    if (preview && !opportunity) return res.status(404).json({ error: 'Pedido indisponível para orçamento pelo WhatsApp.' });
    let original;
    if (editing) {
      const found = await db.query('SELECT * FROM budgets WHERE id = $1 AND user_id = $2 FOR UPDATE', [editId, req.userId]);
      original = found.rows[0];
      if (!original) return res.status(404).json({ error: 'Orçamento não encontrado.' });
      if (!['pending', 'rejected'].includes(original.status) || original.source_service_request_id) {
        return res.status(409).json({ error: 'Só é possível editar orçamentos manuais ainda não aprovados.' });
      }
      if (req.body.version && new Date(original.updated_at).toISOString() !== req.body.version) {
        return res.status(409).json({ error: 'O orçamento mudou. Abra-o novamente para editar a versão mais recente.' });
      }
    }

    let draftRequest;
    if (draftId !== null) {
      draftRequest = await findDraftRequest(db, draftId, req.userId, true);
      if (!draftRequest) {
        const existing = await db.query(
          `SELECT * FROM budgets
           WHERE id = $1 AND user_id = $2 AND source_service_request_id IS NOT NULL AND status <> 'draft'`,
          [draftId, req.userId]
        );
        if (!existing.rows[0]) return res.status(404).json({ error: 'Rascunho não encontrado.' });
        return res.json(existing.rows[0]);
      }
      if (!ACTIVE_DRAFT_REQUEST_STATUSES.includes(draftRequest.status)) {
        return res.status(409).json({ error: 'Este pedido foi encerrado e o rascunho não pode ser concluído.' });
      }
    }

    // Re-check usage under the same lock used by manual and automatic budgets.
    const planAccess = await getInstallerPlanAccess(req.userId, db);

    if (!editing && isLimitReached(planAccess, 'monthly_budgets')) {
      return upgradeRequired(res, {
        code: 'FREE_BUDGET_LIMIT',
        error: `O plano Grátis permite ${planAccess.limits.monthly_budgets} novos orçamentos por mês. Seus orçamentos atuais continuam disponíveis.`,
        planAccess,
        feature: 'unlimited_budgets',
      });
    }

    const environmentLimit = planAccess.limits.environments_per_budget;
    if (environmentLimit !== null && environments.length > environmentLimit) {
      return upgradeRequired(res, {
        code: 'PRO_MULTI_ENVIRONMENT_REQUIRED',
        error: 'Orçamentos com vários ambientes estão disponíveis no plano Pro.',
        planAccess,
        feature: 'multi_environment_budgets',
      });
    }

    if (!noMeasures && cleanPricingMode === 'roll' && !isPositiveNumber(cleanPricePerRoll)) {
      return res.status(400).json({ error: 'Preço por rolo deve ser maior que zero.' });
    }

    if (!noMeasures && cleanPricingMode === 'square_meter' && !isPositiveNumber(cleanPricePerSquareMeter)) {
      return res.status(400).json({ error: 'Preço por metro quadrado deve ser maior que zero.' });
    }

    if (!isPositiveNumber(cleanRollArea) || cleanRollArea > MAX_ROLL_AREA) {
      return res.status(400).json({ error: 'Rendimento do rolo precisa ser maior que zero e menor que 1000 m².' });
    }

    if (
      usesRemovalPerRoll &&
      removalIncludedByRoll &&
      (!Number.isFinite(removalPricePerRoll) || removalPricePerRoll < 0)
    ) {
      return res.status(400).json({ error: 'Remoção por rolo precisa ser um valor válido e não negativo.' });
    }

    if (
      !usesRemovalPerRoll &&
      legacyRemovalIncluded &&
      (!Number.isFinite(legacyRemovalPrice) || legacyRemovalPrice < 0)
    ) {
      return res.status(400).json({ error: 'Preço de remoção legado inválido.' });
    }

    if (installmentsEnabled) {
      if (!Number.isInteger(installmentsCount) || installmentsCount < 2 || installmentsCount > 12) {
        return res.status(400).json({ error: 'Parcelamento deve ser entre 2x e 12x.' });
      }

      if (!Number.isInteger(interestFreeInstallments) || interestFreeInstallments < 1 || interestFreeInstallments > installmentsCount) {
        return res.status(400).json({ error: 'Parcelas sem juros devem ficar entre 1x e o máximo do cartão.' });
      }

      if (!Number.isFinite(installmentInterestRate) || installmentInterestRate < 0 || installmentInterestRate > 100) {
        return res.status(400).json({ error: 'Juros do parcelamento devem ficar entre 0% e 100%.' });
      }
    }

    if (!draftRequest && !preview) {
      const clientCheck = await db.query('SELECT id FROM clients WHERE id = $1 AND user_id = $2 FOR KEY SHARE', [cleanClientId, req.userId]);
      if (!clientCheck.rowCount) return res.status(404).json({ error: 'Cliente não encontrado.' });
    }

    let productItems = null;
    if (productMode) {
      const snapshot = original || draftRequest?.quote_preview || opportunity?.quote_preview;
      const previous = new Map((snapshot?.product_items || []).map((item) => [item.product_id, item]));
      const newIds = productSelections.map((item) => item.product_id).filter((id) => !previous.has(id));
      const { rows } = newIds.length ? await db.query(
        `SELECT id, name, price FROM installer_products WHERE user_id = $1 AND archived_at IS NULL AND id = ANY($2::int[])`,
        [req.userId, newIds]
      ) : { rows: [] };
      const catalog = new Map(rows.map((row) => [row.id, { name: row.name, unit_price: Number(row.price) }]));
      if (catalog.size !== newIds.length) {
        return res.status(409).json({ error: 'Um item do catálogo não está mais disponível. Atualize a seleção.' });
      }
      productItems = productSelections.map((item) => {
        const product = previous.get(item.product_id) || catalog.get(item.product_id);
        return { ...item, name: product.name, unit_price: product.unit_price };
      });
    }
    let totalArea = 0;
    let totalRolls = 0;
    let subtotal = productMode
      ? productItems.reduce((sum, item) => sum + Math.round(item.unit_price * 100) * item.quantity, 0) / 100
      : fixed ? fixed_price : manualPrice || 0;
    let totalRemovalByEnvironment = 0;
    let totalRemovalRolls = 0;

    const computedEnvironments = environments.map((environment, index) => {
      const noDimensions = String(environment.height ?? '').trim() === ''
        && String(environment.width ?? '').trim() === '';
      const usesManualArea = cleanPricingMode === 'square_meter' && noDimensions;
      const name = normalizeString(environment.name) || (noDimensions ? `Ambiente ${index + 1}` : '');
      const height = normalizeNumber(environment.height);
      const width = normalizeNumber(environment.width);
      const hasManualRolls = environment.rolls_manual !== null && environment.rolls_manual !== undefined && String(environment.rolls_manual).trim() !== '';
      const rollsManual = hasManualRolls ? Number(environment.rolls_manual) : null;
      const removalIncludedByEnvironment = normalizeBoolean(environment.removal_included);
      const removalPriceByEnvironmentRaw =
        environment.removal_price === null ||
        environment.removal_price === undefined ||
        String(environment.removal_price).trim() === ''
          ? 0
          : Number(environment.removal_price);

      if (!name) {
        throw new Error('VALIDATION_ENV_NAME');
      }

      if (!noDimensions && (!isPositiveNumber(height) || !isPositiveNumber(width))) {
        throw new Error('VALIDATION_ENV_SIZE');
      }

      if (usesManualArea && !money(environment.area_manual)) {
        throw new Error('VALIDATION_ENV_AREA');
      }

      if ((hasManualRolls || (noDimensions && !usesManualArea)) && (!Number.isInteger(rollsManual) || rollsManual <= 0 || rollsManual > MAX_INSTALLATION_ROLLS)) {
        throw new Error('VALIDATION_ENV_ROLLS');
      }

      if (
        usesRemovalPerRoll &&
        removalIncludedByEnvironment &&
        (!Number.isFinite(removalPricePerRoll) || removalPricePerRoll < 0)
      ) {
        throw new Error('VALIDATION_REMOVAL_PER_ROLL');
      }

      if (
        !usesRemovalPerRoll &&
        removalIncludedByEnvironment &&
        (!Number.isFinite(removalPriceByEnvironmentRaw) || removalPriceByEnvironmentRaw < 0)
      ) {
        throw new Error('VALIDATION_ENV_REMOVAL');
      }

      const area = usesManualArea ? environment.area_manual : height * width;
      const rollsAuto = Math.ceil(area / cleanRollArea);
      if (usesManualArea && rollsAuto > MAX_INSTALLATION_ROLLS) {
        throw new Error('VALIDATION_ENV_AREA');
      }
      const rollsUsed = rollsManual || rollsAuto;
      const subtotalByEnvironment = cleanPricingMode === 'square_meter'
        ? area * cleanPricePerSquareMeter
        : rollsUsed * cleanPricePerRoll;
      const removalPriceByEnvironment = removalIncludedByEnvironment
        ? (usesRemovalPerRoll ? removalPricePerRoll : removalPriceByEnvironmentRaw)
        : 0;
      const removalTotalByEnvironment = removalIncludedByEnvironment
        ? (usesRemovalPerRoll ? rollsUsed * removalPriceByEnvironment : removalPriceByEnvironment)
        : 0;
      const total = subtotalByEnvironment + removalTotalByEnvironment;

      totalArea += area;
      totalRolls += rollsUsed;
      subtotal += subtotalByEnvironment;
      totalRemovalByEnvironment += removalTotalByEnvironment;
      totalRemovalRolls += usesRemovalPerRoll && removalIncludedByEnvironment ? rollsUsed : 0;

      return {
        name,
        height,
        width,
        area,
        rollsAuto,
        rollsManual,
        rollsUsed,
        subtotal: subtotalByEnvironment,
        pricePerSquareMeter: cleanPricingMode === 'square_meter' ? cleanPricePerSquareMeter : 0,
        pricePerRoll: cleanPricingMode === 'roll' ? cleanPricePerRoll : 0,
        removalIncluded: removalIncludedByEnvironment,
        removalPrice: removalPriceByEnvironment,
        removalTotal: removalTotalByEnvironment,
        total,
      };
    });

    if (hasManualRemovalRolls) {
      if (!totalRemovalRolls) {
        return res.status(400).json({ error: 'Marque pelo menos um ambiente para remoção.' });
      }

      const removalCents = manualRemovalRolls * removalUnitCents;
      if (subtotal + removalCents / 100 > MAX_BUDGET_AMOUNT) {
        return res.status(400).json({ error: 'O valor total do orçamento excede o limite suportado.' });
      }

      // Store the exact quote-level amount, distributing its cents across the marked
      // rooms in proportion to the original estimate, without inventing room quantities.
      let runningWeight = 0;
      let allocatedCents = 0;
      for (const environment of computedEnvironments) {
        if (!environment.removalIncluded) continue;
        runningWeight += environment.rollsUsed;
        const cumulativeCents = Math.round((runningWeight / totalRemovalRolls) * removalCents);
        environment.removalTotal = (cumulativeCents - allocatedCents) / 100;
        environment.total = environment.subtotal + environment.removalTotal;
        allocatedCents = cumulativeCents;
      }
      totalRemovalRolls = manualRemovalRolls;
      totalRemovalByEnvironment = removalCents / 100;
    }

    const hasEnvironmentRemoval = !usesRemovalPerRoll && computedEnvironments.some((environment) => environment.removalIncluded);
    const fallbackLegacyRemoval = !usesRemovalPerRoll && legacyRemovalIncluded ? legacyRemovalPrice : 0;

    if (!hasEnvironmentRemoval && fallbackLegacyRemoval > 0 && computedEnvironments.length > 0) {
      computedEnvironments[0].removalIncluded = true;
      computedEnvironments[0].removalPrice = fallbackLegacyRemoval;
      computedEnvironments[0].removalTotal = fallbackLegacyRemoval;
      computedEnvironments[0].total += fallbackLegacyRemoval;
      totalRemovalByEnvironment = fallbackLegacyRemoval;
    }

    const removalCost = totalRemovalByEnvironment;
    const totalAmount = subtotal + removalCost;
    if (!Number.isFinite(totalAmount) || totalAmount <= 0 || totalAmount > MAX_BUDGET_AMOUNT) {
      return res.status(400).json({ error: 'O valor total do orçamento está fora do limite suportado.' });
    }

    if (preview) {
      // Keep this installer's calculation separate until the client actually chooses them.
      const quote = {
        pricing_mode: cleanPricingMode, roll_area: cleanRollArea,
        price_per_roll: cleanPricePerRoll, price_per_square_meter: cleanPricePerSquareMeter,
        product_items: productItems, manual_price: manualPrice, total_amount: totalAmount,
        total_area: totalArea, total_rolls: totalRolls, removal_cost: removalCost,
        removal_rolls: totalRemovalRolls, removal_price_per_roll: removalPricePerRoll,
        installment_enabled: installmentsEnabled, installments_count: installmentsCount,
        interest_free_installments: interestFreeInstallments, installment_interest_rate: installmentInterestRate,
        payment_terms: upfrontPaymentTerms,
        environments: computedEnvironments.map((room) => ({
          name: room.name, height: room.height, width: room.width, area: room.area,
          rolls_auto: room.rollsAuto, rolls_manual: room.rollsManual, removal_included: room.removalIncluded, total: room.total,
        })),
      };
      const link = await opportunityQuoteLink(req, opportunity, quote);
      if (!link) return res.status(409).json({ error: 'O contato pelo WhatsApp não está disponível.' });
      await db.query('UPDATE service_request_interests SET quote_preview = $1::jsonb WHERE id = $2 AND installer_id = $3',
        [JSON.stringify(quote), opportunity.interest_id, req.userId]);
      await db.query('COMMIT');
      transactionStarted = false;
      return res.set('Cache-Control', 'private, no-store').json({ link });
    }

    if (draftRequest) {
      cleanClientId = await attachDraftClient(db, req.userId, draftRequest, planAccess);
      if (cleanClientId === null) {
        return upgradeRequired(res, {
          code: 'FREE_CLIENT_LIMIT',
          error: 'O limite de clientes do plano Grátis foi atingido. Libere espaço para concluir este rascunho; no Pro, o cadastro de clientes é ilimitado.',
          planAccess,
          feature: 'unlimited_clients',
        });
      }
    }

    const budgetValues = [
      req.userId,
      cleanClientId,
      cleanPricingMode,
      cleanRollArea,
      !noMeasures && cleanPricingMode === 'roll' ? cleanPricePerRoll : 0,
      !noMeasures && cleanPricingMode === 'square_meter' ? cleanPricePerSquareMeter : 0,
      totalRolls,
      totalArea,
      subtotal,
      removalCost,
      usesRemovalPerRoll && totalRemovalRolls > 0,
      usesRemovalPerRoll && totalRemovalRolls > 0 ? removalPricePerRoll : 0,
      usesRemovalPerRoll ? totalRemovalRolls : 0,
      totalAmount,
      installmentsEnabled,
      installmentsEnabled ? installmentsCount : 1,
      installmentsEnabled ? interestFreeInstallments : 1,
      installmentsEnabled ? Math.round(installmentInterestRate * 100) / 100 : 0,
      JSON.stringify(upfrontPaymentTerms),
    ];

    const budgetResult = draftRequest || editing
      ? await db.query(
        `UPDATE budgets SET client_id = $2, status = 'pending', pricing_mode = $3, roll_area = $4,
           price_per_roll = $5, price_per_square_meter = $6, total_rolls = $7, total_area = $8,
           subtotal_rolls = $9, removal_cost = $10, removal_included = $11,
           removal_price_per_roll = $12, removal_rolls = $13, total_amount = $14,
           installment_enabled = $15, installments_count = $16, interest_free_installments = $17,
           installment_interest_rate = $18, payment_terms = $19,
           created_at = CASE WHEN status = 'draft' THEN NOW() ELSE created_at END, updated_at = NOW()
         WHERE user_id = $1 AND id = $20 AND status = ANY($21::text[])
         RETURNING *`,
        [...budgetValues, draftId ?? editId, editing ? ['pending', 'rejected'] : ['draft']]
      )
      : await db.query(`
        INSERT INTO budgets (
          user_id,
          client_id,
          status,
          pricing_mode,
          roll_area,
          price_per_roll,
          price_per_square_meter,
          total_rolls,
          total_area,
          subtotal_rolls,
          removal_cost,
          removal_included,
          removal_price_per_roll,
          removal_rolls,
          total_amount,
          installment_enabled,
          installments_count,
          interest_free_installments,
          installment_interest_rate,
          payment_terms
        )
        VALUES ($1, $2, 'pending', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
        RETURNING *
      `,
      budgetValues
    );

    let budget = budgetResult.rows[0];
    if (!budget) return res.status(409).json({ error: 'O orçamento mudou e não pode ser salvo agora.' });
    if (editing || productMode || manualMode) {
      const { rows } = await db.query(
        'UPDATE budgets SET product_items = $2::jsonb, manual_price = $3 WHERE id = $1 RETURNING *',
        [budget.id, productItems ? JSON.stringify(productItems) : null, manualPrice]
      );
      budget = rows[0];
    }
    if (editing) await db.query('DELETE FROM environments WHERE budget_id = $1', [budget.id]);

    for (const environment of computedEnvironments) {
      await db.query(
        `
          INSERT INTO environments (
            budget_id,
            name,
            height,
            width,
            area,
            rolls_auto,
            rolls_manual,
            price_per_square_meter,
            removal_included,
            removal_price,
            removal_total,
            price_per_roll,
            total
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
        `,
        [
          budget.id,
          environment.name,
          environment.height,
          environment.width,
          environment.area,
          environment.rollsAuto,
          environment.rollsManual,
          environment.pricePerSquareMeter,
          environment.removalIncluded,
          environment.removalPrice,
          environment.removalTotal,
          environment.pricePerRoll,
          environment.total,
        ]
      );
    }

    await db.query('COMMIT');
    transactionStarted = false;
    return res.status(draftRequest || editing ? 200 : 201).json(budget);
  } catch (error) {
    if (error?.message === 'VALIDATION_ENV_NAME') {
      return res.status(400).json({ error: 'Cada ambiente precisa ter um nome.' });
    }

    if (error?.message === 'VALIDATION_ENV_SIZE') {
      return res.status(400).json({ error: 'Altura e largura devem ser maiores que zero.' });
    }

    if (error?.message === 'VALIDATION_ENV_AREA') {
      return res.status(400).json({ error: 'Sem largura e altura, informe uma área em m² maior que zero, com até duas casas decimais e dentro do limite suportado.' });
    }

    if (error?.message === 'VALIDATION_ENV_ROLLS') {
      return res.status(400).json({ error: 'Rolos manuais devem ser um número inteiro positivo.' });
    }

    if (error?.message === 'VALIDATION_ENV_REMOVAL') {
      return res.status(400).json({ error: 'Remoção por ambiente precisa ser um valor válido e não negativo.' });
    }

    if (error?.message === 'VALIDATION_REMOVAL_PER_ROLL') {
      return res.status(400).json({ error: 'Remoção por rolo precisa ser um valor válido e não negativo.' });
    }

    if (error?.message === 'VALIDATION_UPFRONT_PAYMENT_TERMS') {
      return res.status(400).json({ error: 'Revise as formas de pagamento à vista e seus descontos.' });
    }

    return res.status(500).json({ error: 'Erro ao criar orçamento.' });
  } finally {
    if (transactionStarted) await db.query('ROLLBACK').catch(() => null);
    db?.release();
  }
}

exports.createBudget = (req, res) => writeBudget(req, res);
exports.saveOpportunityQuote = (req, res) => writeBudget(req, res, false, true);
exports.updateBudget = (req, res) => writeBudget(req, res, true);

exports.getBudgets = async (req, res) => {
  try {
    if (req.query.summary === 'true') {
      const { rows } = await pool.query(
        `
          SELECT
            COUNT(*) FILTER (WHERE status = 'approved')::int AS total_approved,
            COUNT(*) FILTER (WHERE status = 'pending')::int AS total_pending,
            COALESCE(SUM(CASE WHEN status = 'approved' THEN total_amount ELSE 0 END), 0) AS total_revenue
          FROM budgets
          WHERE user_id = $1
        `,
        [req.userId]
      );

      return res.json(rows[0]);
    }

    const { rows } = await pool.query(
      `
        SELECT b.*, COALESCE(c.name, sr.client_name) AS client_name, sr.status AS source_request_status,
          CASE WHEN c.id IS NULL THEN NULL ELSE (
            COALESCE(NULLIF(BTRIM(c.phone), ''), NULLIF(BTRIM(c.whatsapp), ''), NULLIF(BTRIM(c.email), '')) IS NOT NULL
            AND NULLIF(BTRIM(c.street), '') IS NOT NULL AND NULLIF(BTRIM(c.house_number), '') IS NOT NULL
            AND NULLIF(BTRIM(c.neighborhood), '') IS NOT NULL AND NULLIF(BTRIM(c.city), '') IS NOT NULL
            AND NULLIF(BTRIM(c.state), '') IS NOT NULL AND NULLIF(BTRIM(c.zip_code), '') IS NOT NULL
          ) END AS client_profile_complete
        FROM budgets b
        LEFT JOIN clients c ON c.id = b.client_id AND c.user_id = b.user_id
        LEFT JOIN service_requests sr ON sr.id = b.source_service_request_id
          AND sr.selected_installer_id = b.user_id
        WHERE b.user_id = $1
          AND (b.status IS DISTINCT FROM 'draft' OR ($2::boolean AND sr.id IS NOT NULL))
        ORDER BY b.created_at DESC
      `,
      [req.userId, req.query.include_drafts === 'true']
    );

    return res.json(rows);
  } catch (_error) {
    return res.status(500).json({ error: 'Erro ao listar orçamentos.' });
  }
};

exports.getBudget = async (req, res) => {
  try {
    const budgetResult = await pool.query(
      `
        SELECT b.*, c.name AS client_name, c.phone, c.email, c.address
        FROM budgets b
        JOIN clients c ON c.id = b.client_id
        WHERE b.id = $1 AND b.user_id = $2
      `,
      [req.params.id, req.userId]
    );

    const budget = budgetResult.rows[0];

    if (!budget) {
      return res.status(404).json({ error: 'Orçamento não encontrado.' });
    }

    const environmentsResult = await pool.query(
      `
        SELECT *
        FROM environments
        WHERE budget_id = $1
        ORDER BY id ASC
      `,
      [req.params.id]
    );

    return res.json({ ...budget, environments: environmentsResult.rows });
  } catch (_error) {
    return res.status(500).json({ error: 'Erro ao buscar orçamento.' });
  }
};

exports.approveBudget = async (req, res) => {
  let db;
  let transactionStarted = false;

  try {
    db = await pool.connect();
    const { schedule_date } = req.body;
    const parsedScheduleDate = schedule_date ? parseScheduleDateTime(schedule_date) : null;

    if (schedule_date && !parsedScheduleDate) {
      return res.status(400).json({ error: 'Data de agendamento inválida.' });
    }

    await db.query('BEGIN');
    transactionStarted = true;

    // Always acquire locks in this order, including repeated approval requests.
    await db.query('SELECT pg_advisory_xact_lock($1)', [req.userId]);
    const existingResult = await db.query('SELECT * FROM budgets WHERE id = $1 AND user_id = $2 FOR UPDATE', [req.params.id, req.userId]);
    const existing = existingResult.rows[0];
    if (!existing) {
      await db.query('ROLLBACK');
      transactionStarted = false;
      return res.status(404).json({ error: 'Orçamento não encontrado.' });
    }
    if (existing.status === 'approved') {
      const existingDate = existing.schedule_date instanceof Date
        ? existing.schedule_date
        : parseScheduleDateTime(existing.schedule_date)?.parsed;
      if (parsedScheduleDate && existingDate?.getTime() !== parsedScheduleDate.parsed.getTime()) {
        await db.query('ROLLBACK');
        transactionStarted = false;
        return res.status(409).json({ code: 'BUDGET_ALREADY_APPROVED', error: 'Esse orçamento já foi aprovado. Não é possível mudar o horário repetindo a aprovação.' });
      }
      const schedules = await db.query('SELECT * FROM schedules WHERE budget_id = $1 AND user_id = $2 LIMIT 1', [existing.id, req.userId]);
      await db.query('COMMIT');
      transactionStarted = false;
      return res.json({ budget: existing, schedule: schedules.rows[0] || null });
    }
    if (existing.status !== 'pending') {
      await db.query('ROLLBACK');
      transactionStarted = false;
      return res.status(409).json({ code: 'BUDGET_STATUS_CONFLICT', error: 'Somente orçamentos pendentes podem ser aprovados.' });
    }

    const budgetResult = await db.query(
      `
        UPDATE budgets
        SET status = 'approved', schedule_date = COALESCE($1, schedule_date), approved_date = NOW(), updated_at = NOW()
        WHERE id = $2 AND user_id = $3
        RETURNING *
      `,
      [parsedScheduleDate ? parsedScheduleDate.dbTimestamp : null, req.params.id, req.userId]
    );

    const budget = budgetResult.rows[0];

    if (!budget) {
      await db.query('ROLLBACK');
      transactionStarted = false;
      return res.status(404).json({ error: 'Orçamento não encontrado.' });
    }

    let schedule = null;

    if (parsedScheduleDate) {
      const clientResult = await db.query(
        `
          SELECT
            name,
            address,
            street,
            house_number,
            neighborhood,
            city,
            state,
            zip_code,
            address_reference
          FROM clients
          WHERE id = $1 AND user_id = $2
        `,
        [budget.client_id, req.userId]
      );
      const client = clientResult.rows[0];
      const location = buildServiceLocation(client);
      const existingScheduleResult = await db.query(
        `
          SELECT id
          FROM schedules
          WHERE budget_id = $1 AND user_id = $2
          LIMIT 1
        `,
        [budget.id, req.userId]
      );

      const existingScheduleId = existingScheduleResult.rows[0]?.id || null;
      const conflict = await db.query(
        `SELECT id
         FROM schedules
         WHERE user_id = $1
           AND status = 'scheduled'
           AND date = $2
           AND ($3::int IS NULL OR id <> $3)
         UNION ALL
         SELECT id
         FROM service_bookings
         WHERE installer_id = $1
           AND status IN ('scheduled', 'in_progress')
           AND scheduled_start <= $2
           AND scheduled_end > $2
         LIMIT 1`,
        [req.userId, parsedScheduleDate.dbTimestamp, existingScheduleId]
      );

      if (conflict.rowCount) {
        await db.query('ROLLBACK');
        transactionStarted = false;
        return res.status(409).json({
          error: 'Esse horário já está ocupado na agenda. Escolha outro horário para aprovar o orçamento.',
          code: 'SCHEDULE_TIME_CONFLICT',
        });
      }

      if (existingScheduleResult.rows[0]) {
        const scheduleResult = await db.query(
          `
            UPDATE schedules
            SET
              title = $1,
              description = $2,
              date = $3,
              status = 'scheduled',
              service_street = $4,
              service_number = $5,
              service_neighborhood = $6,
              service_city = $7,
              service_state = $8,
              service_zip_code = $9,
              service_reference = $10,
              service_full_address = $11,
              updated_at = NOW()
            WHERE id = $12
            RETURNING *
          `,
          [
              `Instalação - ${client ? client.name : 'Cliente'}`,
              `Orçamento #${budget.id} aprovado. Endereço: ${location.fullAddress}.`,
              parsedScheduleDate.dbTimestamp,
            location.street,
            location.number,
            location.neighborhood,
            location.city,
            location.state,
            location.zipCode,
            location.reference,
            location.fullAddress,
            existingScheduleResult.rows[0].id,
          ]
        );

        schedule = scheduleResult.rows[0];
      } else {
        const scheduleResult = await db.query(
          `
            INSERT INTO schedules (
              user_id,
              budget_id,
              client_id,
              title,
              description,
              date,
              status,
              service_street,
              service_number,
              service_neighborhood,
              service_city,
              service_state,
              service_zip_code,
              service_reference,
              service_full_address
            )
            VALUES ($1, $2, $3, $4, $5, $6, 'scheduled', $7, $8, $9, $10, $11, $12, $13, $14)
            RETURNING *
          `,
          [
            req.userId,
            budget.id,
            budget.client_id,
              `Instalação - ${client ? client.name : 'Cliente'}`,
              `Orçamento #${budget.id} aprovado. Endereço: ${location.fullAddress}.`,
              parsedScheduleDate.dbTimestamp,
            location.street,
            location.number,
            location.neighborhood,
            location.city,
            location.state,
            location.zipCode,
            location.reference,
            location.fullAddress,
          ]
        );

        schedule = scheduleResult.rows[0];
      }
    }

    await db.query(
      `
        INSERT INTO notifications (user_id, title, message, type, read)
        VALUES ($1, $2, $3, 'success', false)
      `,
      [req.userId, 'Orçamento aprovado', `O orçamento #${budget.id} foi aprovado.`]
    );

    await db.query('COMMIT');
    transactionStarted = false;
    return res.json({ budget, schedule });
  } catch (_error) {
    if (transactionStarted) {
      await db.query('ROLLBACK');
    }
    return res.status(500).json({ error: 'Erro ao aprovar orçamento.' });
  } finally {
    db?.release();
  }
};

exports.rejectBudget = async (req, res) => {
  let db;
  let transactionStarted = false;
  try {
    db = await pool.connect();
    await db.query('BEGIN');
    transactionStarted = true;
    await db.query('SELECT pg_advisory_xact_lock($1)', [req.userId]);
    const existingResult = await db.query('SELECT * FROM budgets WHERE id = $1 AND user_id = $2 FOR UPDATE', [req.params.id, req.userId]);
    const existing = existingResult.rows[0];
    if (!existing) {
      await db.query('ROLLBACK');
      transactionStarted = false;
      return res.status(404).json({ error: 'Orçamento não encontrado.' });
    }
    if (existing.status === 'rejected') {
      await db.query('COMMIT');
      transactionStarted = false;
      return res.json(existing);
    }
    if (existing.status !== 'pending') {
      await db.query('ROLLBACK');
      transactionStarted = false;
      return res.status(409).json({ code: 'BUDGET_STATUS_CONFLICT', error: 'Somente orçamentos pendentes podem ser rejeitados. Para cancelar uma instalação aprovada, use a agenda.' });
    }
    const { rows } = await db.query(
      `
        UPDATE budgets
        SET status = 'rejected', updated_at = NOW()
        WHERE id = $1 AND user_id = $2
        RETURNING *
      `,
      [req.params.id, req.userId]
    );

    if (!rows[0]) {
      await db.query('ROLLBACK');
      transactionStarted = false;
      return res.status(404).json({ error: 'Orçamento não encontrado.' });
    }

    await db.query('COMMIT');
    transactionStarted = false;
    return res.json(rows[0]);
  } catch (_error) {
    if (transactionStarted) await db.query('ROLLBACK');
    return res.status(500).json({ error: 'Erro ao rejeitar orçamento.' });
  } finally {
    db?.release();
  }
};

exports.generatePDF = async (req, res) => {
  try {
    const planAccess = req.planAccess || await getInstallerPlanAccess(req.userId);
    const budgetResult = await pool.query(`SELECT * FROM budgets WHERE id = $1 AND user_id = $2`, [req.params.id, req.userId]);
    const budget = budgetResult.rows[0];

    if (!budget) {
      return res.status(404).json({ error: 'Orçamento não encontrado.' });
    }

    if (budget.status === 'draft') {
      return res.status(409).json({ error: 'Complete o rascunho antes de baixar o PDF.' });
    }

    const clientResult = await pool.query(`SELECT * FROM clients WHERE id = $1 AND user_id = $2`, [budget.client_id, req.userId]);
    const userResult = await pool.query(
      `
        SELECT
          id,
          name,
          email,
          phone,
          logo,
          installer_photo,
          business_name,
          COALESCE(pdf_branding, '{}'::jsonb) AS pdf_branding
        FROM users
        WHERE id = $1
      `,
      [req.userId]
    );
    const environmentsResult = await pool.query(`SELECT * FROM environments WHERE budget_id = $1 ORDER BY id`, [budget.id]);

    const filePath = await generateBudgetPDF({
      budget,
      client: clientResult.rows[0] || {},
      environments: environmentsResult.rows,
      user: userResult.rows[0] || {},
      isPro: planAccess.is_pro,
      branding: planAccess.features.custom_pdf_branding ? userResult.rows[0]?.pdf_branding : null,
    });

    res.set('Cache-Control', 'private, no-store');
    return res.download(filePath, `orcamento-${budget.id}.pdf`, async error => {
      await fs.unlink(filePath).catch(() => null);
      if (error && !res.headersSent) res.status(500).json({ error: 'Não foi possível baixar o PDF.' });
    });
  } catch (error) {
    console.error('Falha ao gerar PDF do orçamento.', {
      budgetId: req.params.id,
      userId: req.userId,
      message: error?.message,
    });
    return res.status(500).json({ error: 'Erro ao gerar PDF.' });
  }
};

exports.sendWhatsApp = async (req, res) => {
  try {
    const budgetResult = await pool.query(
      `
        SELECT b.*, c.name AS client_name, c.phone, c.whatsapp,
               (SELECT json_agg(json_build_object('name', e.name, 'total', e.total, 'area', e.area,
                  'rolls_auto', e.rolls_auto, 'rolls_manual', e.rolls_manual) ORDER BY e.id)
                  FROM environments e WHERE e.budget_id = b.id) AS environments
        FROM budgets b
        LEFT JOIN clients c ON c.id = b.client_id AND c.user_id = b.user_id
        WHERE b.id = $1 AND b.user_id = $2
          AND (b.source_service_request_id IS NULL OR EXISTS (
            SELECT 1 FROM service_requests sr WHERE sr.id = b.source_service_request_id
              AND sr.selected_installer_id = b.user_id AND ${blockPairAllowedSql('sr.client_user_id', 'b.user_id')}
          ))
      `,
      [req.params.id, req.userId]
    );

    const budget = budgetResult.rows[0];

    if (!budget) {
      return res.status(404).json({ error: 'Orçamento não encontrado.' });
    }

    if (budget.status === 'draft') {
      return res.status(409).json({ error: 'Complete o rascunho antes de enviar pelo WhatsApp.' });
    }

    const contactPhone = normalizeBrazilianWhatsApp(budget.whatsapp) || normalizeBrazilianWhatsApp(budget.phone);
    if (!contactPhone) {
      return res.status(409).json({ error: 'Adicione um telefone válido com DDD na página Clientes para enviar este orçamento pelo WhatsApp.' });
    }

    const link = generateWhatsAppLink(
      contactPhone,
      `Olá, ${budget.client_name}! Segue seu orçamento.\n\n${await quoteMessage(budget)}`
    );

    return res.set('Cache-Control', 'private, no-store').json({ link });
  } catch (_error) {
    return res.status(500).json({ error: 'Erro ao gerar link do WhatsApp.' });
  }
};
