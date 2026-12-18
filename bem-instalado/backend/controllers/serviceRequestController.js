const crypto = require('crypto');
const pool = require('../config/database');
const { clearChoices, choiceMethod, confirmsAddress, readProof, rememberChoice } = require('../utils/guestChoice');
const generateWhatsAppLink = require('../utils/whatsapp');
const { getPublicAppUrl, interestedProfilePath, buildInterestWhatsAppLink } = require('../utils/interestContact');
const { sendServiceRequestInterestEmail } = require('../services/email');
const { processEmailDeliveries } = require('../services/outboundDelivery');
const { sendPushToUser } = require('../services/push');
const { publicAssetUrl, storeProfileAsset } = require('../services/objectStorage');
const { normalizeSearchText } = require('../utils/textSearch');
const forwardGeocode = require('../utils/forwardGeocode');
const { validateUploadFile } = require('../utils/uploadValidation');
const { clientFacingRequestStatus, expireOpenServiceRequests } = require('../utils/serviceRequestLifecycle');
const { getOpportunityListing, normalizeListingOptions, parseOpportunityId } = require('../services/opportunityListing');
const { getInstallerReadiness, normalizeBrazilianWhatsApp } = require('../utils/installerEligibility');
const { BRAZIL_STATES, normalizePostalCode } = require('../utils/postalAddress');
const quoteLimits = require('../../shared/directQuoteDetails.json');
const { blockPairAllowedSql, activeModerationProfileSql } = require('../services/moderationAccess');
const {
  getInstallerPlanAccess,
  isLimitReached,
  upgradeRequired,
} = require('../services/planAccess');

const { consentVersion: CURRENT_TERMS_VERSION } = require('../../shared/legalDocuments.json');

function normalizeText(value, maxLength = 160) {
  return String(value || '').trim().slice(0, maxLength);
}

function normalizeOptionalText(value, maxLength = 160) {
  const normalized = normalizeText(value, maxLength);
  return normalized || null;
}

function normalizeState(value) {
  return normalizeText(value, 2).toUpperCase();
}

function normalizeOptionalEmail(value) {
  const email = normalizeOptionalText(value, 150)?.toLowerCase() || null;
  if (!email) return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '';
}

function normalizeCoordinate(value, min, max) {
  if (value === null || value === undefined || value === '') return null;
  if (!['number', 'string'].includes(typeof value) || !String(value).trim()) return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= min && number <= max ? number : null;
}

function haversineDistanceKm(lat1, lon1, lat2, lon2) {
  const rawValues = [lat1, lon1, lat2, lon2];
  if (rawValues.some((value) => value === null || value === undefined || value === '')) return null;
  const values = rawValues.map(Number);
  if (!values.every(Number.isFinite)) return null;
  const toRadians = (value) => (value * Math.PI) / 180;
  const [firstLat, firstLon, secondLat, secondLon] = values.map(toRadians);
  const latitudeDelta = secondLat - firstLat;
  const longitudeDelta = secondLon - firstLon;
  const a =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(firstLat) * Math.cos(secondLat) * Math.sin(longitudeDelta / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function normalizePhone(value) {
  return String(value || '').replace(/[^\d+]/g, '').slice(0, 30);
}

function normalizeRooms(value) {
  if (Array.isArray(value)) {
    return value.map((item) => normalizeText(item, 80)).filter(Boolean).slice(0, 8);
  }

  return String(value || '')
    .split(',')
    .map((item) => normalizeText(item, 80))
    .filter(Boolean)
    .slice(0, 8);
}

function normalizePhotoNames(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.map((item) => normalizeText(item, 120)).filter(Boolean).slice(0, 4);
}

function maskPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');

  if (digits.length <= 4) {
    return digits ? `****${digits}` : '';
  }

  return `${digits.slice(0, 2)} *****-${digits.slice(-4)}`;
}

function createAccessToken() {
  return crypto.randomBytes(24).toString('hex');
}

function normalizePhotoUrls(value) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => String(item || '').trim())
    .filter((item) => /^https:\/\//i.test(item) || item.startsWith('/api/public/assets/'))
    .slice(0, 4);
}

function requestAccessHash(request) {
  return new URLSearchParams({
    pedido: String(request.id),
    acesso: String(request.client_access_token || ''),
  }).toString();
}

function buildTrackingUrl(req, request) {
  return `${getPublicAppUrl(req)}/cliente/pedido#${requestAccessHash(request)}`;
}

function clientAccountId(req) {
  return req.user?.account_type === 'client' ? req.userId : null;
}

function joinRegion(item) {
  return [item.neighborhood, item.city, item.state].filter(Boolean).join(' - ');
}

function buildInstallerMessage(installer, request) {
  const installerName = installer.business_name || installer.name || 'um instalador da InstalarPro';
  const service = request.service_label || 'instalação de papel de parede';
  const region = joinRegion(request);

  return [
    `Olá, ${request.client_name}. Sou ${installerName}.`,
    `Você me escolheu na InstalarPro para falar sobre ${service}${region ? ` em ${region}` : ''}.`,
    'Posso combinar os detalhes pelo WhatsApp?',
  ].join(' ');
}

function buildClientMessage(installer, request) {
  const installerName = installer.display_name || installer.business_name || installer.name || 'instalador';
  const service = request.service_label || 'instalação de papel de parede';

  return `Olá, ${installerName}. Escolhi você na InstalarPro para conversar sobre meu pedido de ${service}.`;
}

function serializeOpportunity(row) {
  const selectedByMe = row.selected_by_me !== undefined ? Boolean(row.selected_by_me) : row.my_interest_status === 'selected';
  const interestedByMe = Boolean(row.interested_by_me || row.my_interest_status);
  const openForInterest = row.status === 'open' && (!row.expires_at || new Date(row.expires_at) > new Date());
  const interactionBlocked = row.interaction_blocked === true;

  return {
    id: row.id,
    client_name: selectedByMe ? row.client_name : null,
    client_phone: selectedByMe && !interactionBlocked ? row.client_phone : null,
    client_phone_masked: selectedByMe && !interactionBlocked ? maskPhone(row.client_phone) : null,
    client_email: selectedByMe && !interactionBlocked ? row.client_email : null,
    interaction_blocked: interactionBlocked,
    can_block_author: Boolean(row.client_user_id),
    place_type: row.place_type,
    place_label: row.place_label,
    service: row.service,
    service_label: row.service_label,
    rooms: row.rooms || [],
    material_status: row.material_status,
    material_label: row.material_label,
    measurement_status: row.measurement_status,
    measurement_label: row.measurement_label,
    measurement_detail: row.measurement_detail,
    wall_size: row.wall_size,
    roll_count: row.roll_count,
    urgency: row.urgency,
    urgency_label: row.urgency_label,
    budget: row.budget,
    budget_label: row.budget_label,
    contact_preference: row.contact_preference,
    contact_preference_label: row.contact_preference_label,
    zip_code: selectedByMe ? row.zip_code : null,
    neighborhood: row.neighborhood,
    address_reference: selectedByMe ? row.address_reference : null,
    city: row.city,
    state: row.state,
    details: row.details || null,
    photo_count: Number(row.photo_count || 0),
    photo_names: row.photo_names || [],
    photo_urls: row.photo_urls || [],
    status: clientFacingRequestStatus(row),
    is_direct: Boolean(row.direct_installer_id),
    can_contact_on_interest: Boolean(!interactionBlocked && row.whatsapp_contact_consent_at && openForInterest
      && normalizeBrazilianWhatsApp(row.client_phone)),
    interest_whatsapp_url: !interactionBlocked && row.my_interest_status === 'interested' && !selectedByMe && openForInterest
      && row.whatsapp_contact_consent_at ? row.interest_whatsapp_url || null : null,
    interested_by_me: interestedByMe,
    my_quote_total: openForInterest && interestedByMe && !interactionBlocked && row.my_quote_total
      ? Number(row.my_quote_total) : null,
    selected_by_me: selectedByMe,
    linked_budget_id: selectedByMe ? row.linked_budget_id ?? null : null,
    linked_budget_status: selectedByMe ? row.linked_budget_status ?? null : null,
    proposal_status: selectedByMe ? row.proposal_status ?? null : null,
    not_selected: Boolean((row.status === 'selected' || row.selected_installer_id) && interestedByMe && !selectedByMe),
    my_interest_status: row.my_interest_status || null,
    my_interest_at: row.my_interest_at || null,
    selected_at: row.selected_at || null,
    match_score: Number(row.match_score || 0),
    distance_label: row.distance_label || 'Região a confirmar',
    distance_km:
      row.distance_km === null || row.distance_km === undefined || row.distance_km === ''
        ? null
        : Number.isFinite(Number(row.distance_km))
          ? Number(row.distance_km)
          : null,
    whatsapp_url: selectedByMe && !interactionBlocked ? row.whatsapp_url || null : null,
    created_at: row.created_at,
    updated_at: row.updated_at,
    expires_at: row.expires_at,
  };
}

function serializeClientRequest(row) {
  return {
    id: row.id,
    place_type: row.place_type,
    place_label: row.place_label,
    service: row.service,
    service_label: row.service_label,
    rooms: row.rooms || [],
    material_label: row.material_label,
    measurement_detail: row.measurement_detail,
    urgency_label: row.urgency_label,
    budget_label: row.budget_label,
    zip_code: row.zip_code,
    neighborhood: row.neighborhood,
    address_reference: row.address_reference,
    city: row.city,
    state: row.state,
    photo_urls: row.photo_urls || [],
    status: clientFacingRequestStatus(row),
    is_direct: Boolean(row.direct_installer_id),
    client_access_token: row.client_access_token || null,
    proposal_status: row.proposal_status,
    interests_count: Number(row.interests_count || 0),
    last_interest_at: row.last_interest_at || null,
    selected_installer_id: row.selected_installer_id || null,
    selected_at: row.selected_at || null,
    expires_at: row.expires_at || null,
    completed_at: row.completed_at || null,
    canceled_at: row.canceled_at || null,
    created_at: row.created_at,
  };
}

function serializeClientInterest(row, request) {
  const selected = row.status === 'selected';

  return {
    id: row.id,
    installer_id: row.installer_id,
    status: row.status,
    created_at: row.created_at,
    selected,
    interaction_blocked: row.interaction_blocked === true,
    display_name: row.display_name,
    city: row.city,
    state: row.state,
    logo: row.logo,
    installer_photo: row.installer_photo,
    average_rating: Number(row.average_rating || 0),
    review_count: Number(row.review_count || 0),
    featured_installer: Boolean(row.featured_installer),
    certification_verified: Boolean(row.certification_verified),
    whatsapp_url: selected && row.phone && row.interaction_blocked !== true
      ? generateWhatsAppLink(row.phone, buildClientMessage(row, request)) : null,
  };
}

exports.__test = {
  serializeOpportunity,
};

async function getInstaller(installerId) {
  const result = await pool.query(
    `
      SELECT
        id,
        name,
        business_name,
        email,
        email_verified_at,
        phone,
        city,
        state,
        service_region,
        latitude,
        longitude,
        service_radius_km,
        public_profile,
        certification_verified,
        is_admin
      FROM users
      WHERE id = $1 AND deleted_at IS NULL
        AND COALESCE(account_type, 'installer') = 'installer'
      LIMIT 1
    `,
    [installerId]
  );

  const installer = result.rows[0] || null;

  if (
    installer &&
    (installer.latitude === null || installer.longitude === null) &&
    installer.city &&
    installer.state
  ) {
    try {
      const locations = await forwardGeocode(`${installer.city}, ${installer.state}, Brasil`, 1);
      if (locations[0]) {
        installer.latitude = locations[0].latitude;
        installer.longitude = locations[0].longitude;
        await pool.query(
          'UPDATE users SET latitude = $1, longitude = $2, updated_at = NOW() WHERE id = $3',
          [installer.latitude, installer.longitude, installer.id]
        );
      }
    } catch (_error) {
      // A busca por cidade continua funcionando se o geocodificador estiver indisponivel.
    }
  }

  return installer;
}

async function getRequestForClient(requestId, token, accountId = null) {
  const result = await pool.query(
    `
      SELECT sr.*, sp.status AS proposal_status
      FROM service_requests sr
      LEFT JOIN service_proposals sp ON sp.service_request_id = sr.id AND sp.installer_id = sr.selected_installer_id
      WHERE sr.id = $1
        AND (sr.client_access_token = NULLIF($2, '') OR sr.client_user_id = $3)
      LIMIT 1
    `,
    [requestId, token, accountId]
  );

  return result.rows[0] || null;
}

exports.createPublicServiceRequest = async (req, res) => {
  try {
    const clientName = normalizeText(req.body.client_name, 120);
    const clientPhone = normalizePhone(req.body.client_phone);
    const clientEmail = normalizeOptionalEmail(req.body.client_email);
    const placeType = normalizeOptionalText(req.body.place_type, 60);
    const placeLabel = normalizeOptionalText(req.body.place_label, 120);
    const service = normalizeText(req.body.service, 60);
    const serviceLabel = normalizeOptionalText(req.body.service_label, 120);
    const city = normalizeOptionalText(req.body.city, 120);
    const state = normalizeText(req.body.state, 120).toUpperCase();
    const latitude = normalizeCoordinate(req.body.latitude, -90, 90);
    const longitude = normalizeCoordinate(req.body.longitude, -180, 180);
    const rooms = normalizeRooms(req.body.rooms || req.body.room);
    let measured;
    if (req.body.wall_measurements !== undefined) {
      if (req.body.measurement_status !== 'known') {
        return res.status(400).json({ error: 'Selecione “Tenho as medidas” para informar as paredes.' });
      }
      const { prepareWalls } = await import('../../shared/requestWalls.mjs');
      measured = prepareWalls(req.body.wall_measurements, rooms, quoteLimits);
      if (measured.error) return res.status(400).json({ error: measured.error });
    }
    const photoNames = normalizePhotoNames(req.body.photo_names);
    const photoUrls = normalizePhotoUrls(req.body.photo_urls);
    const accessToken = createAccessToken();
    const privacyConsent = req.body.privacy_consent === true;
    const whatsappConsent = req.body.whatsapp_contact_consent === true;
    const clientUserId = req.user?.account_type === 'client' ? req.user.id : null;

    if (!clientName || clientName.length < 2) {
      return res.status(400).json({ error: 'Informe seu nome para publicar a solicitação.' });
    }

    if (clientPhone.replace(/\D/g, '').length < 10) {
      return res.status(400).json({ error: 'Informe um WhatsApp válido para o instalador escolhido chamar você.' });
    }

    if (whatsappConsent && !normalizeBrazilianWhatsApp(clientPhone)) {
      return res.status(400).json({ error: 'Informe um número brasileiro de WhatsApp com DDD para autorizar contato.' });
    }

    if (req.body.client_email && !clientEmail) {
      return res.status(400).json({ error: 'Informe um e-mail válido ou deixe o campo vazio.' });
    }

    if (!service) {
      return res.status(400).json({ error: 'Escolha o tipo de serviço antes de publicar.' });
    }

    if (!city || city.length < 2 || !BRAZIL_STATES.has(state)) {
      return res.status(400).json({ error: 'Informe a cidade e selecione um estado válido para direcionar o pedido.', code: 'INVALID_REQUEST_REGION' });
    }
    const textField = (field) => typeof req.body[field] === 'string' ? req.body[field].trim() : '';
    const street = textField('street');
    const houseNumber = textField('house_number');
    const complement = textField('complement');
    const neighborhood = textField('neighborhood');
    const postalCode = normalizePostalCode(textField('zip_code'));
    if (street.length < 3 || street.length > 160 || !houseNumber || houseNumber.length > 20 ||
        !neighborhood || neighborhood.length > 120 || !postalCode || postalCode === '00000000' ||
        complement.length > 100 || typeof req.body.city !== 'string') {
      return res.status(400).json({ error: 'Confira o CEP, a rua, o número e o bairro da instalação.', code: 'INVALID_REQUEST_ADDRESS' });
    }
    const hasCoordinate = (value) => value !== null && value !== undefined && value !== '';
    if ((hasCoordinate(req.body.latitude) || hasCoordinate(req.body.longitude)) && (latitude === null || longitude === null)) {
      return res.status(400).json({ error: 'Não foi possível confirmar o ponto no mapa. Selecione o endereço novamente ou informe-o manualmente.', code: 'INVALID_REQUEST_COORDINATES' });
    }

    if (!privacyConsent) {
      return res.status(400).json({
        error: 'Confirme os Termos de Uso e a Política de Privacidade para publicar o pedido.',
        code: 'PRIVACY_CONSENT_REQUIRED',
      });
    }

    // Manual/CEP addresses remain publishable without a map. Do not substitute
    // a city centre for the installation point or wait for another map lookup.

    const result = await pool.query(
      `
        INSERT INTO service_requests (
          client_name,
          client_phone,
          client_email,
          place_type,
          place_label,
          service,
          service_label,
          rooms,
          material_status,
          material_label,
          measurement_status,
          measurement_label,
          measurement_detail,
          wall_size,
          roll_count,
          urgency,
          urgency_label,
          budget,
          budget_label,
          contact_preference,
          contact_preference_label,
          zip_code,
          neighborhood,
          address_reference,
          city,
          state,
          details,
          photo_count,
          photo_names,
          photo_urls,
          client_access_token,
          client_user_id,
          privacy_consent_at,
          terms_version,
          latitude,
          longitude,
          whatsapp_contact_consent_at,
          direct_quote_details
        )
        VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8::TEXT[], $9, $10, $11, $12, $13, $14, $15,
          $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29::JSONB, $30::JSONB,
          $31, $32, $33, $34, $35, $36, $37, $38::jsonb
        )
        RETURNING
          id,
          client_name,
          place_type,
          place_label,
          service,
          service_label,
          rooms,
          zip_code,
          neighborhood,
          address_reference,
          city,
          state,
          urgency_label,
          budget_label,
          measurement_detail,
          status,
          client_access_token,
          privacy_consent_at,
          terms_version,
          latitude,
          longitude,
          expires_at,
          photo_urls,
          created_at
      `,
      [
        clientName,
        clientPhone,
        clientEmail,
        placeType,
        placeLabel,
        service,
        serviceLabel,
        rooms,
        normalizeOptionalText(req.body.material_status, 40),
        normalizeOptionalText(req.body.material_label, 90),
        normalizeOptionalText(req.body.measurement_status, 40),
        normalizeOptionalText(req.body.measurement_label, 90),
        measured ? measured.lines.join(' / ') : normalizeOptionalText(req.body.measurement_detail, 240),
        measured ? null : normalizeOptionalText(req.body.wall_size, 60),
        measured ? null : normalizeOptionalText(req.body.roll_count, 40),
        normalizeOptionalText(req.body.urgency, 40),
        normalizeOptionalText(req.body.urgency_label, 80),
        normalizeOptionalText(req.body.budget, 40),
        normalizeOptionalText(req.body.budget_label, 90),
        normalizeOptionalText(req.body.contact_preference, 40),
        normalizeOptionalText(req.body.contact_preference_label, 80),
        postalCode,
        neighborhood,
        [street, houseNumber, complement].filter(Boolean).join(', '),
        city,
        state || null,
        normalizeOptionalText(req.body.details, 800),
        Math.max(0, Math.min(4, Number(req.body.photo_count || photoNames.length || 0))),
        JSON.stringify(photoNames),
        JSON.stringify(photoUrls),
        accessToken,
        clientUserId,
        new Date(),
        CURRENT_TERMS_VERSION,
        latitude,
        longitude,
        whatsappConsent ? new Date() : null,
        JSON.stringify({ street, house_number: houseNumber, complement, environments: measured?.environments }),
      ]
    );

    rememberChoice(req, res, result.rows[0]);
    return res.status(201).json({ service_request: result.rows[0] });
  } catch (error) {
    console.error('Failed to create public service request:', error);
    return res.status(500).json({ error: 'Não foi possível publicar a solicitação agora.' });
  }
};

exports.getMyServiceRequests = async (req, res) => {
  try {
    if (req.user?.account_type !== 'client') {
      return res.status(403).json({ error: 'Acompanhamento disponível para contas de cliente.' });
    }

    await expireOpenServiceRequests();
    const limit = Math.min(Math.max(Number(req.query.limit || 20), 1), 50);
    const result = await pool.query(
      `
        SELECT
          sr.*,
          sp.status AS proposal_status,
          COALESCE(interests.interests_count, 0)::int AS interests_count
        FROM service_requests sr
        LEFT JOIN service_proposals sp ON sp.service_request_id = sr.id AND sp.installer_id = sr.selected_installer_id
        LEFT JOIN LATERAL (
          SELECT COUNT(*) AS interests_count
          FROM service_request_interests sri
          WHERE sri.request_id = sr.id
            AND sri.status IN ('interested', 'selected')
            AND (sri.installer_id = sr.selected_installer_id OR (
              sr.moderation_hidden_at IS NULL AND ${activeModerationProfileSql('sri.installer_id')}
              AND ${blockPairAllowedSql('sri.installer_id', '$1')}
            ))
        ) interests ON TRUE
        WHERE sr.client_user_id = $1
        ORDER BY sr.created_at DESC
        LIMIT $2
      `,
      [req.userId, limit]
    );

    return res.json({
      requests: result.rows.map((request) => ({
        ...serializeClientRequest(request),
        tracking_url: buildTrackingUrl(req, request),
      })),
    });
  } catch (_error) {
    return res.status(500).json({ error: 'Não foi possível carregar seus pedidos.' });
  }
};

exports.claimServiceRequest = async (req, res) => {
  try {
    if (req.user?.account_type !== 'client') {
      return res.status(403).json({ error: 'Vinculação disponível somente para contas de cliente.' });
    }

    const requestId = Number(req.params.id);
    const token = normalizeText(req.body?.token || req.headers['x-client-request-token'], 80);

    if (!Number.isInteger(requestId) || requestId <= 0 || token.length < 32) {
      return res.status(400).json({ error: 'Código do pedido ou acesso inválido.' });
    }

    const result = await pool.query(
      `
        UPDATE service_requests
        SET client_user_id = $1, updated_at = NOW()
        WHERE id = $2
          AND client_access_token = $3
          AND (client_user_id IS NULL OR client_user_id = $1)
        RETURNING *
      `,
      [req.userId, requestId, token]
    );
    const request = result.rows[0];

    if (!request) {
      return res.status(404).json({ error: 'Pedido não encontrado ou já vinculado a outra conta.' });
    }

    const interestResult = await pool.query(
      `
        SELECT COUNT(*)::int AS total
        FROM service_request_interests
        WHERE request_id = $1 AND status IN ('interested', 'selected')
          AND (installer_id = $2::integer OR (
            $3::boolean AND ${activeModerationProfileSql('installer_id')}
            AND ${blockPairAllowedSql('installer_id', '$4')}
          ))
      `,
      [requestId, request.selected_installer_id, !request.moderation_hidden_at, req.userId]
    );
    const interestsCount = Number(interestResult.rows[0]?.total || 0);

    if (interestsCount > 0) {
      const interestLabel = interestsCount === 1 ? 'interessado' : 'interessados';
      await pool.query(
        `
          INSERT INTO notifications (user_id, title, message, type, read)
          SELECT $1, 'Pedido vinculado', $2, 'info', FALSE
          WHERE NOT EXISTS (
            SELECT 1 FROM notifications
            WHERE user_id = $1 AND title = 'Pedido vinculado' AND message = $2
          )
        `,
        [req.userId, `Seu pedido #${requestId} tem ${interestsCount} ${interestLabel}.`]
      );
    }

    return res.json({
      service_request: {
        ...serializeClientRequest({ ...request, interests_count: interestsCount }),
        tracking_url: buildTrackingUrl(req, request),
      },
    });
  } catch (_error) {
    return res.status(500).json({ error: 'Não foi possível vincular o pedido à sua conta.' });
  }
};

exports.uploadPublicRequestPhoto = async (req, res) => {
  try {
    if (!req.file || !String(req.file.mimetype || '').startsWith('image/')) {
      return res.status(400).json({ error: 'Selecione uma imagem PNG, JPG ou WEBP.' });
    }

    const validation = validateUploadFile(req.file, { allowPdf: false });

    if (!validation.valid) {
      return res.status(400).json({ error: validation.error, code: validation.code });
    }

    req.file.mimetype = validation.mimeType;

    const ipHash = crypto
      .createHash('sha256')
      .update(String(req.ip || 'anonymous'))
      .digest('hex')
      .slice(0, 20);
    const stored = await storeProfileAsset({
      userId: `client-${ipHash}`,
      kind: 'request-photo',
      file: req.file,
    });
    return res.status(201).json({ ...stored, url: publicAssetUrl(stored.pathname) });
  } catch (error) {
    if (error.code === 'OBJECT_STORAGE_NOT_CONFIGURED') {
      return res.status(503).json({ error: error.message, code: error.code });
    }
    return res.status(500).json({ error: 'Não foi possível armazenar a foto do pedido.' });
  }
};

exports.getOpportunities = async (req, res) => {
  try {
    const linkedId = parseOpportunityId(req.query?.request_id);
    if (req.query?.request_id !== undefined && !linkedId) return res.status(400).json({ error: 'Número de pedido inválido.' });
    await expireOpenServiceRequests();
    const installer = await getInstaller(req.userId);

    if (!installer) {
      return res.status(403).json({ error: 'Acesso restrito a instaladores.' });
    }

    const planAccess = req.planAccess || await getInstallerPlanAccess(req.userId);

    const tab = normalizeListingOptions(req.query).status;
    if (!linkedId && !req.user?.is_admin && (!installer.city || !installer.state) && !['interested', 'selected'].includes(tab)) {
      return res.status(403).json({
        error: 'Informe cidade e estado no perfil para ver pedidos da sua região.',
        code: 'PROFILE_LOCATION_REQUIRED',
      });
    }

    const listing = await getOpportunityListing(pool, installer, req.userId, req.query);
    const opportunities = listing.opportunities.map((row) => serializeOpportunity({
      ...row,
      distance_label: row.distance_km === null
        ? row.same_city ? 'Mesma cidade' : row.same_state ? 'Mesmo estado' : 'Outra região'
        : Number(row.distance_km) < 1 ? 'A menos de 1 km' : `${Math.round(Number(row.distance_km))} km de distância`,
      interest_whatsapp_url: row.my_interest_status === 'interested' ? buildInterestWhatsAppLink(req, installer, row) : null,
      whatsapp_url: row.selected_by_me
        ? generateWhatsAppLink(normalizeBrazilianWhatsApp(row.client_phone) || row.client_phone, buildInstallerMessage(installer, row))
        : null,
    }));

    const readiness = getInstallerReadiness(installer);
    return res.json({
      opportunities,
      eligibility: {
        can_express_interest: readiness.ready && !isLimitReached(planAccess, 'monthly_interests'),
        missing_fields: readiness.missing_fields,
        requirements: readiness.requirements,
        certification_verified: Boolean(installer.certification_verified),
        public_profile: Boolean(installer.public_profile),
        requirement_code: isLimitReached(planAccess, 'monthly_interests')
          ? 'FREE_INTEREST_LIMIT'
          : readiness.ready ? null : 'PROFILE_ESSENTIALS_REQUIRED',
        message: isLimitReached(planAccess, 'monthly_interests')
          ? `Você usou os ${planAccess.limits.monthly_interests} interesses deste mês. No Pro, os interesses são ilimitados.`
          : readiness.message,
      },
      plan_access: planAccess,
      stats: listing.stats,
      regions: listing.regions,
      pagination: { total: listing.total, limit: listing.limit, offset: listing.offset, has_more: listing.has_more },
    });
  } catch (error) {
    console.error('Falha ao carregar oportunidades:', error);
    return res.status(500).json({ error: 'Não foi possível carregar oportunidades.' });
  }
};

exports.expressInterest = async (req, res) => {
  let transaction;
  try {
    const requestId = Number(req.params.id);
    const installer = await getInstaller(req.userId);

    if (!installer) {
      return res.status(403).json({ error: 'Acesso restrito a instaladores.' });
    }

    const readiness = getInstallerReadiness(installer);
    if (!readiness.ready) {
      return res.status(403).json({
        error: readiness.message,
        code: 'PROFILE_ESSENTIALS_REQUIRED',
        missing_fields: readiness.missing_fields,
      });
    }

    if (!Number.isInteger(requestId) || requestId <= 0) {
      return res.status(400).json({ error: 'Oportunidade inválida.' });
    }

    const planAccess = req.planAccess || await getInstallerPlanAccess(req.userId);
    transaction = await pool.connect();
    await transaction.query('BEGIN');
    const requestResult = await transaction.query(
      `
        SELECT *
        FROM service_requests sr
        WHERE id = $1
          AND direct_installer_id IS NULL
          AND status = 'open'
          AND sr.moderation_hidden_at IS NULL
          AND ${activeModerationProfileSql('$2::integer')}
          AND ${activeModerationProfileSql('sr.client_user_id')}
          AND ${blockPairAllowedSql('sr.client_user_id', '$2')}
          AND (expires_at IS NULL OR expires_at > NOW())
        LIMIT 1
        FOR UPDATE
      `,
      [requestId, req.userId]
    );
    const request = requestResult.rows[0];

    if (!request) {
      return res.status(404).json({ error: 'Oportunidade não encontrada ou já encerrada.' });
    }

    const existingInterest = await transaction.query(
      `
        SELECT id
        FROM service_request_interests
        WHERE request_id = $1 AND installer_id = $2
        LIMIT 1
      `,
      [requestId, req.userId]
    );

    if (!existingInterest.rowCount && isLimitReached(planAccess, 'monthly_interests')) {
      return upgradeRequired(res, {
        code: 'FREE_INTEREST_LIMIT',
        error: `O plano Grátis permite ${planAccess.limits.monthly_interests} novos interesses por mês. Os contatos já conquistados continuam liberados.`,
        planAccess,
        feature: 'unlimited_interests',
      });
    }

    if (!req.user?.is_admin) {
      const sameState = !installer.state || normalizeSearchText(installer.state) === normalizeSearchText(request.state);
      const sameCity = !installer.city || normalizeSearchText(installer.city) === normalizeSearchText(request.city);
      const distanceKm = haversineDistanceKm(
        installer.latitude,
        installer.longitude,
        request.latitude,
        request.longitude
      );
      const serviceRadiusKm = Math.min(Math.max(Number(installer.service_radius_km) || 80, 10), 250);
      const withinServiceRadius = distanceKm !== null && distanceKm <= serviceRadiusKm;

      if (!withinServiceRadius && (!sameState || !sameCity)) {
        return res.status(403).json({
          error: 'Este pedido não pertence à região informada no seu perfil.',
          code: 'REGION_MISMATCH',
        });
      }
    }

    const interestInsert = await transaction.query(
      `
        INSERT INTO service_request_interests (request_id, installer_id, status)
        VALUES ($1, $2, 'interested')
        ON CONFLICT (request_id, installer_id)
        DO NOTHING
        RETURNING id
      `,
      [requestId, req.userId]
    );

    const isNewInterest = interestInsert.rowCount > 0;

    let deliveryId;
    if (isNewInterest) {
      await transaction.query('UPDATE service_requests SET last_interest_at = NOW(), updated_at = NOW() WHERE id = $1', [requestId]);
      const installerName = installer.business_name || installer.name || 'Um instalador';
      const installerRegion = [installer.city, installer.state].filter(Boolean).join(' - ') || installer.service_region;
      const profilePath = interestedProfilePath(requestId, installer.id);

      if (request.client_user_id) {
        await transaction.query(
          `
            INSERT INTO notifications (user_id, title, message, type, read, action_path)
            VALUES ($1, $2, $3, 'info', FALSE, $4)
          `,
          [
            request.client_user_id,
            'Novo instalador interessado',
            `${installerName}${installerRegion ? ` (${installerRegion})` : ''} demonstrou interesse no pedido #${requestId}. Abra o perfil para conhecer e escolher o profissional.`,
            profilePath,
          ]
        );
      }

      if (request.client_email && getPublicAppUrl(req)) {
        const delivery = await sendServiceRequestInterestEmail({
          to: request.client_email,
          clientName: request.client_name,
          installerName,
          installerRegion,
          serviceLabel: request.service_label,
          trackingUrl: buildTrackingUrl(req, request),
          profileUrl: `${getPublicAppUrl(req)}${profilePath}#${requestAccessHash(request)}`,
          transaction,
        });
        deliveryId = delivery.deliveryId;
      }
    }
    await transaction.query('COMMIT');
    transaction.release();
    transaction = null;

    if (deliveryId) {
      // O aviso já está gravado. Se o SMTP falhar, a rotina operacional tenta novamente.
      try {
        const delivery = await processEmailDeliveries({ limit: 1, onlyDeliveryId: deliveryId });
        if (delivery.sent) {
          await pool.query(
            `
              UPDATE service_request_interests
              SET client_notified_at = NOW(), updated_at = NOW()
              WHERE request_id = $1 AND installer_id = $2
            `,
            [requestId, req.userId]
          );
        }
      } catch (error) {
        console.error('Falha no processamento do aviso de novo interesse:', error.message);
      }
    }

    return res.json({
      opportunity: serializeOpportunity({
        ...request,
        interest_whatsapp_url: buildInterestWhatsAppLink(req, installer, {
          ...request, interest_id: interestInsert.rows[0]?.id ?? existingInterest.rows[0]?.id,
        }),
        interested_by_me: true,
        my_interest_status: 'interested',
        my_interest_at: new Date().toISOString(),
        match_score: 100,
        distance_label: 'Interesse enviado',
      }),
    });
  } catch (_error) {
    return res.status(500).json({ error: 'Não foi possível enviar interesse.' });
  } finally {
    if (transaction) {
      await transaction.query('ROLLBACK').catch(() => null);
      transaction.release();
    }
  }
};

exports.forgetGuestChoice = (req, res) => {
  if (req.headers['x-guest-choice'] !== 'forget' || req.headers['sec-fetch-site'] === 'cross-site') {
    return res.sendStatus(403);
  }
  clearChoices(res);
  return res.sendStatus(204);
};

exports.getPublicServiceRequestInterests = async (req, res) => {
  try {
    const requestId = Number(req.params.id);
    const token = normalizeText(req.headers['x-client-request-token'], 80);
    const accountId = clientAccountId(req);

    if (!Number.isInteger(requestId) || requestId <= 0 || (!token && !accountId)) {
      return res.status(400).json({ error: 'Solicitação inválida.' });
    }

    const request = await getRequestForClient(requestId, token, accountId);

    if (!request) {
      return res.status(404).json({ error: 'Solicitação não encontrada.' });
    }

    const result = await pool.query(
      `
        SELECT
          sri.id,
          sri.status,
          sri.created_at,
          u.id AS installer_id,
          NOT (${blockPairAllowedSql('u.id', '$2')} AND ${blockPairAllowedSql('u.id', '$5')}) AS interaction_blocked,
          COALESCE(NULLIF(u.business_name, ''), u.name) AS display_name,
          u.logo,
          u.installer_photo,
          u.city,
          u.state,
          u.phone,
          u.featured_installer,
          u.certification_verified,
          COALESCE(reviews.average_rating, 0) AS average_rating,
          COALESCE(reviews.review_count, 0)::int AS review_count
        FROM service_request_interests sri
        JOIN users u ON u.id = sri.installer_id
        LEFT JOIN (
          SELECT installer_id, AVG(rating) AS average_rating, COUNT(*) AS review_count
          FROM installer_reviews
          WHERE moderation_hidden_at IS NULL AND ${blockPairAllowedSql('reviewer_user_id', '$2')}
            AND ${blockPairAllowedSql('reviewer_user_id', '$5')}
          GROUP BY installer_id
        ) reviews ON reviews.installer_id = u.id
        WHERE sri.request_id = $1
          AND sri.status IN ('interested', 'selected')
          AND u.deleted_at IS NULL
          AND COALESCE(u.account_type, 'installer') = 'installer'
          AND (u.id = $3::integer OR (
            $4::boolean AND u.moderation_hidden_at IS NULL
            AND ${activeModerationProfileSql('$2::integer')}
          ))
        ORDER BY
          (sri.status = 'selected') DESC,
          COALESCE(reviews.average_rating, 0) DESC,
          sri.created_at ASC
      `,
      [requestId, request.client_user_id, request.selected_installer_id, !request.moderation_hidden_at, req.userId ?? null]
    );

    if (token && req.headers['x-guest-choice'] === 'remember') rememberChoice(req, res, request);
    res.set('Cache-Control', 'private, no-store');
    return res.json({
      request: serializeClientRequest({ ...request, interests_count: result.rows.length }),
      interests: result.rows.map((row) => serializeClientInterest(row, request)),
    });
  } catch (_error) {
    return res.status(500).json({ error: 'Não foi possível carregar interessados.' });
  }
};

function selectionResponse(request, interest, proof) {
  if (proof) {
    return {
      request: { id: request.id, status: request.status, selected_installer_id: request.selected_installer_id },
      selected_interest: { id: interest.id, installer_id: interest.installer_id, selected: true },
    };
  }
  return { request: serializeClientRequest(request), selected_interest: serializeClientInterest(interest, request) };
}

exports.selectServiceRequestInterest = async (req, res) => {
  let client;

  try {
    client = await pool.connect();
    const requestId = Number(req.params.id);
    const interestId = Number(req.params.interestId);
    const token = normalizeText(req.headers['x-client-request-token'], 80);
    const accountId = clientAccountId(req);
    const proof = !token && !accountId ? readProof(req, requestId) : null;

    if (!Number.isInteger(requestId) || requestId <= 0 || !Number.isInteger(interestId) || interestId <= 0 || (!token && !accountId && !proof)) {
      return res.status(400).json({ error: 'Escolha inválida.' });
    }

    await client.query('BEGIN');

    const requestResult = await client.query(
      `
        SELECT *
        FROM service_requests
        WHERE id = $1
          AND (client_access_token = NULLIF($2, '') OR client_user_id = $3
               OR ($4::boolean AND (client_user_id IS NULL OR $5::boolean)))
        FOR UPDATE
      `,
      [requestId, token, accountId, Boolean(proof), Boolean(proof?.whatsapp)]
    );
    const request = requestResult.rows[0];

    const method = proof && choiceMethod(proof, request, interestId);
    if (!request || (proof && !method)) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Solicitação não encontrada.' });
    }

    if (!['open', 'selected'].includes(request.status) || (request.status === 'open' && request.expires_at && new Date(request.expires_at) <= new Date())) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Este pedido já foi encerrado e não aceita seleção.' });
    }

    const interestResult = await client.query(
      `
        SELECT sri.*, u.phone, u.name, u.business_name,
          NOT (${blockPairAllowedSql('u.id', '$3')} AND ${blockPairAllowedSql('u.id', '$6')}) AS interaction_blocked,
          COALESCE(NULLIF(u.business_name, ''), u.name) AS display_name
        FROM service_request_interests sri
        JOIN users u ON u.id = sri.installer_id
        WHERE sri.id = $1
          AND sri.request_id = $2
          AND sri.status IN ('interested', 'selected')
          AND u.deleted_at IS NULL
          AND COALESCE(u.account_type, 'installer') = 'installer'
          AND (u.id = $4::integer OR (
            $5::boolean AND u.moderation_hidden_at IS NULL
            AND ${activeModerationProfileSql('$3::integer')}
            AND ${blockPairAllowedSql('u.id', '$3')}
            AND ${blockPairAllowedSql('u.id', '$6')}
          ))
        LIMIT 1
      `,
      [interestId, requestId, request.client_user_id, request.selected_installer_id, !request.moderation_hidden_at, req.userId ?? null]
    );
    const interest = interestResult.rows[0];

    if (!interest || (proof && proof.installerId !== Number(interest.installer_id))) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Instalador interessado não encontrado.' });
    }

    if (
      request.status === 'selected'
      && Number(request.selected_installer_id) !== Number(interest.installer_id)
    ) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        error: 'Este pedido já tem um instalador escolhido. A escolha final não pode ser alterada.',
        code: 'INSTALLER_ALREADY_SELECTED',
      });
    }

    if (method === 'whatsapp' && !confirmsAddress(request, req.body)) {
      await client.query('ROLLBACK');
      return res.status(422).json({
        code: 'CHOICE_ADDRESS_MISMATCH',
        error: 'O CEP e o número da casa não conferem com o pedido. Confira os dois dados e tente novamente.',
      });
    }

    if (request.status === 'selected') {
      await client.query('COMMIT');
      return res.json(selectionResponse(request, interest, proof));
    }

    await client.query(
      `
        UPDATE service_request_interests
        SET status = CASE WHEN id = $1 THEN 'selected' ELSE 'interested' END,
            updated_at = NOW()
        WHERE request_id = $2
      `,
      [interestId, requestId]
    );

    const updatedRequestResult = await client.query(
      `
        UPDATE service_requests
        SET selected_installer_id = $1,
            selected_at = NOW(),
            status = 'selected',
            updated_at = NOW()
        WHERE id = $2
        RETURNING *
      `,
      [interest.installer_id, requestId]
    );

    await client.query(
      `INSERT INTO budgets (user_id, source_service_request_id, status)
       VALUES ($1, $2, 'draft')`,
      [interest.installer_id, requestId]
    );
    const orderPath = `/opportunities?pedido=${requestId}`;

    await client.query(
      `INSERT INTO notifications (user_id, title, message, type, read, action_path)
       VALUES ($1, 'Você foi escolhido', $2, 'success', FALSE, $3)`,
      [
        interest.installer_id,
        `O cliente escolheu você no pedido #${requestId}. Abra o pedido para ver o contato e combinar os detalhes da instalação.`,
        orderPath,
      ]
    );

    await client.query(
      `INSERT INTO notifications (user_id, title, message, type, read)
       SELECT installer_id, 'Pedido finalizado', $2, 'info', FALSE
       FROM service_request_interests
       WHERE request_id = $1 AND installer_id <> $3 AND status = 'interested'
         AND ${activeModerationProfileSql('installer_id')}
         AND ${blockPairAllowedSql('installer_id', '$4')}
         AND ${blockPairAllowedSql('installer_id', '$5')}`,
      [
        requestId,
        `O cliente escolheu outro profissional no pedido #${requestId}. Continue acompanhando as novas oportunidades da sua região.`,
        interest.installer_id,
        request.client_user_id,
        req.userId ?? null,
      ]
    );

    await client.query('COMMIT');
    client.release();
    client = null;

    const updatedRequest = updatedRequestResult.rows[0];

    await sendPushToUser({
      userId: interest.installer_id,
      title: 'Você foi escolhido',
      body: 'Abra o pedido para combinar os detalhes com o cliente.',
      data: { route: orderPath, url: orderPath },
    }).catch(() => null);

    return res.json(selectionResponse(updatedRequest, { ...interest, status: 'selected' }, proof));
  } catch (_error) {
    await client?.query('ROLLBACK').catch(() => null);
    return res.status(500).json({ error: 'Não foi possível escolher o instalador.' });
  } finally {
    client?.release();
  }
};

exports.updateClientServiceRequestStatus = async (req, res) => {
  try {
    const requestId = Number(req.params.id);
    const nextStatus = normalizeText(req.body?.status, 20).toLowerCase();
    const token = normalizeText(req.headers['x-client-request-token'], 80);
    const clientUserId = req.user?.account_type === 'client' ? Number(req.userId) : null;

    if (!Number.isInteger(requestId) || requestId <= 0 || !['canceled', 'closed'].includes(nextStatus)) {
      return res.status(400).json({ error: 'Pedido ou status inválido.' });
    }

    if (!clientUserId && token.length < 32) {
      return res.status(401).json({ error: 'Entre na conta ou informe o código de acesso do pedido.' });
    }

    const currentResult = await pool.query(
      `
        SELECT *
        FROM service_requests
        WHERE id = $1
          AND (
            ($2::int IS NOT NULL AND client_user_id = $2)
            OR ($3 <> '' AND client_access_token = $3)
          )
        LIMIT 1
      `,
      [requestId, clientUserId, token]
    );
    const current = currentResult.rows[0];

    if (!current) {
      return res.status(404).json({ error: 'Pedido não encontrado ou acesso inválido.' });
    }

    if (nextStatus === 'closed' && current.status !== 'selected') {
      return res.status(409).json({ error: 'Escolha um instalador antes de concluir o pedido.' });
    }

    if (!['open', 'direct_pending', 'selected'].includes(current.status)) {
      return res.status(409).json({ error: 'Este pedido já foi encerrado.' });
    }

    const result = await pool.query(
      `
        UPDATE service_requests
        SET
          status = $1::varchar,
          completed_at = CASE WHEN $1::varchar = 'closed' THEN NOW() ELSE completed_at END,
          canceled_at = CASE WHEN $1::varchar = 'canceled' THEN NOW() ELSE canceled_at END,
          updated_at = NOW()
        WHERE id = $2 AND status = $3
        RETURNING *
      `,
      [nextStatus, requestId, current.status]
    );

    if (!result.rowCount) {
      return res.status(409).json({ error: 'O pedido mudou. Atualize a página antes de continuar.' });
    }

    if (current.selected_installer_id) {
      await pool.query(
        `INSERT INTO notifications (user_id, title, message, type, read)
         VALUES ($1, $2, $3, $4, FALSE)`,
        [
          current.selected_installer_id,
          nextStatus === 'closed' ? 'Serviço concluído pelo cliente' : 'Pedido cancelado pelo cliente',
          nextStatus === 'closed'
            ? `O cliente marcou o pedido #${requestId} como concluído.`
            : `O cliente cancelou o pedido #${requestId}.`,
          nextStatus === 'closed' ? 'success' : 'info',
        ]
      );
    }

    return res.json({ request: serializeClientRequest(result.rows[0]) });
  } catch (error) {
    console.error('Falha ao atualizar status do pedido:', error);
    return res.status(500).json({ error: 'Não foi possível atualizar o pedido.' });
  }
};
