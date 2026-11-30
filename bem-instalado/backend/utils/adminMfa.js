const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');

const COOKIE = 'instalapro_admin_proof';
const TTL = 30 * 60;
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function config(env = process.env) {
  const raw = String(env.ADMIN_MFA_ENCRYPTION_KEY || '').trim();
  return {
    key: /^[a-f0-9]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : null,
    required: env.ADMIN_MFA_REQUIRED === 'true',
    enrollId: String(env.ADMIN_MFA_ENROLL_USER_ID || '').trim(),
    enrollHash: String(env.ADMIN_MFA_ENROLL_CODE_SHA256 || '').trim().toLowerCase(),
  };
}

const digest = (value) => crypto.createHash('sha256').update(value).digest('hex');
const equal = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

function encodeBase32(bytes) {
  let value = 0, bits = 0, output = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      output += alphabet[(value >>> bits) & 31];
    }
  }
  return output + (bits ? alphabet[(value << (5 - bits)) & 31] : '');
}

function codeAt(secret, counter) {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const mac = crypto.createHmac('sha1', secret).update(message).digest();
  const offset = mac[mac.length - 1] & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0');
}

function matchingCounter(secret, code, now = Date.now()) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return null;
  const counter = Math.floor(now / 30000);
  return [counter, counter - 1, counter + 1].find((step) => step >= 0 && equal(codeAt(secret, step), code)) ?? null;
}

function seal(value, key, purpose) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(purpose));
  const body = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), body].map((x) => x.toString('base64url')).join('.');
}

function open(value, key, purpose) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const parts = value.split('.');
    if (parts.length !== 3) return null;
    const [iv, tag, body] = parts.map((x) => Buffer.from(x, 'base64url'));
    if (iv.length !== 12 || tag.length !== 16) return null;
    const cipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(purpose));
    cipher.setAuthTag(tag);
    return JSON.parse(Buffer.concat([cipher.update(body), cipher.final()]).toString('utf8'));
  } catch {
    return null;
  }
}

const proofKey = (key) => crypto.createHmac('sha256', key).update('instalapro:admin-proof:v1').digest();
const issuer = 'instalapro-admin';
const audience = 'instalapro-admin-session';

function issueProof(key, userId, sessionHash) {
  return jwt.sign({ session: sessionHash }, proofKey(key), {
    subject: String(userId), issuer, audience, algorithm: 'HS256', expiresIn: TTL,
  });
}

function proofExpiry(proof, key, userId, sessionHash) {
  if (!key || !proof || !sessionHash) return 0;
  try {
    const claim = jwt.verify(proof, proofKey(key), {
      subject: String(userId), issuer, audience, algorithms: ['HS256'],
    });
    return claim.session === sessionHash ? claim.exp * 1000 : 0;
  } catch {
    return 0;
  }
}

function resolveAdminMfa(req, user, token, browserSession) {
  if (!user.is_admin) return null;
  const { key, required } = config();
  const enabled = Boolean(user.admin_mfa_enabled);
  const sessionHash = browserSession ? digest(token) : '';
  const receipt = (req.headers.cookie || '').split(';').map((x) => x.trim())
    .find((x) => x.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);
  const expiresAt = enabled ? proofExpiry(receipt, key, user.id, sessionHash) : 0;
  return { enabled, required: required || enabled, sessionHash, verified: Boolean(expiresAt), expiresAt };
}

function cookieOptions() {
  return { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', path: '/api' };
}

module.exports = { COOKIE, TTL, config, digest, equal, encodeBase32, matchingCounter, seal, open, issueProof, proofExpiry, resolveAdminMfa, cookieOptions };
