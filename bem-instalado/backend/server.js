const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const helmet = require('helmet');
const compression = require('compression');

dotenv.config();

const pool = require('./config/database');
const runMigrations = require('./scripts/migrateDatabase');
require('./config/auth');

const authRoutes = require('./routes/authRoutes');
const userRoutes = require('./routes/userRoutes');
const clientRoutes = require('./routes/clientRoutes');
const budgetRoutes = require('./routes/budgetRoutes');
const productRoutes = require('./routes/productRoutes');
const subscriptionRoutes = require('./routes/subscriptionRoutes');
const scheduleRoutes = require('./routes/scheduleRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const paymentRoutes = require('./routes/paymentRoutes');
const publicRoutes = require('./routes/publicRoutes');
const adminRoutes = require('./routes/adminRoutes');
const supportRoutes = require('./routes/supportRoutes');
const opportunityRoutes = require('./routes/opportunityRoutes');
const operationsRoutes = require('./routes/operationsRoutes');
const moderationRoutes = require('./routes/moderationRoutes');
const { logApplicationError } = require('./utils/errorMonitoring');
const { redactDiagnostic, diagnosticRoute } = require('./utils/monitoringPrivacy');
const { requireCsrfForCookieSession } = require('./middleware/csrfMiddleware');
const { hasOperationsAccess } = require('./middleware/operationsMiddleware');
const { deliverySummary } = require('./services/outboundDelivery');

const app = express();
const isProduction = process.env.NODE_ENV === 'production';
const gitCommit = process.env.VERCEL_GIT_COMMIT_SHA || process.env.RENDER_GIT_COMMIT || process.env.GIT_COMMIT || null;
const gitBranch = process.env.VERCEL_GIT_COMMIT_REF || process.env.RENDER_GIT_BRANCH || process.env.GIT_BRANCH || null;

function normalizeOrigin(rawOrigin) {
  const value = String(rawOrigin || '').trim();

  if (!value) {
    return '';
  }

  try {
    const parsedOrigin = new URL(value);
    return `${parsedOrigin.protocol}//${parsedOrigin.host}`;
  } catch (_error) {
    return value.replace(/\/+$/, '');
  }
}

const configuredOrigins = Array.from(
  new Set(
    [process.env.FRONTEND_URL, process.env.APP_URL, process.env.MOBILE_APP_ORIGINS]
      .join(',')
      .split(',')
      .map((origin) => normalizeOrigin(origin))
      .filter(Boolean)
  )
);
const defaultDevOrigins = ['http://localhost:3000', 'http://127.0.0.1:3000'];
// WebView do Capacitor: Android (androidScheme https) e iOS (esquema próprio).
// O app roda em app.instalarpro.com.br (server.hostname do capacitor.config.json)
// para o widget Turnstile do site, que libera os subdomínios de instalarpro.com.br,
// valer no app sem liberar localhost. localhost fica para o APK 1.0.35 já instalado.
const capacitorOrigins = [
  'https://app.instalarpro.com.br',
  'capacitor://app.instalarpro.com.br',
  'https://localhost',
  'capacitor://localhost',
];
const allowedCorsOrigins = Array.from(
  new Set([
    ...configuredOrigins,
    ...capacitorOrigins,
    ...(!isProduction ? defaultDevOrigins : []),
  ])
);
const localHostnames = new Set(['localhost', '127.0.0.1', '::1']);

function isPrivateIPv4(hostname) {
  if (!hostname || !/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) {
    return false;
  }

  const parts = hostname.split('.').map((item) => Number(item));

  if (parts.some((item) => Number.isNaN(item) || item < 0 || item > 255)) {
    return false;
  }

  if (parts[0] === 10) return true;
  if (parts[0] === 192 && parts[1] === 168) return true;
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;

  return false;
}

function isTrustedDevOrigin(origin) {
  try {
    const parsedOrigin = new URL(origin);
    return localHostnames.has(parsedOrigin.hostname) || isPrivateIPv4(parsedOrigin.hostname);
  } catch (_error) {
    return false;
  }
}

function validateCorsOrigin(origin, callback) {
  if (!origin) {
    return callback(null, true);
  }

  const normalizedOrigin = normalizeOrigin(origin);

  if (allowedCorsOrigins.includes(normalizedOrigin)) {
    return callback(null, true);
  }

  if (!isProduction && isTrustedDevOrigin(origin)) {
    return callback(null, true);
  }

  if (allowedCorsOrigins.length === 0) {
    const error = new Error('CORS bloqueado: configure FRONTEND_URL com os domínios permitidos.');
    error.status = 403;
    return callback(error);
  }

  const error = new Error('Origem não permitida pelo CORS.');
  error.status = 403;
  return callback(error);
}

app.set('trust proxy', 1);

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        baseUri: ["'self'"],
        connectSrc: ["'self'", 'https://*.ingest.sentry.io', 'https://challenges.cloudflare.com'],
        frameSrc: ["'self'", 'https://challenges.cloudflare.com', 'https://www.openstreetmap.org'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        objectSrc: ["'none'"],
        scriptSrc: ["'self'", 'https://challenges.cloudflare.com'],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        upgradeInsecureRequests: [],
      },
    },
    crossOriginEmbedderPolicy: false,
  })
);
app.use(compression());
app.use('/api', (_req, res, next) => {
  // Only intentionally public endpoints opt into caching individually.
  res.set('Cache-Control', 'private, no-store');
  next();
});
app.use(
  cors({
    origin: validateCorsOrigin,
    credentials: true,
    exposedHeaders: ['X-Panel-Owner'],
  })
);
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: false, limit: '64kb' }));
app.use(requireCsrfForCookieSession);

app.get('/api/health', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    await pool.query('SELECT 1');
    const result = {
      ok: true,
      checked_at: new Date().toISOString(),
    };
    if (hasOperationsAccess(req)) {
      result.database = 'connected';
      result.service = 'bem-instalado-backend';
      result.mode = isProduction ? 'production' : 'development';
      result.gitCommit = gitCommit;
      result.gitBranch = gitBranch;
      result.deliveries = await deliverySummary();
    }
    res.json(result);
  } catch (_error) {
    res.status(503).json({ ok: false, checked_at: new Date().toISOString() });
  }
});

app.use('/api/public', publicRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/clients', clientRoutes);
app.use('/api/budgets', budgetRoutes);
app.use('/api/products', productRoutes);
app.use('/api/subscriptions', subscriptionRoutes);
app.use('/api/schedules', scheduleRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/opportunities', opportunityRoutes);
app.use('/api/operations', operationsRoutes);
app.use('/api/moderation', moderationRoutes);

app.use((error, req, res, _next) => {
  const candidate = Number(error.statusCode || error.status || 500);
  const statusCode = Number.isInteger(candidate) && candidate >= 400 && candidate <= 599 ? candidate : 500;
  if (statusCode >= 500) {
    console.error('Falha na API', { statusCode, route: diagnosticRoute(req), error: redactDiagnostic(error.message, 300) });
    void logApplicationError({ message: error.message, stack: error.stack, req, statusCode });
  }
  const messages = {
    400: 'Requisição inválida.',
    403: 'Origem não permitida.',
    413: 'O conteúdo enviado é grande demais.',
    415: 'Formato da requisição não aceito.',
  };
  res.status(statusCode).json({ error: messages[statusCode] || (statusCode < 500 ? 'Requisição inválida.' : 'Erro interno do servidor.') });
});

app.use((_req, res) => {
  res.status(404).json({ error: 'Rota não encontrada.' });
});

async function ensureRuntimeSchema() {
  const baseSchemaPath = path.join(__dirname, 'db', 'schema.sql');
  const baseSchema = fs.readFileSync(baseSchemaPath, 'utf8').replace(/^\uFEFF/, '');

  await pool.query(baseSchema);
  await runMigrations();
  return;

  const statements = [
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT FALSE',
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS account_type VARCHAR(20) DEFAULT 'installer'",
    "UPDATE users SET account_type = 'installer' WHERE account_type IS NULL OR account_type NOT IN ('installer', 'client')",
    "ALTER TABLE users ALTER COLUMN account_type SET DEFAULT 'installer'",
    'ALTER TABLE users ALTER COLUMN account_type SET NOT NULL',
    'ALTER TABLE users DROP CONSTRAINT IF EXISTS users_email_key',
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_provider VARCHAR(40)',
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_provider_id VARCHAR(180)',
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMP',
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMP',
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS installer_photo TEXT',
    "ALTER TABLE users ADD COLUMN IF NOT EXISTS installation_gallery JSONB NOT NULL DEFAULT '[]'::jsonb",
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS certificate_file TEXT',
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS certificate_name VARCHAR(180)',
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS certification_verified BOOLEAN NOT NULL DEFAULT FALSE',
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS public_profile BOOLEAN NOT NULL DEFAULT FALSE',
    'ALTER TABLE users ALTER COLUMN public_profile SET DEFAULT FALSE',
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS featured_installer BOOLEAN NOT NULL DEFAULT FALSE',
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS document_type VARCHAR(20)',
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS document_id VARCHAR(60)',
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS emergency_contact VARCHAR(140)',
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS emergency_phone VARCHAR(30)',
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS safety_notes TEXT',
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS accepts_service_contract BOOLEAN NOT NULL DEFAULT TRUE',
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS provides_warranty BOOLEAN NOT NULL DEFAULT TRUE',
    'ALTER TABLE users ADD COLUMN IF NOT EXISTS warranty_days INTEGER NOT NULL DEFAULT 90',
    "ALTER TABLE budgets ADD COLUMN IF NOT EXISTS pricing_mode VARCHAR(20) NOT NULL DEFAULT 'roll'",
    'ALTER TABLE budgets ADD COLUMN IF NOT EXISTS roll_area NUMERIC(10, 2) NOT NULL DEFAULT 4.5',
    'ALTER TABLE budgets ADD COLUMN IF NOT EXISTS price_per_roll NUMERIC(10, 2) DEFAULT 0',
    'ALTER TABLE budgets ADD COLUMN IF NOT EXISTS price_per_square_meter NUMERIC(10, 2) DEFAULT 0',
    'ALTER TABLE budgets ADD COLUMN IF NOT EXISTS installment_enabled BOOLEAN NOT NULL DEFAULT FALSE',
    'ALTER TABLE budgets ADD COLUMN IF NOT EXISTS installments_count INTEGER NOT NULL DEFAULT 1',
    'ALTER TABLE budgets ADD COLUMN IF NOT EXISTS interest_free_installments INTEGER NOT NULL DEFAULT 1',
    'ALTER TABLE budgets ADD COLUMN IF NOT EXISTS installment_interest_rate NUMERIC(5, 2) NOT NULL DEFAULT 0',
    "ALTER TABLE budgets ADD COLUMN IF NOT EXISTS payment_terms JSONB NOT NULL DEFAULT '[]'::jsonb",
    'ALTER TABLE environments ADD COLUMN IF NOT EXISTS price_per_square_meter NUMERIC(10, 2) DEFAULT 0',
    'ALTER TABLE environments ADD COLUMN IF NOT EXISTS removal_included BOOLEAN NOT NULL DEFAULT FALSE',
    'ALTER TABLE environments ADD COLUMN IF NOT EXISTS removal_price NUMERIC(10, 2) DEFAULT 0',
    'ALTER TABLE environments ADD COLUMN IF NOT EXISTS removal_total NUMERIC(10, 2) DEFAULT 0',
    'ALTER TABLE clients ADD COLUMN IF NOT EXISTS street VARCHAR(160)',
    'ALTER TABLE clients ADD COLUMN IF NOT EXISTS house_number VARCHAR(30)',
    'ALTER TABLE clients ADD COLUMN IF NOT EXISTS neighborhood VARCHAR(120)',
    'ALTER TABLE clients ADD COLUMN IF NOT EXISTS city VARCHAR(120)',
    'ALTER TABLE clients ADD COLUMN IF NOT EXISTS state VARCHAR(80)',
    'ALTER TABLE clients ADD COLUMN IF NOT EXISTS zip_code VARCHAR(20)',
    'ALTER TABLE clients ADD COLUMN IF NOT EXISTS address_reference TEXT',
    "ALTER TABLE clients ADD COLUMN IF NOT EXISTS client_type VARCHAR(20) NOT NULL DEFAULT 'person'",
    'ALTER TABLE clients ADD COLUMN IF NOT EXISTS document_id VARCHAR(30)',
    'ALTER TABLE clients ADD COLUMN IF NOT EXISTS whatsapp VARCHAR(30)',
    'ALTER TABLE clients ADD COLUMN IF NOT EXISTS contact_name VARCHAR(120)',
    'ALTER TABLE schedules ADD COLUMN IF NOT EXISTS service_street VARCHAR(160)',
    'ALTER TABLE schedules ADD COLUMN IF NOT EXISTS service_number VARCHAR(30)',
    'ALTER TABLE schedules ADD COLUMN IF NOT EXISTS service_neighborhood VARCHAR(120)',
    'ALTER TABLE schedules ADD COLUMN IF NOT EXISTS service_city VARCHAR(120)',
    'ALTER TABLE schedules ADD COLUMN IF NOT EXISTS service_state VARCHAR(80)',
    'ALTER TABLE schedules ADD COLUMN IF NOT EXISTS service_zip_code VARCHAR(20)',
    'ALTER TABLE schedules ADD COLUMN IF NOT EXISTS service_reference TEXT',
    'ALTER TABLE schedules ADD COLUMN IF NOT EXISTS service_full_address TEXT',
    'ALTER TABLE installer_reviews ADD COLUMN IF NOT EXISTS reviewer_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL',
    'ALTER TABLE installer_reviews ADD COLUMN IF NOT EXISTS reviewer_ip VARCHAR(64)',
    'ALTER TABLE installer_reviews ADD COLUMN IF NOT EXISTS reviewer_fingerprint VARCHAR(80)',
    `
      CREATE TABLE IF NOT EXISTS support_conversations (
        id SERIAL PRIMARY KEY,
        installer_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
        status VARCHAR(20) NOT NULL DEFAULT 'open',
        last_message_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `,
    `
      CREATE TABLE IF NOT EXISTS support_messages (
        id SERIAL PRIMARY KEY,
        conversation_id INTEGER NOT NULL REFERENCES support_conversations(id) ON DELETE CASCADE,
        sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        body TEXT NOT NULL,
        is_from_admin BOOLEAN NOT NULL DEFAULT FALSE,
        read_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `,
    `
      CREATE TABLE IF NOT EXISTS support_ideas (
        id SERIAL PRIMARY KEY,
        installer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title VARCHAR(160) NOT NULL,
        description TEXT NOT NULL,
        category VARCHAR(40) NOT NULL DEFAULT 'feature',
        status VARCHAR(20) NOT NULL DEFAULT 'new',
        admin_note TEXT,
        reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        reviewed_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `,
    `
      CREATE TABLE IF NOT EXISTS recommended_stores (
        id SERIAL PRIMARY KEY,
        name VARCHAR(160) NOT NULL,
        description TEXT,
        image_url TEXT,
        link_url TEXT,
        cta_label VARCHAR(80) NOT NULL DEFAULT 'Visitar loja',
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `,
    `
      CREATE INDEX IF NOT EXISTS support_conversations_last_message_idx
      ON support_conversations (last_message_at DESC, updated_at DESC)
    `,
    `
      CREATE INDEX IF NOT EXISTS support_messages_conversation_idx
      ON support_messages (conversation_id, created_at ASC)
    `,
    `
      CREATE INDEX IF NOT EXISTS support_messages_unread_idx
      ON support_messages (conversation_id, is_from_admin, read_at)
    `,
    `
      CREATE INDEX IF NOT EXISTS users_featured_installer_idx
      ON users (featured_installer, certification_verified, public_profile)
    `,
    `
      CREATE UNIQUE INDEX IF NOT EXISTS users_email_account_type_idx
      ON users (LOWER(email), account_type)
    `,
    'DROP INDEX IF EXISTS users_auth_provider_id_idx',
    `
      CREATE UNIQUE INDEX IF NOT EXISTS users_auth_provider_id_idx
      ON users (auth_provider, auth_provider_id, account_type)
      WHERE auth_provider IS NOT NULL AND auth_provider_id IS NOT NULL
    `,
    `
      CREATE INDEX IF NOT EXISTS support_ideas_installer_idx
      ON support_ideas (installer_id, created_at DESC)
    `,
    `
      CREATE INDEX IF NOT EXISTS support_ideas_status_idx
      ON support_ideas (status, created_at DESC)
    `,
    `
      CREATE INDEX IF NOT EXISTS recommended_stores_active_order_idx
      ON recommended_stores (is_active, sort_order ASC, created_at DESC)
    `,
    `
      CREATE INDEX IF NOT EXISTS installer_reviews_fingerprint_idx
      ON installer_reviews (installer_id, reviewer_fingerprint, created_at DESC)
      WHERE reviewer_fingerprint IS NOT NULL
    `,
    `
      CREATE INDEX IF NOT EXISTS installer_reviews_ip_idx
      ON installer_reviews (installer_id, reviewer_ip, created_at DESC)
      WHERE reviewer_ip IS NOT NULL
    `,
    `
      CREATE INDEX IF NOT EXISTS installer_reviews_user_idx
      ON installer_reviews (installer_id, reviewer_user_id, created_at DESC)
      WHERE reviewer_user_id IS NOT NULL
    `,
    `
      DELETE FROM installer_reviews a
      USING installer_reviews b
      WHERE a.id < b.id
        AND a.installer_id = b.installer_id
        AND a.reviewer_user_id = b.reviewer_user_id
        AND a.reviewer_user_id IS NOT NULL
    `,
    `
      DELETE FROM installer_reviews a
      USING installer_reviews b
      WHERE a.id < b.id
        AND a.installer_id = b.installer_id
        AND a.reviewer_fingerprint = b.reviewer_fingerprint
        AND a.reviewer_fingerprint IS NOT NULL
    `,
    `
      CREATE UNIQUE INDEX IF NOT EXISTS installer_reviews_unique_user_idx
      ON installer_reviews (installer_id, reviewer_user_id)
      WHERE reviewer_user_id IS NOT NULL
    `,
    `
      CREATE UNIQUE INDEX IF NOT EXISTS installer_reviews_unique_fingerprint_idx
      ON installer_reviews (installer_id, reviewer_fingerprint)
      WHERE reviewer_fingerprint IS NOT NULL
    `,
    `
      CREATE TABLE IF NOT EXISTS password_reset_tokens (
        id BIGSERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash VARCHAR(128) NOT NULL UNIQUE,
        expires_at TIMESTAMP NOT NULL,
        used_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `,
    `
      CREATE INDEX IF NOT EXISTS password_reset_tokens_user_idx
      ON password_reset_tokens (user_id, expires_at DESC, used_at)
    `,
    `
      CREATE TABLE IF NOT EXISTS payment_webhook_events (
        id SERIAL PRIMARY KEY,
        provider VARCHAR(40) NOT NULL,
        event_id VARCHAR(160) NOT NULL,
        event_type VARCHAR(60),
        provider_payment_id VARCHAR(120),
        payload JSONB NOT NULL DEFAULT '{}'::jsonb,
        processed BOOLEAN NOT NULL DEFAULT FALSE,
        processed_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (provider, event_id)
      )
    `,
    `
      CREATE TABLE IF NOT EXISTS audit_logs (
        id BIGSERIAL PRIMARY KEY,
        actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        action VARCHAR(120) NOT NULL,
        entity_type VARCHAR(80),
        entity_id VARCHAR(100),
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        ip_address VARCHAR(64),
        user_agent VARCHAR(255),
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `,
    `
      CREATE INDEX IF NOT EXISTS payment_webhook_events_provider_idx
      ON payment_webhook_events (provider, provider_payment_id, created_at DESC)
    `,
    `
      CREATE INDEX IF NOT EXISTS audit_logs_action_idx
      ON audit_logs (action, created_at DESC)
    `,
    `
      CREATE INDEX IF NOT EXISTS audit_logs_actor_idx
      ON audit_logs (actor_user_id, created_at DESC)
    `,
    `
      UPDATE users
      SET business_name = 'Luiz InstalaPro'
      WHERE business_name = ('Luiz ' || 'Paper' || ' Pro')
    `,
    `
      UPDATE recommended_stores
      SET
        name = REPLACE(name, 'Bem' || ' Instalado', 'InstalaPro'),
        description = REPLACE(description, 'Bem' || ' Instalado', 'InstalaPro')
      WHERE
        name LIKE ('%' || 'Bem' || ' Instalado' || '%')
        OR description LIKE ('%' || 'Bem' || ' Instalado' || '%')
    `,
  ];

  for (const statement of statements) {
    await pool.query(statement);
  }
}

async function startServer() {
  const port = Number(process.env.PORT || 5000);
  app.listen(port, () => {
    console.log(`InstalaPro backend rodando na porta ${port}`);
    if (isProduction) {
      console.log('Commit atual:', gitCommit || 'não informado');
    }
  });
}

if (require.main === module) {
  startServer();
}

module.exports = {
  app,
  ensureRuntimeSchema,
  startServer,
};
