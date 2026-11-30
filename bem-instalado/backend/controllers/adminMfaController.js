const crypto = require('node:crypto');
const QRCode = require('qrcode');
const pool = require('../config/database');
const mfa = require('../utils/adminMfa');
const { logAudit } = require('../utils/auditLog');

const setupPurpose = 'instalapro:admin-setup:v1';
const credentialPurpose = (id) => `instalapro:admin-credential:v1:${id}`;
const canEnroll = (req, cfg) => Boolean(cfg.key && !req.adminMfa.enabled
  && cfg.enrollId === String(req.userId) && /^[a-f0-9]{64}$/.test(cfg.enrollHash));
const failCode = (res) => res.status(400).json({ error: 'Código inválido, expirado ou já utilizado. Confira o código e tente novamente.' });

function guard(req, res, next) {
  res.setHeader('Cache-Control', 'no-store');
  if (!req.adminMfa) return res.status(403).json({ error: 'Acesso restrito à administração.' });
  return next();
}

function browserOnly(req, res, next) {
  if (!req.adminMfa.sessionHash) {
    return res.status(403).json({ error: 'Abra o site oficial no navegador para acessar o ADM com segurança.', code: 'ADMIN_MFA_BROWSER_REQUIRED' });
  }
  return next();
}

function openAdminSession(req, res, key) {
  res.cookie(mfa.COOKIE, mfa.issueProof(key, req.userId, req.adminMfa.sessionHash), {
    ...mfa.cookieOptions(), maxAge: mfa.TTL * 1000,
  });
  return Date.now() + mfa.TTL * 1000;
}

function status(req, res) {
  const cfg = mfa.config();
  return res.json({
    enabled: req.adminMfa.enabled, required: req.adminMfa.required, verifiedUntil: req.adminMfa.expiresAt,
    canEnroll: Boolean(req.adminMfa.sessionHash && canEnroll(req, cfg)),
    browserRequired: req.adminMfa.required && !req.adminMfa.sessionHash, ready: Boolean(cfg.key),
  });
}

async function start(req, res) {
  const cfg = mfa.config();
  const invite = typeof req.body?.invite === 'string' ? req.body.invite.trim() : '';
  if (!canEnroll(req, cfg) || !/^[A-Za-z0-9_-]{32,96}$/.test(invite)
      || !mfa.equal(mfa.digest(invite), cfg.enrollHash)) {
    return res.status(403).json({ error: 'Código de ativação inválido ou não habilitado para esta conta.' });
  }
  try {
    const seed = crypto.randomBytes(20);
    const secret = mfa.encodeBase32(seed);
    const label = encodeURIComponent(`InstalarPro ADM:${req.userId}`);
    const uri = `otpauth://totp/${label}?secret=${secret}&issuer=InstalarPro%20ADM&algorithm=SHA1&digits=6&period=30`;
    const qr = await QRCode.toDataURL(uri, { width: 220, margin: 3 });
    const setup = mfa.seal({
      user: req.userId, session: req.adminMfa.sessionHash, expiresAt: Date.now() + 10 * 60 * 1000,
      inviteHash: cfg.enrollHash, seed: seed.toString('base64url'),
    }, cfg.key, setupPurpose);
    return res.json({ setup, secret, qr });
  } catch {
    return res.status(503).json({ error: 'Não foi possível iniciar a ativação agora.' });
  }
}

async function confirm(req, res) {
  const cfg = mfa.config();
  if (!canEnroll(req, cfg)) return res.status(409).json({ error: 'A ativação não está disponível para esta conta.' });
  const setup = mfa.open(req.body?.setup, cfg.key, setupPurpose);
  if (!setup || setup.user !== req.userId || setup.session !== req.adminMfa.sessionHash
      || setup.inviteHash !== cfg.enrollHash || setup.expiresAt <= Date.now()) {
    return res.status(400).json({ error: 'A configuração expirou. Inicie a ativação novamente.', code: 'ADMIN_MFA_SETUP_EXPIRED' });
  }
  const counter = mfa.matchingCounter(Buffer.from(setup.seed, 'base64url'), req.body?.code);
  if (counter === null) return failCode(res);

  try {
    const recovery = Array.from({ length: 8 }, () => crypto.randomBytes(16).toString('base64url'));
    const secret = mfa.seal({ seed: setup.seed }, cfg.key, credentialPurpose(req.userId));
    const result = await pool.query(
      `WITH activated AS (
        UPDATE users SET admin_mfa_enabled = TRUE
        WHERE id = $1 AND is_admin AND deleted_at IS NULL AND NOT admin_mfa_enabled
        RETURNING id
      )
      INSERT INTO admin_mfa_credentials (user_id, encrypted_secret, last_counter, recovery_hashes)
      SELECT id, $2, $3, $4::text[] FROM activated RETURNING user_id`,
      [req.userId, secret, counter, recovery.map(mfa.digest)]
    );
    if (!result.rowCount) return res.status(409).json({ error: 'A autenticação já foi configurada ou não está disponível.' });
    await logAudit({ actorUserId: req.userId, action: 'auth.admin_mfa_enabled', req });
    return res.json({ recovery, verifiedUntil: openAdminSession(req, res, cfg.key) });
  } catch {
    return res.status(503).json({ error: 'Não foi possível confirmar a ativação. Atualize a página para conferir o status.' });
  }
}

async function verify(req, res) {
  const { key } = mfa.config();
  if (!key || !req.adminMfa.enabled) return res.status(503).json({ error: 'A verificação administrativa não está disponível.' });
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  try {
    let result;
    let usedRecovery = false;
    if (/^\d{6}$/.test(code)) {
      const { rows } = await pool.query('SELECT encrypted_secret FROM admin_mfa_credentials WHERE user_id = $1', [req.userId]);
      const record = mfa.open(rows[0]?.encrypted_secret, key, credentialPurpose(req.userId));
      if (!record) return res.status(503).json({ error: 'Não foi possível validar o autenticador agora.' });
      const counter = mfa.matchingCounter(Buffer.from(record.seed, 'base64url'), code);
      if (counter === null) return failCode(res);
      result = await pool.query(
        'UPDATE admin_mfa_credentials SET last_counter = $2 WHERE user_id = $1 AND last_counter < $2 AND encrypted_secret = $3',
        [req.userId, counter, rows[0].encrypted_secret]
      );
    } else if (/^[A-Za-z0-9_-]{22}$/.test(code)) {
      usedRecovery = true;
      result = await pool.query(
        'UPDATE admin_mfa_credentials SET recovery_hashes = array_remove(recovery_hashes, $2) WHERE user_id = $1 AND $2 = ANY(recovery_hashes)',
        [req.userId, mfa.digest(code)]
      );
    } else {
      return failCode(res);
    }
    if (!result.rowCount) return failCode(res);
    await logAudit({ actorUserId: req.userId, action: usedRecovery ? 'auth.admin_mfa_recovery_used' : 'auth.admin_mfa_verified', req });
    return res.json({ verifiedUntil: openAdminSession(req, res, key) });
  } catch {
    return res.status(503).json({ error: 'Não foi possível verificar o código agora.' });
  }
}

module.exports = { guard, browserOnly, status, start, confirm, verify };
