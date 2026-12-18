const crypto = require('crypto');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const pool = require('../config/database');
const { jwtSecret, jwtExpiresIn } = require('../config/auth');
const { logAudit } = require('../utils/auditLog');
const documents = require('../../shared/legalDocuments.json');
const { normalizeEmail } = require('../utils/adminAccess');
const emailService = require('../services/email');
const {
  isEmailEnabled,
  sendEmailVerificationEmail,
  sendPasswordResetEmail,
} = emailService;
const { clearCsrfCookie } = require('../middleware/csrfMiddleware');
const { clearChoices } = require('../utils/guestChoice');
const adminMfa = require('../utils/adminMfa');

const REGISTER_PLAN_PRICE = Number(process.env.SUBSCRIPTION_PRICE || 49.9);
const PASSWORD_RESET_EXPIRATION_MINUTES = Number(process.env.PASSWORD_RESET_EXPIRATION_MINUTES || 30);
const EMAIL_VERIFICATION_EXPIRATION_MINUTES = Number(process.env.EMAIL_VERIFICATION_EXPIRATION_MINUTES || 30);
const OAUTH_STATE_EXPIRES_IN = '10m';
const SESSION_COOKIE_NAME = 'instalapro_session';
const SESSION_COOKIE_MAX_AGE_MS = Number(process.env.SESSION_COOKIE_MAX_AGE_MS || 7 * 24 * 60 * 60 * 1000);
const OAUTH_ALLOWED_ROLES = new Set(['installer', 'client']);
const OAUTH_ALLOWED_PLATFORMS = new Set(['web', 'android', 'ios']);
const ANDROID_LEGACY_APP_LINK_ORIGIN = 'https://instalar-sigma.vercel.app';
const OFFICIAL_FRONTEND_ORIGINS = new Set(['https://instalarpro.com.br', 'https://www.instalarpro.com.br']);
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const OAUTH_REDIRECT_ERROR_CODES = new Set([
  'account_type_mismatch',
  'access_denied',
  'code_missing',
  'google_audience_invalid',
  'google_id_token_missing',
  'google_not_configured',
  'google_token_exchange_failed',
  'google_token_verify_failed',
  'invalid_provider',
  'oauth_email_missing',
  'oauth_email_unverified',
  'oauth_subject_missing',
  'oauth_state_expired',
  'oauth_state_invalid',
  'oauth_start_failed',
  'state_provider_mismatch',
]);

function signToken(user) {
  const id = typeof user === 'object' ? user.id : user;
  const authVersion = typeof user === 'object' ? Number(user.auth_version || 0) : 0;
  return jwt.sign({ id, v: authVersion }, jwtSecret, { expiresIn: jwtExpiresIn });
}

function setSessionCookie(res, token, remember = true) {
  clearChoices(res);
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    ...(remember ? { maxAge: SESSION_COOKIE_MAX_AGE_MS } : {}),
  });
}

function clearSessionCookie(res) {
  clearChoices(res);
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
  });
  res.clearCookie(adminMfa.COOKIE, adminMfa.cookieOptions());
}

function tokenHash(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function createRandomToken() {
  return crypto.randomBytes(32).toString('hex');
}

async function createEmailVerificationToken(db, userId) {
  const token = createRandomToken();
  await db.query(
    `UPDATE email_verification_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL`,
    [userId]
  );
  await db.query(
    `INSERT INTO email_verification_tokens (user_id, token_hash, expires_at)
     VALUES ($1, $2, NOW() + ($3::int * INTERVAL '1 minute'))`,
    [userId, tokenHash(token), EMAIL_VERIFICATION_EXPIRATION_MINUTES]
  );
  return token;
}

function buildEmailVerificationUrl(req, token) {
  return `${getFrontendBaseUrl(req)}/auth/confirmar-email?token=${encodeURIComponent(token)}`;
}

async function sendVerificationForUser(req, user, db = pool) {
  const token = await createEmailVerificationToken(db, user.id);
  const delivery = await sendEmailVerificationEmail({
    to: user.email,
    verificationUrl: buildEmailVerificationUrl(req, token),
    expiresInMinutes: EMAIL_VERIFICATION_EXPIRATION_MINUTES,
  });
  return delivery;
}

function isNativeMobilePlatform(value) {
  return ['android', 'ios'].includes(String(value || '').trim().toLowerCase());
}

function buildAuthPayload(user, { includeToken = false } = {}) {
  const token = signToken(user);
  return {
    token,
    body: {
      user: sanitizeUser(user),
      ...(includeToken ? { token } : {}),
    },
  };
}

function firstEnvValue(...names) {
  for (const name of names) {
    const value = String(process.env[name] || '').trim();
    if (value) {
      return value;
    }
  }

  return '';
}

function normalizeBaseUrl(rawUrl) {
  const value = String(rawUrl || '').split(',')[0].trim();

  if (!value) {
    return '';
  }

  try {
    const parsed = new URL(value);
    if (!['http:', 'https:'].includes(parsed.protocol)) return '';
    return parsed.toString().replace(/\/+$/, '');
  } catch (_error) {
    return '';
  }
}

function getDeploymentBaseUrl() {
  const deploymentHost = firstEnvValue('VERCEL_PROJECT_PRODUCTION_URL', 'VERCEL_URL');
  if (!deploymentHost) return '';
  return normalizeBaseUrl(deploymentHost.includes('://') ? deploymentHost : `https://${deploymentHost}`);
}

function normalizeUrlPathSlashes(rawUrl) {
  const value = String(rawUrl || '').trim();

  if (!value) {
    return '';
  }

  try {
    const url = new URL(value);
    url.pathname = url.pathname.replace(/\/{2,}/g, '/');
    return url.toString();
  } catch (_error) {
    return value.replace(/([^:])\/{2,}/g, '$1/');
  }
}

function isLocalHost(hostname) {
  return LOCAL_HOSTS.has(String(hostname || '').trim().toLowerCase());
}

function firstHeaderValue(value) {
  if (Array.isArray(value)) {
    return firstHeaderValue(value[0]);
  }

  return String(value || '').split(',')[0].trim();
}

function getRequestBaseUrl(req) {
  const forwardedProto = firstHeaderValue(req.get('x-forwarded-proto')).toLowerCase();
  const protocol = ['http', 'https'].includes(forwardedProto) ? forwardedProto : req.protocol;
  const host = firstHeaderValue(req.get('x-forwarded-host')) || firstHeaderValue(req.get('host'));
  const requestBaseUrl = normalizeBaseUrl(`${protocol}://${host}`);

  if (process.env.NODE_ENV !== 'production') {
    return requestBaseUrl;
  }

  const trustedBaseUrl = normalizeBaseUrl(
    firstEnvValue('FRONTEND_URL', 'APP_URL', 'BACKEND_URL')
  ) || getDeploymentBaseUrl();

  if (!trustedBaseUrl) {
    throw new Error('public_url_not_configured');
  }

  try {
    return new URL(requestBaseUrl).host === new URL(trustedBaseUrl).host
      ? requestBaseUrl
      : trustedBaseUrl;
  } catch (_error) {
    return trustedBaseUrl;
  }
}

function shouldUseConfiguredPublicUrl(configuredUrl, req) {
  try {
    const configured = new URL(configuredUrl);
    const request = new URL(getRequestBaseUrl(req));

    return !(isLocalHost(configured.hostname) && !isLocalHost(request.hostname));
  } catch (_error) {
    return true;
  }
}

function getBackendBaseUrl(req) {
  const configured = normalizeBaseUrl(process.env.APP_URL || process.env.BACKEND_URL);

  if (configured && shouldUseConfiguredPublicUrl(configured, req)) {
    return configured;
  }

  return getRequestBaseUrl(req);
}

function getFrontendBaseUrl(req) {
  const configured = normalizeBaseUrl(process.env.FRONTEND_URL || process.env.APP_URL);

  if (configured && shouldUseConfiguredPublicUrl(configured, req)) {
    return configured;
  }

  return getRequestBaseUrl(req);
}

function getOAuthCallbackUrl(req, provider) {
  const providerKey = String(provider || '').toUpperCase();
  const configured = firstEnvValue(
    `${providerKey}_OAUTH_CALLBACK_URL`,
    `${providerKey}_CALLBACK_URL`,
    'GOOGLE_REDIRECT_URI'
  );

  if (configured && shouldUseConfiguredPublicUrl(configured, req)) {
    return normalizeUrlPathSlashes(configured);
  }

  return `${getBackendBaseUrl(req)}/api/auth/oauth/${provider}/callback`;
}

function normalizeOAuthRole(value) {
  const role = String(value || '').trim().toLowerCase();
  return OAUTH_ALLOWED_ROLES.has(role) ? role : 'installer';
}

function normalizeOAuthPlatform(value) {
  const platform = String(value || '').trim().toLowerCase();
  return OAUTH_ALLOWED_PLATFORMS.has(platform) ? platform : 'web';
}

function normalizeAccountType(value) {
  const accountType = String(value || '').trim().toLowerCase();
  return OAUTH_ALLOWED_ROLES.has(accountType) ? accountType : '';
}

function getUserAccountType(user) {
  return normalizeAccountType(user?.account_type) || 'installer';
}

function getDefaultNextPath(role) {
  return role === 'client' ? '/cliente' : '/dashboard';
}

function sanitizeNextPath(value, role = 'installer') {
  const fallback = getDefaultNextPath(role);
  const nextPath = String(value || '').trim();

  if (
    !nextPath ||
    !nextPath.startsWith('/') ||
    nextPath.startsWith('//') ||
    nextPath.includes('\\') ||
    /[\u0000-\u001f\u007f]/.test(nextPath)
  ) {
    return fallback;
  }

  return nextPath;
}

function redirectOAuthResult(req, res, { token, next, role, platform, error, passwordRevoked = false }) {
  const frontendUrl = getFrontendBaseUrl(req);
  const targetPlatform = normalizeOAuthPlatform(platform);
  const isNativeMobile = isNativeMobilePlatform(targetPlatform);
  // This is the return to the app, not the Google callback. Android 1.0.36
  // and older builds already in use only register the legacy HTTPS App Link.
  const mobileReturnOrigin = targetPlatform === 'android' && OFFICIAL_FRONTEND_ORIGINS.has(frontendUrl)
    ? ANDROID_LEGACY_APP_LINK_ORIGIN
    : frontendUrl;
  const mobileCallbackUrl = `${mobileReturnOrigin}/auth/mobile/callback`;

  if (token) {
    if (!isNativeMobile) {
      setSessionCookie(res, token);
      const query = new URLSearchParams({ next: sanitizeNextPath(next, role) });
      if (passwordRevoked) query.set('password_revoked', '1');
      return res.redirect(`${frontendUrl}/auth/social/callback?${query.toString()}`);
    }

    const hash = new URLSearchParams({
      token,
      next: sanitizeNextPath(next, role),
      platform: targetPlatform,
    });
    if (passwordRevoked) hash.set('password_revoked', '1');

    return res.redirect(`${mobileCallbackUrl}#${hash.toString()}`);
  }

  if (isNativeMobile) {
    const hash = new URLSearchParams({
      oauth_error: error || 'oauth_failed',
      platform: targetPlatform,
    });

    return res.redirect(`${mobileCallbackUrl}#${hash.toString()}`);
  }

  const loginPath = role === 'client' ? '/cliente/entrar' : '/instalador/entrar';
  const query = new URLSearchParams({
    oauth_error: error || 'oauth_failed',
  });

  return res.redirect(`${frontendUrl}${loginPath}?${query.toString()}`);
}

function getOAuthRedirectErrorCode(error) {
  const code = String(error?.message || error || '').trim();

  if (OAUTH_REDIRECT_ERROR_CODES.has(code)) {
    return code;
  }

  if (code === 'jwt expired') {
    return 'oauth_state_expired';
  }

  if (code.includes('jwt') || code.includes('invalid signature')) {
    return 'oauth_state_invalid';
  }

  return 'oauth_failed';
}

function normalizeProvider(provider) {
  const value = String(provider || '').trim().toLowerCase();
  return value === 'google' ? value : '';
}

function signOAuthState(payload) {
  return jwt.sign(payload, jwtSecret, { expiresIn: OAUTH_STATE_EXPIRES_IN });
}

function verifyOAuthState(state) {
  return jwt.verify(String(state || ''), jwtSecret);
}

function parseBoolean(value) {
  return value === true || value === 'true' || value === '1';
}

function hasGoogleConfig() {
  return Boolean(firstEnvValue('GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_CLIENT_ID') && firstEnvValue('GOOGLE_OAUTH_CLIENT_SECRET', 'GOOGLE_CLIENT_SECRET'));
}

function sanitizeUser(user) {
  if (!user) {
    return null;
  }

  return {
    id: user.id,
    account_type: getUserAccountType(user),
    name: user.name,
    email: user.email,
    phone: user.phone,
    business_name: user.business_name,
    logo: user.logo,
    city: user.city,
    state: user.state,
    service_region: user.service_region,
    public_profile: user.public_profile,
    installation_days: user.installation_days || [],
    default_price_per_roll: user.default_price_per_roll,
    default_removal_price: user.default_removal_price,
    is_admin: Boolean(user.is_admin),
    email_verified: Boolean(user.email_verified_at),
  };
}

async function fetchSanitizedUserById(userId) {
  const { rows } = await pool.query(
    `
      SELECT
        id,
        COALESCE(account_type, 'installer') AS account_type,
        name,
        email,
        phone,
        business_name,
        logo,
        city,
        state,
        service_region,
        public_profile,
        COALESCE(installation_days, ARRAY[]::TEXT[]) AS installation_days,
        default_price_per_roll,
        default_removal_price,
        is_admin,
        email_verified_at,
        auth_version
      FROM users
      WHERE id = $1
      LIMIT 1
    `,
    [userId]
  );

  return rows[0] || null;
}

async function ensureUserSubscription(userId) {
  await pool.query(
    `
      INSERT INTO subscriptions (user_id, plan, status, expires_at)
      SELECT $1, 'free', 'active', NULL
      WHERE NOT EXISTS (
        SELECT 1
        FROM subscriptions
        WHERE user_id = $1
      )
    `,
    [userId]
  );
}

async function findOrCreateOAuthUser(profile, provider, role, req) {
  const normalizedEmail = normalizeEmail(profile.email);

  if (!normalizedEmail) {
    throw new Error('oauth_email_missing');
  }

  if (profile.emailVerified === false) {
    throw new Error('oauth_email_unverified');
  }

  const providerSubject = String(profile.providerId || '').trim();

  if (!providerSubject) {
    throw new Error('oauth_subject_missing');
  }

  const accountType = normalizeOAuthRole(role);
  const existingUserResult = await pool.query(
    `
      SELECT *
      FROM users
      WHERE account_type = $1
        AND deleted_at IS NULL
        AND (
          (auth_provider = $2 AND auth_provider_id = $3)
          OR LOWER(email) = LOWER($4)
        )
      ORDER BY CASE WHEN auth_provider = $2 AND auth_provider_id = $3 THEN 0 ELSE 1 END
      LIMIT 1
    `,
    [accountType, provider, providerSubject, normalizedEmail]
  );
  let user = existingUserResult.rows[0];
  let passwordRevoked = false;
  if (user) {
    if (!user.email_verified_at) {
      // A conta foi criada por senha e o e-mail nunca foi confirmado: quem
      // definiu essa senha pode não ser o dono do e-mail. Ao vincular o Google
      // (que comprova o e-mail), a senha antiga deixa de valer e as sessões
      // abertas são revogadas. O dono pode criar senha nova por "Esqueci a senha".
      const unusablePassword = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10);
      const revoked = await pool.query(
        `
          UPDATE users
          SET password = $2, auth_version = auth_version + 1, updated_at = NOW()
          WHERE id = $1 AND email_verified_at IS NULL
        `,
        [user.id, unusablePassword]
      );
      if (revoked.rowCount) {
        passwordRevoked = true;
        await logAudit({
          actorUserId: user.id,
          action: 'auth.oauth_link_revoked_unverified_password',
          entityType: 'user',
          entityId: user.id,
          metadata: { provider },
          req,
        });
      }
    }

    const updatedUser = await pool.query(
      `
        UPDATE users
        SET
          auth_provider = $2,
          auth_provider_id = $3,
          email_verified_at = COALESCE(email_verified_at, NOW()),
          last_login_at = NOW(),
          account_type = $4::VARCHAR(20),
          public_profile = CASE WHEN $4::VARCHAR(20) = 'client' THEN FALSE ELSE public_profile END,
          updated_at = NOW()
        WHERE id = $1
        RETURNING *
      `,
      [user.id, provider, providerSubject, accountType]
    );
    user = updatedUser.rows[0] || user;
  } else {
    const generatedPassword = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10);
    const displayName = String(profile.name || normalizedEmail.split('@')[0] || 'Usuário').trim().slice(0, 100);

    const createdUser = await pool.query(
      `
        INSERT INTO users (
          name,
          email,
          password,
          account_type,
          auth_provider,
          auth_provider_id,
          email_verified_at,
          last_login_at,
          public_profile
        )
        VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW(), $7)
        RETURNING *
      `,
      [displayName, normalizedEmail, generatedPassword, accountType, provider, providerSubject, false]
    );
    user = createdUser.rows[0];
  }

  if (getUserAccountType(user) === 'installer') {
    await ensureUserSubscription(user.id);
  }

  await logAudit({
    actorUserId: user.id,
    action: 'auth.oauth_login_success',
    entityType: 'user',
    entityId: user.id,
    metadata: {
      email: user.email,
      provider,
      role: accountType,
    },
    req,
  });

  if (passwordRevoked) {
    // Sem este aviso a conta legítima que nunca confirmou o e-mail só
    // descobriria a senha desativada pelo "Credenciais inválidas".
    await emailService.sendPasswordRevokedNoticeEmail({
      to: user.email,
      provider,
      recoveryUrl: buildPasswordRecoveryPageUrl(req, accountType),
    }).catch(() => null);
  }

  return { user: await fetchSanitizedUserById(user.id), passwordRevoked };
}

function buildPasswordRecoveryPageUrl(req, accountType = 'installer') {
  const route = accountType === 'client' ? '/cliente/recuperar-senha' : '/instalador/recuperar-senha';
  return `${getFrontendBaseUrl(req)}${route}`;
}

function buildPasswordResetToken() {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  return { token, tokenHash };
}

// O token de redefinição só volta na resposta em teste automatizado declarado
// de forma explícita. NODE_ENV=test sozinho não basta (um servidor de homologação
// configurado assim viraria tomada de conta), e nunca dentro da Vercel ou do Render.
function shouldExposeResetTokenForTests() {
  return process.env.NODE_ENV === 'test'
    && process.env.EXPOSE_PASSWORD_RESET_TOKEN_FOR_TESTS === 'true'
    && !process.env.VERCEL
    && !process.env.RENDER;
}

function buildPasswordResetUrl(req, token, accountType = 'installer') {
  const frontendUrl = getFrontendBaseUrl(req);
  const query = new URLSearchParams({ token });
  const route = accountType === 'client' ? '/cliente/recuperar-senha' : '/instalador/recuperar-senha';
  return `${frontendUrl}${route}?${query.toString()}`;
}

exports.getCapabilities = (_req, res) => {
  return res.json({
    password_reset: isEmailEnabled() || process.env.NODE_ENV !== 'production',
    oauth: {
      google: hasGoogleConfig(),
    },
  });
};

async function registerPasswordAccount(req, res, accountType) {
  let db;

  try {
    db = await pool.connect();
    const { name, email, password, phone, business_name } = req.body;
    const normalizedEmail = normalizeEmail(email);
    const normalizedName = String(name || '').trim();
    const normalizedPhone = String(phone || '').replace(/[^\d+]/g, '').slice(0, 30);

    if (!normalizedName || !normalizedEmail || !password) {
      return res.status(400).json({ error: 'Nome, e-mail e senha são obrigatórios.' });
    }

    if (String(password).length < 10 || !/[A-Za-z]/.test(String(password)) || !/\d/.test(String(password))) {
      return res.status(400).json({ error: 'A senha precisa ter pelo menos 10 caracteres, com letras e números.' });
    }

    if (accountType === 'client' && normalizedPhone.replace(/\D/g, '').length < 10) {
      return res.status(400).json({ error: 'Informe um WhatsApp válido para acompanhar seus pedidos.' });
    }

    // Previously distributed native builds do not send this field. Never
    // record their missing consent as acceptance; their UGC gate still applies.
    const acceptance = req.body.legal_acceptance;
    const legacyApp = acceptance === undefined && isNativeMobilePlatform(req.body.platform);
    if (!legacyApp && (acceptance?.terms !== documents.terms.version || acceptance?.privacy !== documents.privacy.version)) {
      return res.status(409).json({ code: 'ACCOUNT_TERMS_REQUIRED',
        error: 'Leia e aceite os termos atuais. Se já aceitou, atualize a página e tente novamente.' });
    }

    await db.query('BEGIN');
    const existingUser = await db.query(
      'SELECT id FROM users WHERE LOWER(email) = LOWER($1) AND account_type = $2',
      [normalizedEmail, accountType]
    );

    if (existingUser.rowCount > 0) {
      await db.query('ROLLBACK');
      db.release();
      db = null;
      await logAudit({
        actorUserId: null,
        action: 'auth.register_denied_duplicate_email',
        entityType: 'user',
        entityId: normalizedEmail,
        metadata: { email: normalizedEmail, accountType },
        req,
      });
      return res.status(409).json({ error: 'E-mail já cadastrado para este tipo de conta.' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const { rows } = await db.query(
      `
        INSERT INTO users (name, email, password, phone, business_name, account_type)
        VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING
          id,
          account_type,
          name,
          email,
          phone,
          business_name,
          logo,
          city,
          state,
          service_region,
          public_profile,
          COALESCE(installation_days, ARRAY[]::TEXT[]) AS installation_days,
          default_price_per_roll,
          default_removal_price,
          is_admin,
          auth_version
      `,
      [
        normalizedName,
        normalizedEmail,
        passwordHash,
        normalizedPhone || null,
        accountType === 'installer' ? business_name || null : null,
        accountType,
      ]
    );
    const user = rows[0];
    let verificationToken = '';

    if (accountType === 'installer') {
      await db.query(
        `
          INSERT INTO subscriptions (user_id, plan, status, expires_at)
          VALUES ($1, 'free', 'active', NULL)
        `,
        [user.id]
      );
    }

    if (!legacyApp) {
      await db.query(`INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
        VALUES ($1, 'auth.terms_accepted', 'user', $2, $3::jsonb)`, [user.id, String(user.id), JSON.stringify({
        terms: documents.terms.version, privacy: documents.privacy.version,
        source: 'password_registration', accountType,
      })]);
    }
    verificationToken = await createEmailVerificationToken(db, user.id);

    await db.query('COMMIT');
    db.release();
    db = null;
    await logAudit({
      actorUserId: user.id,
      action: 'auth.register_success',
      entityType: 'user',
      entityId: user.id,
      metadata: { email: user.email, accountType, isAdmin: Boolean(user.is_admin) },
      req,
    });

    const nativeMobile = isNativeMobilePlatform(req.body?.platform);
    const payload = buildAuthPayload(user, { includeToken: nativeMobile });

    const verificationDelivery = await sendEmailVerificationEmail({
      to: user.email,
      verificationUrl: buildEmailVerificationUrl(req, verificationToken),
      expiresInMinutes: EMAIL_VERIFICATION_EXPIRATION_MINUTES,
    }).catch(() => ({ sent: false, failed: true }));

    payload.body.email_verification = {
      required: true,
      delivery: verificationDelivery.sent ? 'sent' : verificationDelivery.queued ? 'queued' : verificationDelivery.failed ? 'failed' : 'pending_configuration',
    };

    if (accountType === 'installer') {
      payload.body.onboarding = {
        subscription_price: REGISTER_PLAN_PRICE,
        currency: 'BRL',
        period: 'mensal',
        free_plan: true,
      };
    }

    if (!nativeMobile) {
      setSessionCookie(res, payload.token, true);
    }
    return res.status(201).json(payload.body);
  } catch (error) {
    await db?.query('ROLLBACK').catch(() => null);
    if (error.code === '23505') {
      return res.status(409).json({ error: 'E-mail já cadastrado para este tipo de conta.' });
    }
    return res.status(500).json({ error: 'Erro ao registrar usuário.' });
  } finally {
    db?.release();
  }
}

exports.register = (req, res) => registerPasswordAccount(req, res, 'installer');
exports.registerClient = (req, res) => registerPasswordAccount(req, res, 'client');

function isDatabaseUnavailable(error) {
  const code = String(error?.code || '');
  return /^(?:08[A-Z0-9]{3}|57P0[123]|53300|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN)$/.test(code)
    || /^(?:connection terminated (?:unexpectedly|due to connection timeout)|timeout exceeded when trying to connect)$/i.test(error?.message || '');
}

exports.login = async (req, res) => {
  try {
    const { email, password } = req.body;
    const expectedAccountType = normalizeAccountType(req.body?.account_type || req.body?.role);
    const requestedAccountType = expectedAccountType || 'installer';
    const normalizedEmail = normalizeEmail(email);
    const { rows } = await pool.query(
      'SELECT * FROM users WHERE LOWER(email) = LOWER($1) AND account_type = $2 AND deleted_at IS NULL',
      [normalizedEmail, requestedAccountType]
    );
    let user = rows[0];

    if (!user) {
      const alternateAccount = await pool.query(
        'SELECT account_type FROM users WHERE LOWER(email) = LOWER($1) AND deleted_at IS NULL LIMIT 1',
        [normalizedEmail]
      );
      const alternateType = alternateAccount.rows[0]?.account_type;

      await logAudit({
        actorUserId: null,
        action: 'auth.login_failed_user_not_found',
        entityType: 'user',
        entityId: normalizedEmail,
        metadata: { email: normalizedEmail },
        req,
      });
      if (alternateType && alternateType !== requestedAccountType) {
        return res.status(401).json({
          error: alternateType === 'client'
            ? 'Esta conta é de cliente. Use a entrada de clientes.'
            : 'Esta conta é de instalador. Use a entrada de instaladores.',
          code: 'ACCOUNT_TYPE_MISMATCH',
          suggested_portal: alternateType === 'client' ? '/cliente/entrar' : '/instalador/entrar',
        });
      }

      return res.status(401).json({ error: 'Credenciais inválidas.' });
    }

    const validPassword = await bcrypt.compare(password || '', user.password);

    if (!validPassword) {
      await logAudit({
        actorUserId: user.id,
        action: 'auth.login_failed_invalid_password',
        entityType: 'user',
        entityId: user.id,
        metadata: { email: user.email },
        req,
      });
      return res.status(401).json({ error: 'Credenciais inválidas.' });
    }

    await logAudit({
      actorUserId: user.id,
      action: 'auth.login_success',
      entityType: 'user',
      entityId: user.id,
      metadata: { email: user.email },
      req,
    });

    const nativeMobile = isNativeMobilePlatform(req.body?.platform);
    const payload = buildAuthPayload(user, { includeToken: nativeMobile });
    if (!nativeMobile) {
      setSessionCookie(res, payload.token, req.body?.remember !== false);
    }
    return res.json(payload.body);
  } catch (error) {
    if (isDatabaseUnavailable(error)) {
      return res.status(503).json({
        error: 'O serviço de login está temporariamente indisponível. Tente novamente em instantes.',
        code: 'AUTH_SERVICE_UNAVAILABLE',
      });
    }
    return res.status(500).json({ error: 'Erro ao fazer login.' });
  }
};

exports.startOAuth = async (req, res) => {
  const provider = normalizeProvider(req.params.provider);
  const role = normalizeOAuthRole(req.query.role);
  const next = sanitizeNextPath(req.query.next, role);
  const platform = normalizeOAuthPlatform(req.query.platform);

  try {
    if (!provider) {
      return redirectOAuthResult(req, res, { role, platform, error: 'invalid_provider' });
    }

    const state = signOAuthState({ provider, role, next, platform });
    const redirectUri = getOAuthCallbackUrl(req, provider);

    if (!hasGoogleConfig()) {
      return redirectOAuthResult(req, res, { role, platform, error: 'google_not_configured' });
    }

    const authorizationParams = new URLSearchParams({
      client_id: firstEnvValue('GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_CLIENT_ID'),
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile',
      prompt: 'select_account',
      access_type: 'offline',
      include_granted_scopes: 'true',
      state,
    });

    return res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${authorizationParams.toString()}`);
  } catch (_error) {
    return redirectOAuthResult(req, res, { role, next, platform, error: 'oauth_start_failed' });
  }
};

async function exchangeGoogleCode(req, code) {
  const redirectUri = getOAuthCallbackUrl(req, 'google');
  const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      client_id: firstEnvValue('GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_CLIENT_ID'),
      client_secret: firstEnvValue('GOOGLE_OAUTH_CLIENT_SECRET', 'GOOGLE_CLIENT_SECRET'),
      code,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
    }),
  });

  if (!tokenResponse.ok) {
    const details = await tokenResponse.text().catch(() => '');
    console.error('Google OAuth token exchange failed', {
      status: tokenResponse.status,
      redirectUri,
      details: details.slice(0, 500),
    });
    throw new Error('google_token_exchange_failed');
  }

  const tokenData = await tokenResponse.json();

  if (!tokenData.id_token) {
    throw new Error('google_id_token_missing');
  }

  const profileResponse = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(tokenData.id_token)}`);

  if (!profileResponse.ok) {
    throw new Error('google_token_verify_failed');
  }

  const profile = await profileResponse.json();
  const clientId = firstEnvValue('GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_CLIENT_ID');

  if (profile.aud !== clientId) {
    throw new Error('google_audience_invalid');
  }

  return {
    providerId: profile.sub,
    email: profile.email,
    emailVerified: parseBoolean(profile.email_verified),
    name: profile.name,
  };
}

exports.handleOAuthCallback = async (req, res) => {
  let role = 'installer';
  let next = getDefaultNextPath(role);
  let platform = 'web';

  try {
    const provider = normalizeProvider(req.params.provider);

    if (!provider) {
      return redirectOAuthResult(req, res, { role, next, platform, error: 'invalid_provider' });
    }

    const state = verifyOAuthState(req.body?.state || req.query?.state);
    role = normalizeOAuthRole(state.role);
    next = sanitizeNextPath(state.next, role);
    platform = normalizeOAuthPlatform(state.platform);

    const error = req.body?.error || req.query?.error;

    if (error) {
      return redirectOAuthResult(req, res, { role, next, platform, error: String(error) });
    }

    if (state.provider !== provider) {
      return redirectOAuthResult(req, res, {
        role,
        next,
        platform,
        error: 'state_provider_mismatch',
      });
    }

    const code = String(req.body?.code || req.query?.code || '').trim();

    if (!code) {
      return redirectOAuthResult(req, res, { role, next, platform, error: 'code_missing' });
    }

    const oauthProfile = await exchangeGoogleCode(req, code);

    const { user, passwordRevoked } = await findOrCreateOAuthUser(oauthProfile, provider, role, req);

    return redirectOAuthResult(req, res, {
      token: signToken(user),
      role,
      next,
      platform,
      passwordRevoked,
    });
  } catch (error) {
    const redirectError = getOAuthRedirectErrorCode(error);

    console.error('OAuth login failed', {
      error: error.message,
      redirectError,
      role,
    });

    await logAudit({
      actorUserId: null,
      action: 'auth.oauth_login_failed',
      entityType: 'auth',
      entityId: null,
      metadata: {
        error: error.message,
      },
      req,
    }).catch(() => null);

    return redirectOAuthResult(req, res, { role, next, platform, error: redirectError });
  }
};

exports.getSession = async (req, res) => {
  try {
    const user = await fetchSanitizedUserById(req.userId);
    if (!user) return res.status(404).json({ error: 'Usuário não encontrado.' });
    return res.json({ user: sanitizeUser(user) });
  } catch (_error) {
    return res.status(500).json({ error: 'Não foi possível carregar a sessão.' });
  }
};

exports.logout = (_req, res) => {
  clearSessionCookie(res);
  clearCsrfCookie(res);
  return res.json({ success: true });
};

exports.resendEmailVerification = async (req, res) => {
  try {
    if (process.env.NODE_ENV === 'production' && !isEmailEnabled()) {
      return res.status(503).json({
        error: 'O envio de confirmação por e-mail ainda não está configurado.',
        code: 'EMAIL_NOT_CONFIGURED',
      });
    }

    const userResult = await pool.query(
      'SELECT id, email, email_verified_at FROM users WHERE id = $1 AND deleted_at IS NULL LIMIT 1',
      [req.userId]
    );
    const user = userResult.rows[0];
    if (!user) return res.status(404).json({ error: 'Usuário não encontrado.' });
    if (user.email_verified_at) return res.json({ success: true, already_verified: true });

    const delivery = await sendVerificationForUser(req, user);
    await logAudit({
      actorUserId: user.id,
      action: 'auth.email_verification_resent',
      entityType: 'user',
      entityId: user.id,
      req,
    });
    return res.json({
      success: true,
      delivery: delivery.sent ? 'sent' : delivery.queued ? 'queued' : 'pending_configuration',
    });
  } catch (_error) {
    return res.status(500).json({ error: 'Não foi possível reenviar a confirmação agora.' });
  }
};

exports.verifyEmail = async (req, res) => {
  if (!req.userId || !Number.isSafeInteger(req.authVersion)) {
    return res.status(401).json({ error: 'Entre na sua conta para confirmar o e-mail.', code: 'AUTH_TOKEN_MISSING' });
  }

  let db;
  try {
    const token = String(req.body?.token || req.query?.token || '').trim();
    if (token.length < 32) return res.status(400).json({ error: 'Link de confirmação inválido.' });

    db = await pool.connect();
    await db.query('BEGIN');
    const result = await db.query(
      `SELECT evt.id, evt.user_id
       FROM email_verification_tokens evt
       WHERE evt.token_hash = $1
         AND evt.user_id = $2
         AND evt.used_at IS NULL
         AND evt.expires_at > NOW()
       FOR UPDATE`,
      [tokenHash(token), req.userId]
    );
    const verification = result.rows[0];
    if (!verification) {
      await db.query('ROLLBACK');
      return res.status(400).json({ error: 'O link não está disponível para esta conta. Entre na conta em que se cadastrou ou solicite um novo link.' });
    }

    const updated = await db.query(
      `UPDATE users SET email_verified_at = COALESCE(email_verified_at, NOW()), updated_at = NOW()
       WHERE id = $1 AND auth_version = $2 AND deleted_at IS NULL`,
      [verification.user_id, req.authVersion]
    );
    if (!updated.rowCount) {
      await db.query('ROLLBACK');
      return res.status(401).json({ error: 'Sua sessão expirou. Entre novamente para confirmar o e-mail.', code: 'AUTH_SESSION_REVOKED' });
    }

    await db.query('UPDATE email_verification_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL', [verification.user_id]);
    await db.query('COMMIT');
    db.release();
    db = null;
    await logAudit({
      actorUserId: verification.user_id,
      action: 'auth.email_verified',
      entityType: 'user',
      entityId: verification.user_id,
      req,
    });
    return res.json({ success: true, message: 'E-mail confirmado com sucesso.' });
  } catch (_error) {
    await db?.query('ROLLBACK').catch(() => null);
    return res.status(500).json({ error: 'Não foi possível confirmar seu e-mail agora.' });
  } finally {
    db?.release();
  }
};

exports.forgotPassword = async (req, res) => {
  try {
    const normalizedEmail = normalizeEmail(req.body?.email);
    const requestedAccountType = normalizeAccountType(req.body?.account_type || req.body?.role) || 'installer';

    if (!normalizedEmail) {
      return res.status(400).json({ error: 'Informe um e-mail válido.' });
    }

    if (process.env.NODE_ENV === 'production' && !isEmailEnabled()) {
      return res.status(503).json({
        error: 'Recuperação por e-mail temporariamente indisponível.',
        code: 'EMAIL_NOT_CONFIGURED',
      });
    }

    const userResult = await pool.query(
      `
        SELECT id, email
        FROM users
        WHERE LOWER(email) = LOWER($1)
          AND account_type = $2
          AND deleted_at IS NULL
        LIMIT 1
      `,
      [normalizedEmail, requestedAccountType]
    );
    const user = userResult.rows[0];

    // Resposta genérica para não vazar existência de conta.
    const genericResponse = {
      success: true,
      message: 'Se o e-mail existir, você receberá instruções para redefinir a senha.',
    };

    if (!user) {
      await logAudit({
        actorUserId: null,
        action: 'auth.password_reset_requested_unknown_email',
        entityType: 'user',
        entityId: normalizedEmail,
        metadata: { email: normalizedEmail, accountType: requestedAccountType },
        req,
      });

      return res.json(genericResponse);
    }

    const { token, tokenHash } = buildPasswordResetToken();
    const expiresAt = new Date(Date.now() + PASSWORD_RESET_EXPIRATION_MINUTES * 60 * 1000);
    const db = await pool.connect();

    try {
      await db.query('BEGIN');
      await db.query('SELECT pg_advisory_xact_lock($1)', [Number(user.id)]);
      // Keep the last reset link usable and limit email resend per account,
      // not just per connection. The response remains generic in production.
      const recentReset = await db.query(
        `SELECT 1 FROM password_reset_tokens
         WHERE user_id = $1 AND used_at IS NULL AND expires_at > NOW()
           AND created_at > NOW() - INTERVAL '1 minute'
         LIMIT 1`,
        [user.id]
      );
      if (recentReset.rowCount) {
        await db.query('COMMIT');
        return res.json(genericResponse);
      }
      await db.query(
        `
          UPDATE password_reset_tokens
          SET used_at = NOW()
          WHERE user_id = $1 AND used_at IS NULL
        `,
        [user.id]
      );
      await db.query(
        `
          INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
          VALUES ($1, $2, $3)
        `,
        [user.id, tokenHash, expiresAt]
      );
      await db.query('COMMIT');
    } catch (error) {
      await db.query('ROLLBACK').catch(() => null);
      throw error;
    } finally {
      db.release();
    }

    await logAudit({
      actorUserId: user.id,
      action: 'auth.password_reset_requested',
      entityType: 'user',
      entityId: user.id,
      metadata: { email: user.email, accountType: requestedAccountType },
      req,
    });

    const resetUrl = buildPasswordResetUrl(req, token, requestedAccountType);
    const delivery = await sendPasswordResetEmail({
      to: user.email,
      resetUrl,
      expiresInMinutes: PASSWORD_RESET_EXPIRATION_MINUTES,
    }).catch(() => {
      console.error('Falha ao enviar e-mail de recuperação de senha.');
      return { sent: false, reason: 'send_failed' };
    });

    if (shouldExposeResetTokenForTests()) {
      return res.json({
        ...genericResponse,
        delivery,
        reset_token: token,
        reset_url: resetUrl,
        reset_expires_at: expiresAt.toISOString(),
      });
    }

    return res.json(genericResponse);
  } catch (_error) {
    return res.status(500).json({ error: 'Erro ao iniciar recuperação de senha.' });
  }
};

exports.resetPassword = async (req, res) => {
  let db;
  let transactionStarted = false;

  try {
    db = await pool.connect();
    const token = String(req.body?.token || '').trim();
    const nextPassword = String(req.body?.password || '');

    if (!token || !nextPassword) {
      return res.status(400).json({ error: 'Token e nova senha são obrigatórios.' });
    }

    if (nextPassword.length < 10 || !/[A-Za-z]/.test(nextPassword) || !/\d/.test(nextPassword)) {
      return res.status(400).json({ error: 'A nova senha precisa ter pelo menos 10 caracteres, com letras e números.' });
    }

    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    await db.query('BEGIN');
    transactionStarted = true;

    const resetTokenResult = await db.query(
      `
        SELECT id, user_id
        FROM password_reset_tokens
        WHERE token_hash = $1
          AND used_at IS NULL
          AND expires_at > NOW()
        LIMIT 1
        FOR UPDATE
      `,
      [tokenHash]
    );
    const resetTokenRow = resetTokenResult.rows[0];

    if (!resetTokenRow) {
      await db.query('ROLLBACK');
      transactionStarted = false;
      return res.status(400).json({ error: 'Token de redefinição inválido ou expirado.' });
    }

    const passwordHash = await bcrypt.hash(nextPassword, 10);

    // O token chegou pelo e-mail da conta: quem o usou controla o e-mail. Marcar
    // o e-mail como confirmado impede que o vínculo com o Google (que revoga a
    // senha de conta nunca confirmada) apague a senha que o dono acabou de criar.
    await db.query(
      `
        UPDATE users
        SET
          password = $1,
          auth_version = auth_version + 1,
          email_verified_at = COALESCE(email_verified_at, NOW()),
          updated_at = NOW()
        WHERE id = $2
      `,
      [passwordHash, resetTokenRow.user_id]
    );
    await db.query(
      `
        UPDATE password_reset_tokens
        SET used_at = NOW()
        WHERE id = $1
      `,
      [resetTokenRow.id]
    );
    await db.query(
      `
        UPDATE password_reset_tokens
        SET used_at = NOW()
        WHERE user_id = $1
          AND used_at IS NULL
      `,
      [resetTokenRow.user_id]
    );
    await db.query('COMMIT');
    transactionStarted = false;
    db.release();
    db = null;

    await logAudit({
      actorUserId: resetTokenRow.user_id,
      action: 'auth.password_reset_success',
      entityType: 'user',
      entityId: resetTokenRow.user_id,
      req,
    });

    return res.json({ success: true, message: 'Senha redefinida com sucesso.' });
  } catch (_error) {
    if (transactionStarted) {
      await db.query('ROLLBACK').catch(() => null);
    }
    return res.status(500).json({ error: 'Erro ao redefinir senha.' });
  } finally {
    db?.release();
  }
};
