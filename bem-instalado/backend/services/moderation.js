const { publicProfileSql } = require('../utils/installerEligibility');
const { getOpportunityListing } = require('./opportunityListing');
const { terms } = require('../../shared/legalDocuments.json');

const UGC_TERMS_VERSION = terms.version;
const TARGETS = new Map([
  ['profile', { table: 'users', label: 'Perfil' }],
  ['service_request', { table: 'service_requests', label: 'Pedido' }],
  ['review', { table: 'installer_reviews', label: 'Avaliação' }],
]);
const REASONS = new Set(['abuse', 'spam', 'fraud', 'inappropriate', 'privacy', 'other']);
const ACTIONS = new Set(['dismiss', 'hide', 'restore']);

class ModerationError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'ModerationError';
    this.status = status;
    this.code = code;
  }
}

function parseId(value) {
  const id = typeof value === 'number' ? value
    : typeof value === 'string' && /^[1-9]\d{0,9}$/.test(value) ? Number(value) : null;
  if (!Number.isInteger(id) || id <= 0 || id > 2147483647) {
    throw new ModerationError(400, 'INVALID_MODERATION_ID', 'Identificador inválido.');
  }
  return id;
}

function parseTarget(input) {
  const type = input?.targetType;
  if (!TARGETS.has(type)) throw new ModerationError(400, 'INVALID_MODERATION_TARGET', 'Tipo de conteúdo inválido.');
  return { targetType: type, targetId: parseId(input.targetId) };
}

function optionalText(value, max) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string' || value.length > max || value.includes('\u0000')) {
    throw new ModerationError(400, 'INVALID_MODERATION_TEXT', `Use no máximo ${max} caracteres.`);
  }
  return value.trim() || null;
}

async function withTransaction(pool, run) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const result = await run(db);
    await db.query('COMMIT');
    return result;
  } catch (error) {
    await db.query('ROLLBACK').catch(() => null);
    throw error;
  } finally {
    db.release();
  }
}

async function hasAcceptedUgcTerms(db, userId) {
  if (!Number.isInteger(userId) || userId <= 0) return false;
  const { rows } = await db.query(
    'SELECT 1 FROM user_ugc_acceptances WHERE user_id = $1 AND version = $2',
    [userId, UGC_TERMS_VERSION],
  );
  return rows.length > 0;
}

async function acceptUgcTerms(db, userId, version) {
  if (version !== UGC_TERMS_VERSION) {
    throw new ModerationError(409, 'UGC_TERMS_VERSION_CHANGED', 'Os termos foram atualizados. Leia a versão atual para continuar.');
  }
  await db.query('INSERT INTO user_ugc_acceptances (user_id, version) VALUES ($1, $2) ON CONFLICT DO NOTHING',
    [userId, UGC_TERMS_VERSION]);
  return { version, accepted: true };
}

function unavailable() {
  return new ModerationError(404, 'MODERATION_TARGET_NOT_FOUND', 'Conteúdo não encontrado ou indisponível.');
}

async function profileVisible(db, actorId, profileId, options) {
  const { rows: [profile] } = await db.query(`
    SELECT u.id, ${publicProfileSql('u')} AS public_profile, EXISTS (
      SELECT 1 FROM service_request_interests sri
      JOIN service_requests sr ON sr.id = sri.request_id
      WHERE sri.installer_id = u.id AND sr.client_user_id = $2
        AND sri.status IN ('interested', 'selected')
        AND (sr.moderation_hidden_at IS NULL OR sr.selected_installer_id = u.id)
    ) AS linked
    FROM users u
    WHERE u.id = $1 AND u.deleted_at IS NULL AND u.moderation_hidden_at IS NULL
      AND COALESCE(u.account_type, 'installer') = 'installer'`,
  [profileId, actorId]);
  if (!profile) return false;
  if (profile.public_profile || profile.linked || profile.id === actorId) return true;
  return Boolean(await options.canViewProfileLink?.(db, profileId));
}

async function resolveTarget(db, actorId, target, options = {}) {
  const { targetType, targetId } = target;
  if (targetType === 'profile') {
    if (!(await profileVisible(db, actorId, targetId, options))) throw unavailable();
    return targetId;
  }
  if (targetType === 'review') {
    const { rows: [review] } = await db.query(`
      SELECT installer_id, reviewer_user_id FROM installer_reviews
      WHERE id = $1 AND moderation_hidden_at IS NULL`, [targetId]);
    if (!review || (review.installer_id !== actorId && review.reviewer_user_id !== actorId &&
        !(await profileVisible(db, actorId, review.installer_id, options)))) throw unavailable();
    return review.reviewer_user_id;
  }
  // The opportunity query is the authorization boundary: private destination,
  // installed history, expiration and geography match the actual marketplace.
  // An existing personal block must not prevent reporting previously seen abuse.
  const { rows: [actor] } = await db.query(`
    SELECT id, account_type, city, state, latitude, longitude, service_radius_km
    FROM users WHERE id = $1 AND deleted_at IS NULL`, [actorId]);
  if (!actor || actor.account_type !== 'installer') throw unavailable();
  const listing = await getOpportunityListing(db, actor, actorId, { status: 'all', request_id: String(targetId) },
    { includeBlocked: true });
  const request = listing.opportunities.find((row) => row.id === targetId && row.moderation_hidden_at == null);
  if (!request) throw unavailable();
  return request.client_user_id;
}

function rejectOwnTarget(actorId, targetUserId) {
  if (actorId === targetUserId) {
    throw new ModerationError(422, 'MODERATION_OWN_TARGET', 'Esta ação não está disponível para seu próprio conteúdo.');
  }
}

async function createReport(db, actorId, input, options) {
  const target = parseTarget(input);
  const { reason } = input;
  if (!REASONS.has(reason)) throw new ModerationError(400, 'INVALID_MODERATION_REASON', 'Selecione um motivo válido.');
  const details = optionalText(input.details, 1000);
  rejectOwnTarget(actorId, await resolveTarget(db, actorId, target, options));
  const keys = [actorId, target.targetType, target.targetId];
  const { rows: [created] } = await db.query(`
    INSERT INTO moderation_reports (reporter_user_id, target_type, target_resource_id, reason, details)
    VALUES ($1, $2, $3, $4, $5)
    ON CONFLICT (reporter_user_id, target_type, target_resource_id) WHERE status = 'open' DO NOTHING
    RETURNING id, status`, [...keys, reason, details]);
  if (created) return created;
  const { rows: [existing] } = await db.query(`
    SELECT id, status FROM moderation_reports
    WHERE reporter_user_id = $1 AND target_type = $2 AND target_resource_id = $3
    ORDER BY id DESC LIMIT 1`, keys);
  if (!existing) throw new ModerationError(409, 'MODERATION_REPORT_CHANGED', 'A denúncia mudou. Atualize e tente novamente.');
  return existing;
}

async function listBlocks(db, actorId) {
  const { rows } = await db.query(`
    SELECT u.id, COALESCE(NULLIF(u.business_name, ''), u.name) AS name
    FROM user_blocks b JOIN users u ON u.id = b.blocked_user_id
    WHERE b.blocker_user_id = $1 AND u.deleted_at IS NULL
    ORDER BY b.created_at DESC, u.id DESC`, [actorId]);
  return rows;
}

async function blockTarget(db, actorId, input, options) {
  const target = parseTarget(input);
  const targetUserId = await resolveTarget(db, actorId, target, options);
  rejectOwnTarget(actorId, targetUserId);
  if (!targetUserId) {
    throw new ModerationError(422, 'BLOCK_TARGET_UNAVAILABLE', 'Este conteúdo não está vinculado a uma conta identificada. Você pode denunciá-lo.');
  }
  const { rows: [account] } = await db.query(`
    WITH selected AS (
      SELECT id, COALESCE(NULLIF(business_name, ''), name) AS name
      FROM users WHERE id = $2 AND deleted_at IS NULL
    ), inserted AS (
      INSERT INTO user_blocks (blocker_user_id, blocked_user_id)
      SELECT $1, id FROM selected ON CONFLICT DO NOTHING
    )
    SELECT id, name FROM selected`, [actorId, targetUserId]);
  if (!account) throw unavailable();
  return account;
}

async function unblockUser(db, actorId, targetId) {
  await db.query('DELETE FROM user_blocks WHERE blocker_user_id = $1 AND blocked_user_id = $2', [actorId, parseId(targetId)]);
}

const QUEUE_SELECT = `
  SELECT r.id, r.target_type AS "targetType", r.target_resource_id AS "targetId", r.reason, r.details,
    r.status, r.created_at AS "createdAt", d.action, d.note, d.created_at AS "decidedAt",
    CASE r.target_type
      WHEN 'profile' THEN u.moderation_hidden_at IS NOT NULL
      WHEN 'service_request' THEN sr.moderation_hidden_at IS NOT NULL
      WHEN 'review' THEN ir.moderation_hidden_at IS NOT NULL
      ELSE false
    END AS "targetHidden",
    CASE r.target_type WHEN 'profile' THEN u.id IS NOT NULL AND u.deleted_at IS NULL
      WHEN 'service_request' THEN sr.id IS NOT NULL
      WHEN 'review' THEN ir.id IS NOT NULL
      ELSE false
    END AS "targetExists",
    CASE r.target_type
      WHEN 'profile' THEN LEFT(COALESCE(NULLIF(u.business_name, ''), u.name), 160)
      WHEN 'service_request' THEN LEFT(sr.service_label, 160)
      WHEN 'review' THEN LEFT(ir.comment, 500)
    END AS "targetPreview"
  FROM moderation_reports r
  LEFT JOIN users u ON r.target_type = 'profile' AND u.id = r.target_resource_id
  LEFT JOIN service_requests sr ON r.target_type = 'service_request' AND sr.id = r.target_resource_id
  LEFT JOIN installer_reviews ir ON r.target_type = 'review' AND ir.id = r.target_resource_id
  LEFT JOIN LATERAL (
    SELECT action, note, created_at FROM moderation_decisions WHERE report_id = r.id ORDER BY id DESC LIMIT 1
  ) d ON true`;

function queueRow(row) {
  return {
    ...row,
    targetLabel: `${TARGETS.get(row.targetType).label} #${row.targetId}`,
  };
}

function parsePage(value, defaultValue, minimum, maximum) {
  if (value === undefined) return defaultValue;
  const parsed = typeof value === 'number' ? value
    : typeof value === 'string' && /^\d{1,5}$/.test(value) ? Number(value) : NaN;
  if (!Number.isInteger(parsed) || parsed < minimum || parsed > maximum) {
    throw new ModerationError(400, 'INVALID_MODERATION_PAGE', 'Parâmetros de página inválidos.');
  }
  return parsed;
}

async function listReports(db, filters = {}) {
  const { status = 'open', targetType } = filters;
  if (!['all', 'open', 'resolved', 'dismissed'].includes(status) ||
      (targetType !== undefined && targetType !== 'all' && !TARGETS.has(targetType))) {
    throw new ModerationError(400, 'INVALID_MODERATION_FILTER', 'Filtro de denúncias inválido.');
  }
  const limit = parsePage(filters.limit, 20, 1, 100);
  const offset = parsePage(filters.offset, 0, 0, 50000);
  const { rows } = await db.query(`${QUEUE_SELECT}
    WHERE ($1::text IS NULL OR r.status = $1) AND ($2::text IS NULL OR r.target_type = $2)
    ORDER BY r.created_at DESC, r.id DESC LIMIT $3 OFFSET $4`,
  [status === 'all' ? null : status, targetType === 'all' ? null : targetType ?? null, limit + 1, offset]);
  return { items: rows.slice(0, limit).map(queueRow), limit, offset, hasMore: rows.length > limit };
}

async function decideReport(pool, actorId, reportId, input) {
  const id = parseId(reportId);
  const { action } = input || {};
  if (!ACTIONS.has(action)) throw new ModerationError(400, 'INVALID_MODERATION_ACTION', 'Ação inválida.');
  const note = optionalText(input.note, 500);
  if (!note) throw new ModerationError(400, 'MODERATION_NOTE_REQUIRED', 'Registre o motivo da decisão.');
  return withTransaction(pool, async (db) => {
    const { rows: [admin] } = await db.query('SELECT 1 FROM users WHERE id = $1 AND is_admin AND deleted_at IS NULL', [actorId]);
    if (!admin) throw new ModerationError(403, 'MODERATION_ADMIN_REQUIRED', 'Acesso restrito ao administrador.');
    const { rows: [report] } = await db.query(`
      SELECT id, target_type, target_resource_id, status FROM moderation_reports WHERE id = $1 FOR UPDATE`, [id]);
    if (!report) throw new ModerationError(404, 'MODERATION_REPORT_NOT_FOUND', 'Denúncia não encontrada.');
    const wrongState = () => new ModerationError(409, 'MODERATION_DECISION_CONFLICT', 'A situação da denúncia mudou. Atualize a fila.');
    if (report.status !== (action === 'restore' ? 'resolved' : 'open')) throw wrongState();
    if (action !== 'dismiss') {
      const { table } = TARGETS.get(report.target_type);
      const { rows: [target] } = await db.query(`
        SELECT moderation_hidden_at FROM ${table} WHERE id = $1
        ${table === 'users' ? 'AND deleted_at IS NULL' : ''} FOR UPDATE`, [report.target_resource_id]);
      if (!target) throw unavailable();
      if (Boolean(target.moderation_hidden_at) !== (action === 'restore')) throw wrongState();
      if (action === 'restore') {
        const { rows: [latest] } = await db.query(`
          SELECT d.report_id, d.action FROM moderation_decisions d
          JOIN moderation_reports r ON r.id = d.report_id
          WHERE r.target_type = $1 AND r.target_resource_id = $2 AND d.action IN ('hide', 'restore')
          ORDER BY d.id DESC LIMIT 1`, [report.target_type, report.target_resource_id]);
        if (latest?.action !== 'hide' || latest.report_id !== id) throw wrongState();
      }
      await db.query(`UPDATE ${table} SET moderation_hidden_at = ${action === 'hide' ? 'NOW()' : 'NULL'} WHERE id = $1`,
        [report.target_resource_id]);
    }
    await db.query('INSERT INTO moderation_decisions (report_id, actor_user_id, action, note) VALUES ($1, $2, $3, $4)',
      [id, actorId, action, note]);
    const status = action === 'dismiss' ? 'dismissed' : 'resolved';
    await db.query('UPDATE moderation_reports SET status = $2 WHERE id = $1', [id, status]);
    const { rows: [updated] } = await db.query(`${QUEUE_SELECT} WHERE r.id = $1`, [id]);
    return queueRow(updated);
  });
}

module.exports = {
  UGC_TERMS_VERSION, ModerationError, parseTarget, hasAcceptedUgcTerms, acceptUgcTerms,
  createReport, listBlocks, blockTarget, unblockUser, listReports, decideReport,
};
