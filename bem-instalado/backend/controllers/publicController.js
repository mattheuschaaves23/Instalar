const crypto = require('crypto');
const pool = require('../config/database');
const { readProof, choiceMethod } = require('../utils/guestChoice');
const { buildAvailableDates } = require('../utils/installerAvailability');
const { SQL_LOCAL_TODAY, sqlLocal } = require('../utils/appTimeZone');
const reverseGeocode = require('../utils/reverseGeocode');
const forwardGeocode = require('../utils/forwardGeocode');
const { normalizeSearchText } = require('../utils/textSearch');
const { logApplicationError } = require('../utils/errorMonitoring');
const { publicProfileSql } = require('../utils/installerEligibility');
const { blockPairAllowedSql, activeModerationProfileSql } = require('../services/moderationAccess');
const { getLinkInstaller, hasLinkTokenShape, mayUseClientLink, readInstallerLinkToken } = require('../services/installerClientLink');
const { isAdMediaPath } = require('../utils/dashboardAdMedia');
const { publicOrigin } = require('../../shared/legalDocuments.json');

function reportLocationError(error, req) {
  void logApplicationError({
    source: 'location', message: 'Falha ao consultar o serviço de endereços.',
    stack: error.stack, statusCode: 503,
    // Do not send address searches or GPS coordinates to monitoring providers.
    req: { method: req.method, originalUrl: req.path },
    metadata: { errorCode: error.code || 'LOCATION_PROVIDER_FAILED' },
  }).catch(() => null);
}

const MARKETPLACE_URL = process.env.MARKETPLACE_URL || 'https://www.beminstalado.com.br';
const MARKETPLACE_CTA_LABEL = process.env.MARKETPLACE_CTA_LABEL || 'Visitar loja oficial';
const MARKETPLACE_WHATSAPP_URL =
  process.env.MARKETPLACE_WHATSAPP_URL || 'https://api.whatsapp.com/send?phone=5548999816000';
const MARKETPLACE_CONTACT_PHONE = process.env.MARKETPLACE_CONTACT_PHONE || '(48) 99981-6000';
const MARKETPLACE_CONTACT_EMAIL = process.env.MARKETPLACE_CONTACT_EMAIL || 'instalaproo@gmail.com';

function buildMarketplacePayload() {
  return {
    title: 'Loja Oficial InstalarPro',
    description:
      'A loja oficial InstalarPro Home Decor reúne papéis de parede para vários estilos, com operação em Florianópolis e atendimento para todo o Brasil.',
    url: MARKETPLACE_URL,
    cta_label: MARKETPLACE_CTA_LABEL,
    whatsapp_url: MARKETPLACE_WHATSAPP_URL,
    contact_phone: MARKETPLACE_CONTACT_PHONE,
    contact_email: MARKETPLACE_CONTACT_EMAIL,
    highlights: ['Papel de parede', 'Infantil e ambientes', 'Pagamento via Pix'],
  };
}

function normalizeExternalUrl(value) {
  const normalized = String(value || '').trim();

  if (!normalized) {
    return '';
  }

  if (/^https?:\/\//i.test(normalized)) {
    return normalized;
  }

  return `https://${normalized}`;
}

function xmlEscape(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function publicSiteUrl(req) {
  const configured = String(process.env.FRONTEND_URL || process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (configured) return configured;
  const protocol = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0];
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0];
  return host ? `${protocol}://${host}` : 'https://instalar-sigma.vercel.app';
}

exports.getSitemap = async (req, res) => {
  try {
    const baseUrl = publicSiteUrl(req);
    const { rows } = await pool.query(
      `SELECT id, updated_at
       FROM users
       WHERE COALESCE(account_type, 'installer') = 'installer'
         AND ${publicProfileSql()}
         AND deleted_at IS NULL
         AND moderation_hidden_at IS NULL
       ORDER BY updated_at DESC NULLS LAST, id ASC`
    );
    const fixedPages = [
      ['/', 'weekly', '1.0'],
      ['/papelperto', 'weekly', '0.9'],
      ['/privacidade', 'yearly', '0.3'],
      ['/termos', 'yearly', '0.3'],
    ];
    const entries = [
      ...fixedPages.map(([path, changefreq, priority]) => (
        `<url><loc>${xmlEscape(`${baseUrl}${path}`)}</loc><changefreq>${changefreq}</changefreq><priority>${priority}</priority></url>`
      )),
      ...rows.map((installer) => {
        const lastmod = installer.updated_at ? `<lastmod>${new Date(installer.updated_at).toISOString().slice(0, 10)}</lastmod>` : '';
        return `<url><loc>${xmlEscape(`${baseUrl}/installers/${installer.id}`)}</loc>${lastmod}<changefreq>weekly</changefreq><priority>0.7</priority></url>`;
      }),
    ];

    res.set('Content-Type', 'application/xml; charset=utf-8');
    res.set('Cache-Control', 'public, max-age=300, s-maxage=3600');
    return res.send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries.join('')}</urlset>`);
  } catch (_error) {
    return res.status(503).type('text/plain').send('Sitemap indisponível temporariamente.');
  }
};

async function getRecommendedStores(limit = 12, activeOnly = true) {
  const values = [];
  let whereClause = '';
  let limitClause = '';

  if (activeOnly) {
    whereClause = 'WHERE is_active = TRUE';
  }

  if (Number.isFinite(Number(limit)) && Number(limit) > 0) {
    values.push(Math.min(Math.trunc(Number(limit)), 30));
    limitClause = `LIMIT $${values.length}`;
  }

  const { rows } = await pool.query(
    `
      SELECT
        id,
        name,
        description,
        image_url,
        link_url,
        cta_label,
        is_active,
        sort_order
      FROM recommended_stores
      ${whereClause}
      ORDER BY sort_order ASC, updated_at DESC, created_at DESC
      ${limitClause}
    `,
    values
  );

  return rows.map((store) => ({
    ...store,
    link_url: normalizeExternalUrl(store.link_url),
  }));
}

async function getDashboardAds(limit = 12) {
  const { rows } = await pool.query(
    `
      SELECT
        id,
        title,
        description,
        media_type,
        media_url,
        link_url,
        cta_label,
        sort_order
      FROM dashboard_ads
      WHERE is_active = TRUE
      ORDER BY sort_order ASC, updated_at DESC, created_at DESC
      LIMIT $1
    `,
    [Math.min(Math.max(Number(limit) || 12, 1), 30)]
  );

  return rows.map((ad) => ({
    ...ad,
    media_url: isAdMediaPath(ad.media_url)
      ? (process.env.VERCEL_ENV === 'production' ? new URL(ad.media_url, publicOrigin).href : ad.media_url)
      : normalizeExternalUrl(ad.media_url),
    link_url: normalizeExternalUrl(ad.link_url),
  }));
}

function maskDocument(value) {
  const normalized = String(value || '').replace(/\D/g, '');

  if (!normalized) {
    return '';
  }

  if (normalized.length <= 4) {
    return normalized;
  }

  return `***${normalized.slice(-4)}`;
}

function buildSafetySummary(installer) {
  return {
    document_type: installer.document_type || '',
    document_masked: maskDocument(installer.document_id),
    has_certificate: Boolean(installer.certificate_file),
    certificate_name: installer.certificate_name || '',
    certificate_verified: Boolean(installer.certification_verified),
    accepts_service_contract: Boolean(installer.accepts_service_contract),
    provides_warranty: Boolean(installer.provides_warranty),
    warranty_days: Number(installer.warranty_days || 0),
    safety_notes: installer.safety_notes || '',
  };
}

function normalizeGalleryList(value, limit = 12) {
  if (Array.isArray(value)) {
    return value
      .map((item) => String(item || '').trim())
      .filter(Boolean)
      .slice(0, limit);
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) {
      return [];
    }

    try {
      const parsed = JSON.parse(trimmed);
      return normalizeGalleryList(parsed, limit);
    } catch (_error) {
      return [];
    }
  }

  return [];
}

function normalizeReviewerName(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function getClientIp(req) {
  const rawIp = String(req.ip || req.socket?.remoteAddress || '').trim();
  return rawIp.replace(/^::ffff:/, '').slice(0, 64);
}

function buildReviewerFingerprint(req, installerId) {
  const ip = getClientIp(req);
  const userAgent = String(req.headers['user-agent'] || '').slice(0, 255);
  return crypto.createHash('sha256').update(`${installerId}|${ip}|${userAgent}`).digest('hex');
}

function normalizeSlotTime(value) {
  return String(value || '').slice(0, 5);
}

function serializePublicSlot(row) {
  const slotDate = row.slot_date instanceof Date
    ? row.slot_date.toISOString().slice(0, 10)
    : String(row.slot_date || '').slice(0, 10);

  return {
    id: row.id,
    slot_date: slotDate,
    start_time: normalizeSlotTime(row.start_time),
    end_time: normalizeSlotTime(row.end_time),
  };
}

async function getTopInstallers(limit = 5, viewerId = null) {
  const { rows } = await pool.query(
    `
      SELECT
        *
      FROM (
        SELECT
          u.id,
          COALESCE(NULLIF(u.business_name, ''), u.name) AS display_name,
          u.city,
          u.state,
          COALESCE(reviews.average_rating, 0) AS average_rating,
          COALESCE(reviews.review_count, 0)::int AS review_count,
          COALESCE(budget_stats.approved_jobs, 0)::int AS approved_jobs,
          COALESCE(budget_stats.unique_clients_served, 0)::int AS unique_clients_served,
          COALESCE(schedule_stats.completed_jobs, 0)::int AS completed_jobs,
          COALESCE(schedule_stats.completed_unique_clients, 0)::int AS completed_unique_clients,
          LEAST(
            COALESCE(schedule_stats.completed_unique_clients, 0),
            COALESCE(reviews.review_count, 0) * 3 + 2
          )::int AS trusted_clients_score,
          LEAST(
            COALESCE(budget_stats.unique_clients_served, 0),
            COALESCE(reviews.review_count, 0) * 3 + 2
          )::int AS trusted_sales_score,
          RANK() OVER (
            ORDER BY
              COALESCE(reviews.average_rating, 0) DESC,
              COALESCE(reviews.review_count, 0) DESC,
              LEAST(
                COALESCE(schedule_stats.completed_unique_clients, 0),
                COALESCE(reviews.review_count, 0) * 3 + 2
              ) DESC,
              LEAST(
                COALESCE(budget_stats.unique_clients_served, 0),
                COALESCE(reviews.review_count, 0) * 3 + 2
              ) DESC,
              u.created_at ASC
          )::int AS ranking_position
        FROM users u
        LEFT JOIN (
          SELECT installer_id, AVG(rating) AS average_rating, COUNT(*) AS review_count
          FROM installer_reviews
          WHERE moderation_hidden_at IS NULL AND ${blockPairAllowedSql('reviewer_user_id', '$2')}
          GROUP BY installer_id
        ) reviews ON reviews.installer_id = u.id
        LEFT JOIN (
          SELECT
            user_id,
            COUNT(*) FILTER (WHERE status = 'approved') AS approved_jobs,
            COUNT(DISTINCT client_id) FILTER (WHERE status = 'approved') AS unique_clients_served
          FROM budgets
          GROUP BY user_id
        ) budget_stats ON budget_stats.user_id = u.id
        LEFT JOIN (
          SELECT
            user_id,
            COUNT(*) FILTER (WHERE status = 'completed') AS completed_jobs,
            COUNT(DISTINCT client_id) FILTER (WHERE status = 'completed') AS completed_unique_clients
          FROM schedules
          GROUP BY user_id
        ) schedule_stats ON schedule_stats.user_id = u.id
        WHERE COALESCE(u.account_type, 'installer') = 'installer'
          AND u.deleted_at IS NULL AND u.moderation_hidden_at IS NULL
          AND ${blockPairAllowedSql('u.id', '$2')}
          AND COALESCE(u.public_profile, false) = true
          AND COALESCE(u.certification_verified, false) = true
          AND (
            COALESCE(reviews.review_count, 0) > 0
            OR COALESCE(schedule_stats.completed_unique_clients, 0) > 0
            OR COALESCE(budget_stats.unique_clients_served, 0) > 0
          )
      ) ranked
      ORDER BY ranking_position ASC
      LIMIT $1
    `,
    [limit, viewerId]
  );

  return rows;
}

exports.getInstallers = async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  try {
    const viewerId = req.userId ?? null;
    const search = (req.query.search || '').trim();
    const city = (req.query.city || '').trim();
    const state = (req.query.state || '').trim();
    const searchTerm = `%${normalizeSearchText(search)}%`;
    const cityTerm = `%${normalizeSearchText(city)}%`;
    const stateTerm = `%${normalizeSearchText(state)}%`;

    const installerResult = await pool.query(
      `
        SELECT
          u.id,
          u.name,
          COALESCE(NULLIF(u.business_name, ''), u.name) AS display_name,
          u.logo,
          u.installer_photo,
          COALESCE(u.installation_gallery, '[]'::jsonb) AS installation_gallery,
          u.certificate_file,
          u.certificate_name,
          u.certification_verified,
          u.featured_installer,
          u.city,
          u.state,
          u.service_region,
          u.bio,
          u.installation_method,
          u.service_hours,
          COALESCE(u.installation_days, ARRAY[]::TEXT[]) AS installation_days,
          u.base_service_cost,
          u.travel_fee,
          u.years_experience,
          u.wallpaper_store_recommended,
          u.document_type,
          u.document_id,
          u.emergency_contact,
          u.emergency_phone,
          u.safety_notes,
          u.accepts_service_contract,
          u.provides_warranty,
          u.warranty_days,
          COALESCE(reviews.average_rating, 0) AS average_rating,
          COALESCE(reviews.review_count, 0)::int AS review_count,
          COALESCE(budget_stats.approved_jobs, 0)::int AS approved_jobs,
          COALESCE(budget_stats.unique_clients_served, 0)::int AS unique_clients_served,
          COALESCE(schedule_stats.completed_jobs, 0)::int AS completed_jobs,
          COALESCE(schedule_stats.completed_unique_clients, 0)::int AS completed_unique_clients,
          LEAST(
            COALESCE(schedule_stats.completed_unique_clients, 0),
            COALESCE(reviews.review_count, 0) * 3 + 2
          )::int AS trusted_clients_score,
          LEAST(
            COALESCE(budget_stats.unique_clients_served, 0),
            COALESCE(reviews.review_count, 0) * 3 + 2
          )::int AS trusted_sales_score
        FROM users u
        LEFT JOIN (
          SELECT installer_id, AVG(rating) AS average_rating, COUNT(*) AS review_count
          FROM installer_reviews
          WHERE moderation_hidden_at IS NULL AND ${blockPairAllowedSql('reviewer_user_id', '$4')}
          GROUP BY installer_id
        ) reviews ON reviews.installer_id = u.id
        LEFT JOIN (
          SELECT
            user_id,
            COUNT(*) FILTER (WHERE status = 'approved') AS approved_jobs,
            COUNT(DISTINCT client_id) FILTER (WHERE status = 'approved') AS unique_clients_served
          FROM budgets
          GROUP BY user_id
        ) budget_stats ON budget_stats.user_id = u.id
        LEFT JOIN (
          SELECT
            user_id,
            COUNT(*) FILTER (WHERE status = 'completed') AS completed_jobs,
            COUNT(DISTINCT client_id) FILTER (WHERE status = 'completed') AS completed_unique_clients
          FROM schedules
          GROUP BY user_id
        ) schedule_stats ON schedule_stats.user_id = u.id
        WHERE COALESCE(u.account_type, 'installer') = 'installer'
          AND ${publicProfileSql('u')}
          AND u.deleted_at IS NULL
          AND u.moderation_hidden_at IS NULL
          AND ${blockPairAllowedSql('u.id', '$4')}
          AND ($1 = '%%' OR (
            TRANSLATE(LOWER(COALESCE(u.business_name, '')), 'áàâãäçéèêëíìîïñóòôõöúùûüýÿ', 'aaaaaceeeeiiiinooooouuuuyy') LIKE $1
            OR TRANSLATE(LOWER(COALESCE(u.name, '')), 'áàâãäçéèêëíìîïñóòôõöúùûüýÿ', 'aaaaaceeeeiiiinooooouuuuyy') LIKE $1
            OR TRANSLATE(LOWER(COALESCE(u.city, '')), 'áàâãäçéèêëíìîïñóòôõöúùûüýÿ', 'aaaaaceeeeiiiinooooouuuuyy') LIKE $1
            OR TRANSLATE(LOWER(COALESCE(u.state, '')), 'áàâãäçéèêëíìîïñóòôõöúùûüýÿ', 'aaaaaceeeeiiiinooooouuuuyy') LIKE $1
            OR TRANSLATE(LOWER(COALESCE(u.service_region, '')), 'áàâãäçéèêëíìîïñóòôõöúùûüýÿ', 'aaaaaceeeeiiiinooooouuuuyy') LIKE $1
            OR TRANSLATE(LOWER(COALESCE(u.installation_method, '')), 'áàâãäçéèêëíìîïñóòôõöúùûüýÿ', 'aaaaaceeeeiiiinooooouuuuyy') LIKE $1
          ))
          AND ($2 = '%%' OR TRANSLATE(LOWER(COALESCE(u.city, '')), 'áàâãäçéèêëíìîïñóòôõöúùûüýÿ', 'aaaaaceeeeiiiinooooouuuuyy') LIKE $2 OR TRANSLATE(LOWER(COALESCE(u.service_region, '')), 'áàâãäçéèêëíìîïñóòôõöúùûüýÿ', 'aaaaaceeeeiiiinooooouuuuyy') LIKE $2)
          AND ($3 = '%%' OR TRANSLATE(LOWER(COALESCE(u.state, '')), 'áàâãäçéèêëíìîïñóòôõöúùûüýÿ', 'aaaaaceeeeiiiinooooouuuuyy') LIKE $3)
        ORDER BY
          COALESCE(u.featured_installer, FALSE) DESC,
          COALESCE(reviews.average_rating, 0) DESC,
          COALESCE(reviews.review_count, 0) DESC,
          LEAST(
            COALESCE(schedule_stats.completed_unique_clients, 0),
            COALESCE(reviews.review_count, 0) * 3 + 2
          ) DESC,
          LEAST(
            COALESCE(budget_stats.unique_clients_served, 0),
            COALESCE(reviews.review_count, 0) * 3 + 2
          ) DESC,
          u.created_at ASC
        LIMIT 24
      `,
      [searchTerm, cityTerm, stateTerm, viewerId]
    );

    const statsResult = await pool.query(
      `
        WITH filtered_installers AS (
          SELECT
            u.id,
            NULLIF(TRIM(u.city), '') AS city,
            NULLIF(TRIM(u.state), '') AS state,
            COALESCE(u.featured_installer, false) AS featured_installer
          FROM users u
          WHERE COALESCE(u.account_type, 'installer') = 'installer'
            AND ${publicProfileSql('u')}
            AND u.deleted_at IS NULL
            AND u.moderation_hidden_at IS NULL
            AND ${blockPairAllowedSql('u.id', '$4')}
            AND ($1 = '%%' OR (
              TRANSLATE(LOWER(COALESCE(u.business_name, '')), 'áàâãäçéèêëíìîïñóòôõöúùûüýÿ', 'aaaaaceeeeiiiinooooouuuuyy') LIKE $1
              OR TRANSLATE(LOWER(COALESCE(u.name, '')), 'áàâãäçéèêëíìîïñóòôõöúùûüýÿ', 'aaaaaceeeeiiiinooooouuuuyy') LIKE $1
              OR TRANSLATE(LOWER(COALESCE(u.city, '')), 'áàâãäçéèêëíìîïñóòôõöúùûüýÿ', 'aaaaaceeeeiiiinooooouuuuyy') LIKE $1
              OR TRANSLATE(LOWER(COALESCE(u.state, '')), 'áàâãäçéèêëíìîïñóòôõöúùûüýÿ', 'aaaaaceeeeiiiinooooouuuuyy') LIKE $1
              OR TRANSLATE(LOWER(COALESCE(u.service_region, '')), 'áàâãäçéèêëíìîïñóòôõöúùûüýÿ', 'aaaaaceeeeiiiinooooouuuuyy') LIKE $1
              OR TRANSLATE(LOWER(COALESCE(u.installation_method, '')), 'áàâãäçéèêëíìîïñóòôõöúùûüýÿ', 'aaaaaceeeeiiiinooooouuuuyy') LIKE $1
            ))
            AND ($2 = '%%' OR TRANSLATE(LOWER(COALESCE(u.city, '')), 'áàâãäçéèêëíìîïñóòôõöúùûüýÿ', 'aaaaaceeeeiiiinooooouuuuyy') LIKE $2 OR TRANSLATE(LOWER(COALESCE(u.service_region, '')), 'áàâãäçéèêëíìîïñóòôõöúùûüýÿ', 'aaaaaceeeeiiiinooooouuuuyy') LIKE $2)
            AND ($3 = '%%' OR TRANSLATE(LOWER(COALESCE(u.state, '')), 'áàâãäçéèêëíìîïñóòôõöúùûüýÿ', 'aaaaaceeeeiiiinooooouuuuyy') LIKE $3)
        )
        SELECT
          COUNT(*)::int AS installers_count,
          COUNT(DISTINCT CONCAT_WS(' - ', city, state))::int AS cities_count,
          COUNT(*) FILTER (WHERE featured_installer)::int AS featured_count,
          COALESCE((
            SELECT COUNT(*)::int
            FROM installer_reviews ir
            JOIN filtered_installers fi ON fi.id = ir.installer_id
            WHERE ir.moderation_hidden_at IS NULL AND ${blockPairAllowedSql('ir.reviewer_user_id', '$4')}
          ), 0)::int AS reviews_count,
          COALESCE((
            SELECT AVG(ir.rating)::numeric(10, 2)
            FROM installer_reviews ir
            JOIN filtered_installers fi ON fi.id = ir.installer_id
            WHERE ir.moderation_hidden_at IS NULL AND ${blockPairAllowedSql('ir.reviewer_user_id', '$4')}
          ), 0)::numeric(10, 2) AS average_rating
        FROM filtered_installers
      `,
      [searchTerm, cityTerm, stateTerm, viewerId]
    );

    const installers = installerResult.rows;
    const stats = statsResult.rows[0] || {};
    const installerIds = installers.map((installer) => installer.id);
    let busyDatesByInstaller = new Map();
    let availabilitySlotsByInstaller = new Map();

    if (installerIds.length > 0) {
      const [scheduleResult, availabilityResult] = await Promise.all([
        pool.query(
          `
            SELECT user_id, ARRAY_REMOVE(ARRAY_AGG(date ORDER BY date ASC), NULL) AS busy_dates
            FROM schedules
            WHERE user_id = ANY($1::INT[])
              AND status <> 'canceled'
              AND ${sqlLocal('date')}::date >= ${SQL_LOCAL_TODAY}
              AND ${sqlLocal('date')}::date < ${SQL_LOCAL_TODAY} + 35
            GROUP BY user_id
          `,
          [installerIds]
        ),
        pool.query(
          `
            SELECT id, user_id, slot_date, start_time::text AS start_time, end_time::text AS end_time
            FROM installer_availability_slots
            WHERE user_id = ANY($1::INT[])
              AND is_active = TRUE
              AND slot_date >= ${SQL_LOCAL_TODAY}
              AND slot_date < ${SQL_LOCAL_TODAY} + 35
            ORDER BY slot_date ASC, start_time ASC
          `,
          [installerIds]
        ),
      ]);

      busyDatesByInstaller = new Map(
        scheduleResult.rows.map((row) => [row.user_id, row.busy_dates || []])
      );

      availabilitySlotsByInstaller = availabilityResult.rows.reduce((accumulator, slot) => {
        const currentSlots = accumulator.get(slot.user_id) || [];
        currentSlots.push(serializePublicSlot(slot));
        accumulator.set(slot.user_id, currentSlots);
        return accumulator;
      }, new Map());
    }

    const [ranking, recentReviewsResult, recommendedStores] = await Promise.all([
      getTopInstallers(5, viewerId),
      pool.query(
        `
          SELECT
            ir.id,
            ir.installer_id,
            ir.reviewer_name,
            ir.reviewer_region,
            ir.rating,
            ir.comment,
            ir.created_at,
            COALESCE(NULLIF(u.business_name, ''), u.name) AS installer_name
          FROM installer_reviews ir
          JOIN users u ON u.id = ir.installer_id
          WHERE COALESCE(u.account_type, 'installer') = 'installer'
            AND ${publicProfileSql('u')}
            AND u.deleted_at IS NULL
            AND u.moderation_hidden_at IS NULL
            AND ir.moderation_hidden_at IS NULL
            AND ${blockPairAllowedSql('u.id', '$1')}
            AND ${blockPairAllowedSql('ir.reviewer_user_id', '$1')}
          ORDER BY ir.created_at DESC
          LIMIT 6
        `, [viewerId]
      ),
      getRecommendedStores(12, true),
    ]);

    return res.json({
      installers: installers.map((installer) => {
        const {
          document_id: _documentId,
          document_type: _documentType,
          emergency_contact: _emergencyContact,
          emergency_phone: _emergencyPhone,
          safety_notes: _safetyNotes,
          accepts_service_contract: _acceptsContract,
          provides_warranty: _providesWarranty,
          warranty_days: _warrantyDays,
          installation_gallery: _installationGallery,
          certificate_file: _certificateFile,
          certificate_name: _certificateName,
          certification_verified: _certificationVerified,
          ...publicInstaller
        } = installer;

        const manualSlots = availabilitySlotsByInstaller.get(installer.id) || [];
        const galleryPreview = normalizeGalleryList(installer.installation_gallery, 4);
        const galleryCount = normalizeGalleryList(installer.installation_gallery, 20).length;
        const manualDates = Array.from(new Set(manualSlots.map((slot) => slot.slot_date)));
        const fallbackDates = buildAvailableDates(
          installer.installation_days,
          busyDatesByInstaller.get(installer.id) || [],
          3
        );
        const availableDates = manualDates.length
          ? manualDates.slice(0, 3).map((slotDate) => `${slotDate}T12:00:00`)
          : fallbackDates;

        return {
          ...publicInstaller,
          average_rating: Number(installer.average_rating || 0),
          safety: buildSafetySummary(installer),
          whatsapp_link: null,
          featured_installer: Boolean(installer.featured_installer),
          certificate_verified: Boolean(installer.certification_verified),
          has_certificate: Boolean(installer.certificate_file),
          installation_gallery_preview: galleryPreview,
          portfolio_count: galleryCount,
          available_dates: availableDates,
          availability_slots: manualSlots.slice(0, 6),
        };
      }),
      stats: {
        installers: Number(stats.installers_count || 0),
        cities: Number(stats.cities_count || 0),
        reviews: Number(stats.reviews_count || 0),
        featured: Number(stats.featured_count || 0),
        average_rating: Number(stats.average_rating || 0),
      },
      ranking,
      reviews: recentReviewsResult.rows,
      recommended_stores: recommendedStores,
      marketplace: buildMarketplacePayload(),
    });
  } catch (_error) {
    return res.status(500).json({ error: 'Erro ao carregar a vitrine pública.' });
  }
};

exports.getRecommendedStores = async (_req, res) => {
  try {
    const stores = await getRecommendedStores(20, true);
    return res.set('Cache-Control', 'public, max-age=30, stale-while-revalidate=30').json({ stores });
  } catch (_error) {
    return res.status(500).json({ error: 'Erro ao carregar lojas recomendadas.' });
  }
};

exports.getDashboardAds = async (_req, res) => {
  try {
    const ads = await getDashboardAds(20);
    return res.set('Cache-Control', 'public, max-age=15, stale-while-revalidate=15').json({ ads });
  } catch (_error) {
    return res.status(500).json({ error: 'Erro ao carregar propagandas do dashboard.' });
  }
};

exports.reverseLocation = async (req, res) => {
  try {
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);

    if (req.query.lat == null || req.query.lon == null || String(req.query.lat).trim() === '' || String(req.query.lon).trim() === '' ||
      !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      return res.status(400).json({ error: 'Coordenadas inválidas.' });
    }

    const detail = req.query.detail === 'address' ? 'address' : 'region';
    const region = await reverseGeocode(lat, lon, req.headers['accept-language'] || 'pt-BR', detail);

    if (!region?.city && !region?.state) {
      return res.status(404).json({ error: 'Não foi possível identificar sua região.' });
    }

    return res.set('Cache-Control', 'private, no-store').json(region);
  } catch (error) {
    reportLocationError(error, req);
    return res.status(503).json({ error: req.query.detail === 'address'
      ? 'Não foi possível consultar sua rua pelo GPS agora. Use o CEP ou informe o endereço manualmente.'
      : 'Não foi possível localizar sua região agora.' });
  }
};

exports.searchLocation = async (req, res) => {
  try {
    const query = String(req.query.q || '').trim();
    const suggest = String(req.query.suggest || '') === '1';

    if (query.length < 3 || query.length > 180) {
      return res.status(400).json({ error: 'Digite um CEP ou endereço entre 3 e 180 caracteres.' });
    }

    const suggestions = await forwardGeocode(
      query,
      suggest ? 12 : 1,
      req.headers['accept-language'] || 'pt-BR',
      { city: req.query.city, state: req.query.state }
    );

    if (suggest) {
      return res.json({ suggestions });
    }

    if (!suggestions.length) {
      return res.status(404).json({
        error: 'Endereço não encontrado na busca. Use o CEP ou informe rua, cidade e estado manualmente.',
      });
    }

    return res.json(suggestions[0]);
  } catch (error) {
    reportLocationError(error, req);
    return res.status(503).json({
      error: 'Busca indisponível agora. Você pode informar o endereço manualmente para continuar.',
    });
  }
};

// The proof only authorizes this profile and its choice, never the tracking API.
async function guestProfileChoice(req, requestId, installerId) {
  const proof = readProof(req, requestId);
  if (proof?.installerId !== installerId) return null;
  const { rows: [order] } = await pool.query(
    `SELECT sr.id, sr.client_access_token, sr.client_user_id, sr.status, sr.expires_at,
            sr.direct_installer_id, sr.whatsapp_contact_consent_at, sri.id AS interest_id
     FROM service_requests sr
     JOIN service_request_interests sri ON sri.request_id = sr.id
     WHERE sr.id = $1 AND sri.installer_id = $2 AND (sr.client_user_id IS NULL OR $3::boolean)
       AND sr.moderation_hidden_at IS NULL
       AND ${activeModerationProfileSql('sr.client_user_id')}
       AND ${blockPairAllowedSql('sr.client_user_id', 'sri.installer_id')}
       AND ((sr.status = 'open' AND sri.status = 'interested' AND (sr.expires_at IS NULL OR sr.expires_at > NOW()))
         OR (sr.status = 'selected' AND sri.status = 'selected' AND sr.selected_installer_id = $2))`,
    [requestId, installerId, Boolean(proof.whatsapp)]
  );
  const method = choiceMethod(proof, order, order?.interest_id);
  return method ? { ...order, method } : null;
}

exports.getInstallerProfile = async (req, res) => {
  try {
    const { normalizeProfileAppearance } = await import('../../shared/profileAppearance.mjs');
    const installerId = Number(req.params.id);
    const ownInstallerPreview = req.user?.account_type === 'installer' && Number(req.userId) === installerId;
    const requestedOrder = Number(req.query.pedido);
    const requestId = Number.isSafeInteger(requestedOrder) && requestedOrder > 0 && requestedOrder <= 2147483647
      ? requestedOrder : null;
    const requestToken = String(req.headers['x-client-request-token'] || '').trim().slice(0, 80);
    const clientId = req.user?.account_type === 'client' ? req.userId : null;
    const viewerId = req.userId ?? null;
    const inviteToken = requestId ? '' : readInstallerLinkToken(req);

    if (!Number.isSafeInteger(installerId) || installerId <= 0 || installerId > 2147483647) {
      return res.status(400).json({ error: 'Instalador inválido.' });
    }

    // This endpoint can also return an account-specific preview or a
    // non-public profile associated with the caller's order.
    res.set('Cache-Control', 'private, no-store');
    if (inviteToken) res.set('X-Robots-Tag', 'noindex, nofollow');
    const hasInvite = hasLinkTokenShape(inviteToken) &&
      await mayUseClientLink(await getLinkInstaller(installerId), inviteToken);

    const choice = requestId && !requestToken ? await guestProfileChoice(req, requestId, installerId) : null;
    const [installerResult, reviewsResult, scheduleResult, availabilityResult] = await Promise.all([
      pool.query(
        `
          SELECT
            u.id,
            NOT (${blockPairAllowedSql('u.id', '$7')}) AS interaction_blocked,
            (u.moderation_hidden_at IS NOT NULL) AS moderated_profile,
            u.name,
            COALESCE(NULLIF(u.business_name, ''), u.name) AS display_name,
            ${publicProfileSql('u')} AS public_profile, u.phone, u.email, u.email_verified_at,
            u.logo,
            u.installer_photo,
            COALESCE(u.installation_gallery, '[]'::jsonb) AS installation_gallery,
            COALESCE(u.profile_appearance, '{}'::jsonb) AS profile_appearance,
            u.certificate_file,
            u.certificate_name,
            u.certification_verified,
            u.featured_installer,
            u.city,
            u.state,
            u.service_region,
            u.bio,
            u.installation_method,
            u.service_hours,
            COALESCE(u.installation_days, ARRAY[]::TEXT[]) AS installation_days,
            u.base_service_cost,
            u.travel_fee,
            u.default_price_per_roll,
            u.default_removal_price,
            u.years_experience,
            u.wallpaper_store_recommended,
            u.document_type,
            u.document_id,
            u.emergency_contact,
            u.emergency_phone,
            u.safety_notes,
            u.accepts_service_contract,
            u.provides_warranty,
            u.warranty_days,
            COALESCE(reviews.average_rating, 0) AS average_rating,
            COALESCE(reviews.review_count, 0)::int AS review_count,
            COALESCE(budget_stats.approved_jobs, 0)::int AS approved_jobs,
            COALESCE(budget_stats.unique_clients_served, 0)::int AS unique_clients_served,
            COALESCE(schedule_stats.completed_jobs, 0)::int AS completed_jobs,
            COALESCE(schedule_stats.completed_unique_clients, 0)::int AS completed_unique_clients
          FROM users u
          LEFT JOIN (
            SELECT installer_id, AVG(rating) AS average_rating, COUNT(*) AS review_count
            FROM installer_reviews
            WHERE moderation_hidden_at IS NULL AND ${blockPairAllowedSql('reviewer_user_id', '$7')}
            GROUP BY installer_id
          ) reviews ON reviews.installer_id = u.id
          LEFT JOIN (
            SELECT
              user_id,
              COUNT(*) FILTER (WHERE status = 'approved') AS approved_jobs,
              COUNT(DISTINCT client_id) FILTER (WHERE status = 'approved') AS unique_clients_served
            FROM budgets
            GROUP BY user_id
          ) budget_stats ON budget_stats.user_id = u.id
          LEFT JOIN (
            SELECT
              user_id,
              COUNT(*) FILTER (WHERE status = 'completed') AS completed_jobs,
              COUNT(DISTINCT client_id) FILTER (WHERE status = 'completed') AS completed_unique_clients
            FROM schedules
            GROUP BY user_id
          ) schedule_stats ON schedule_stats.user_id = u.id
          WHERE u.id = $1
            AND COALESCE(u.account_type, 'installer') = 'installer'
            AND u.deleted_at IS NULL
            AND (u.moderation_hidden_at IS NULL OR $2::boolean)
            AND (
              $2::boolean OR ((${publicProfileSql('u')} OR $6::boolean)
                AND ${blockPairAllowedSql('u.id', '$7')})
              OR (
                EXISTS (
                  SELECT 1
                  FROM service_request_interests sri
                  JOIN service_requests sr ON sr.id = sri.request_id
                  WHERE sri.installer_id = u.id AND sr.id = $3
                    AND sri.status IN ('interested', 'selected')
                    AND (sr.client_access_token = NULLIF($4, '') OR sr.client_user_id = $5)
                    AND (NOT $8::boolean OR sr.client_user_id IS NOT DISTINCT FROM $9::integer)
                    AND (sr.selected_installer_id = u.id OR (
                      sr.moderation_hidden_at IS NULL
                      AND ${blockPairAllowedSql('sr.client_user_id', 'u.id')}
                      AND ${blockPairAllowedSql('u.id', '$7')}
                    ))
                )
              )
            )
        `,
        [installerId, ownInstallerPreview, requestId, requestToken || choice?.client_access_token || '',
          clientId, hasInvite, viewerId, Boolean(choice), choice?.client_user_id ?? null]
      ),
      pool.query(
        `
          SELECT id, reviewer_name, reviewer_region, rating, comment, created_at,
                 COALESCE(reviewer_user_id = $2::integer, FALSE) AS is_own_review,
                 (reviewer_user_id IS NOT NULL AND reviewer_user_id IS DISTINCT FROM $2::integer) AS can_block_author
          FROM installer_reviews
          WHERE installer_id = $1
            AND moderation_hidden_at IS NULL AND ${blockPairAllowedSql('reviewer_user_id', '$2')}
          ORDER BY created_at DESC
          LIMIT 12
        `,
        [installerId, viewerId]
      ),
      pool.query(
        `
          SELECT ARRAY_REMOVE(ARRAY_AGG(date ORDER BY date ASC), NULL) AS busy_dates
          FROM schedules
          WHERE user_id = $1
            AND status <> 'canceled'
            AND ${sqlLocal('date')}::date >= ${SQL_LOCAL_TODAY}
            AND ${sqlLocal('date')}::date < ${SQL_LOCAL_TODAY} + 35
        `,
        [installerId]
      ),
      pool.query(
        `
          SELECT id, slot_date, start_time::text AS start_time, end_time::text AS end_time
          FROM installer_availability_slots
          WHERE user_id = $1
            AND is_active = TRUE
            AND slot_date >= ${SQL_LOCAL_TODAY}
            AND slot_date < ${SQL_LOCAL_TODAY} + 70
          ORDER BY slot_date ASC, start_time ASC
          LIMIT 120
        `,
        [installerId]
      ),
    ]);

    const installer = installerResult.rows[0];

    if (!installer) {
      return res.status(404).json({ error: 'Instalador não encontrado.' });
    }

    const acceptsDirect = !installer.interaction_blocked && !installer.moderated_profile &&
      (hasInvite || (!inviteToken && await mayUseClientLink(installer, '')));
    return res.json({
      ...(choice && !installer.interaction_blocked && !installer.moderated_profile ? {
        guest_choice: {
          request_id: requestId, installer_id: installerId, interest_id: choice.interest_id,
          status: choice.status, expires_at: choice.expires_at,
          requires_address: choice.method === 'whatsapp' && choice.status === 'open',
        },
      } : {}),
      installer: (() => {
        const {
          document_id: _documentId,
          document_type: _documentType,
          emergency_contact: _emergencyContact,
          emergency_phone: _emergencyPhone,
          safety_notes: _safetyNotes,
          public_profile: _publicProfile,
          moderated_profile: _moderatedProfile,
          phone: _phone,
          email: _email,
          email_verified_at: _emailVerifiedAt,
          accepts_service_contract: _acceptsContract,
          provides_warranty: _providesWarranty,
          warranty_days: _warrantyDays,
          ...publicInstaller
        } = installer;

        const manualSlots = availabilityResult.rows.map(serializePublicSlot);
        const manualDates = Array.from(new Set(manualSlots.map((slot) => slot.slot_date)));
        const fallbackDates = buildAvailableDates(
          installer.installation_days,
          scheduleResult.rows[0]?.busy_dates || [],
          6
        );
        const availableDates = manualDates.length
          ? manualDates.slice(0, 6).map((slotDate) => `${slotDate}T12:00:00`)
          : fallbackDates;
        const installationGallery = normalizeGalleryList(installer.installation_gallery, 20);

        return {
          ...publicInstaller,
          accepts_direct_requests: acceptsDirect,
          profile_appearance: normalizeProfileAppearance(installer.profile_appearance),
          average_rating: Number(installer.average_rating || 0),
          installation_gallery: installationGallery,
          featured_installer: Boolean(installer.featured_installer),
          certificate_name: installer.certificate_name || '',
          certificate_verified: Boolean(installer.certification_verified),
          safety: buildSafetySummary(installer),
          whatsapp_link: null,
          available_dates: availableDates,
          availability_slots: manualSlots,
        };
      })(),
      reviews: reviewsResult.rows,
      marketplace: buildMarketplacePayload(),
    });
  } catch (_error) {
    return res.status(500).json({ error: 'Erro ao carregar o perfil público do instalador.' });
  }
};

const legacyCreateReview = async (req, res) => {
  try {
    const installerId = Number(req.params.id);
    const reviewerName = (req.body.reviewer_name || '').trim();
    const reviewerRegion = (req.body.reviewer_region || '').trim();
    const rating = Number(req.body.rating || 0);
    const comment = (req.body.comment || '').trim();
    const normalizedName = normalizeReviewerName(reviewerName);
    const reviewerFingerprint = buildReviewerFingerprint(req, installerId);
    const reviewerIp = getClientIp(req);

    if (!installerId || !reviewerName || rating < 1 || rating > 5) {
      return res.status(400).json({ error: 'Nome e nota são obrigatórios.' });
    }

    const installerCheck = await pool.query(
      `
        SELECT id
        FROM users
        WHERE id = $1
          AND COALESCE(account_type, 'installer') = 'installer'
          AND ${publicProfileSql()}
          AND deleted_at IS NULL
          AND moderation_hidden_at IS NULL
      `,
      [installerId]
    );

    if (!installerCheck.rowCount) {
      return res.status(404).json({ error: 'Instalador não encontrado.' });
    }

    const [recentSameDeviceResult, recentSameNameResult] = await Promise.all([
      pool.query(
        `
          SELECT id
          FROM installer_reviews
          WHERE installer_id = $1
            AND reviewer_fingerprint = $2
            AND created_at >= NOW() - INTERVAL '24 hours'
          LIMIT 1
        `,
        [installerId, reviewerFingerprint]
      ),
      pool.query(
        `
          SELECT id
          FROM installer_reviews
          WHERE installer_id = $1
            AND LOWER(TRIM(reviewer_name)) = $2
            AND created_at >= NOW() - INTERVAL '7 days'
          LIMIT 1
        `,
        [installerId, normalizedName]
      ),
    ]);

    if (recentSameDeviceResult.rowCount > 0) {
      return res.status(429).json({
        error: 'Você já enviou uma avaliação recente para este instalador. Tente novamente mais tarde.',
      });
    }

    if (recentSameNameResult.rowCount > 0) {
      return res.status(409).json({
        error: 'Já existe uma avaliação recente com esse nome para este instalador.',
      });
    }

    const { rows } = await pool.query(
      `
        INSERT INTO installer_reviews (
          installer_id,
          reviewer_name,
          reviewer_region,
          rating,
          comment,
          reviewer_ip,
          reviewer_fingerprint
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        RETURNING id, installer_id, reviewer_name, reviewer_region, rating, comment, created_at
      `,
      [
        installerId,
        reviewerName,
        reviewerRegion || null,
        rating,
        comment || null,
        reviewerIp || null,
        reviewerFingerprint,
      ]
    );

    return res.status(201).json(rows[0]);
  } catch (_error) {
    return res.status(500).json({ error: 'Erro ao enviar a avaliação.' });
  }
};

exports.createReview = async (req, res) => {
  try {
    const installerId = Number(req.params.id);
    const reviewerUserId = Number(req.userId);
    const requestedServiceRequestId = Number(req.body.service_request_id || 0) || null;
    const rating = Number(req.body.rating || 0);
    const comment = String(req.body.comment || '').trim();
    const reviewerFingerprint = buildReviewerFingerprint(req, installerId);
    const reviewerIp = getClientIp(req);

    if (!Number.isInteger(reviewerUserId) || reviewerUserId <= 0) {
      return res.status(401).json({ error: 'Faça login para avaliar instaladores.' });
    }

    if (req.user?.account_type !== 'client') {
      return res.status(403).json({ error: 'Somente clientes podem avaliar um serviço concluído.' });
    }

    if (!Number.isSafeInteger(installerId) || installerId <= 0 || installerId > 2147483647 ||
        !Number.isInteger(rating) || rating < 1 || rating > 5 || comment.length > 1500) {
      return res.status(400).json({ error: 'Uma nota entre 1 e 5 é obrigatória.' });
    }

    const installerCheck = await pool.query(
      `
        SELECT id
        FROM users
        WHERE id = $1
          AND COALESCE(account_type, 'installer') = 'installer'
          AND ${publicProfileSql()}
          AND deleted_at IS NULL
          AND moderation_hidden_at IS NULL
          AND ${blockPairAllowedSql('id', '$2')}
      `,
      [installerId, reviewerUserId]
    );

    if (!installerCheck.rowCount) {
      return res.status(404).json({ error: 'Instalador não encontrado.' });
    }

    if (reviewerUserId === installerId) {
      return res.status(403).json({ error: 'Você não pode avaliar o seu próprio perfil.' });
    }

    const eligibleRequestResult = await pool.query(
      `
        SELECT
          sr.id,
          u.name AS reviewer_name,
          CONCAT_WS(' - ', NULLIF(sr.city, ''), NULLIF(sr.state, '')) AS reviewer_region
        FROM service_requests sr
        JOIN users u ON u.id = sr.client_user_id AND u.deleted_at IS NULL
        WHERE sr.client_user_id = $1
          AND sr.selected_installer_id = $2
          AND sr.status = 'closed'
          AND sr.moderation_hidden_at IS NULL
          AND ($3::int IS NULL OR sr.id = $3)
          AND NOT EXISTS (
            SELECT 1 FROM installer_reviews ir WHERE ir.service_request_id = sr.id
          )
        ORDER BY sr.completed_at DESC NULLS LAST, sr.created_at DESC
        LIMIT 1
      `,
      [reviewerUserId, installerId, requestedServiceRequestId]
    );
    const eligibleRequest = eligibleRequestResult.rows[0];
    const eligibleServiceRequestId = eligibleRequest?.id;

    if (!eligibleServiceRequestId) {
      return res.status(403).json({
        error: 'Conclua um pedido com este instalador antes de enviar a avaliação.',
        code: 'COMPLETED_SERVICE_REQUIRED',
      });
    }

    const { rows } = await pool.query(
      `
        INSERT INTO installer_reviews (
          installer_id,
          reviewer_user_id,
          service_request_id,
          reviewer_name,
          reviewer_region,
          rating,
          comment,
          reviewer_ip,
          reviewer_fingerprint
        )
        SELECT $1, $2, sr.id, $4, $5, $6, $7, $8, $9
        FROM service_requests sr
        WHERE sr.id = $3 AND sr.moderation_hidden_at IS NULL
          AND ${activeModerationProfileSql('$1::integer')}
          AND ${blockPairAllowedSql('$1', '$2')}
        RETURNING id, installer_id, reviewer_name, reviewer_region, rating, comment, created_at
      `,
      [
        installerId,
        reviewerUserId,
        eligibleServiceRequestId,
        eligibleRequest.reviewer_name,
        eligibleRequest.reviewer_region || null,
        rating,
        comment || null,
        reviewerIp || null,
        reviewerFingerprint,
      ]
    );

    if (!rows.length) return res.status(404).json({ error: 'Avaliação indisponível para este serviço.' });
    return res.status(201).json(rows[0]);
  } catch (error) {
    if (error?.code === '23505') {
      return res.status(409).json({ error: 'Este serviço concluído já foi avaliado.' });
    }

    return res.status(500).json({ error: 'Erro ao enviar a avaliação.' });
  }
};
