const { createHmac, timingSafeEqual } = require('node:crypto');
const { readCookie } = require('../middleware/csrfMiddleware');
const { normalizePostalCode } = require('./postalAddress');

const secure = process.env.NODE_ENV === 'production';
const name = secure ? '__Host-instalarpro_choice' : 'instalarpro_choice';
const options = { httpOnly: true, sameSite: 'strict', secure, path: '/' };
const lifetime = 24 * 60 * 60 * 1000;

// A session proof is not a tracking credential: never send the tracking
// secret to another tab or put it in the installer's WhatsApp link.
function signature(id, until, token) {
  return createHmac('sha256', token).update(`instalarpro:choice:v1:${id}:${until}`).digest('hex');
}

// pg returns UTC Dates, while the json_agg listing returns zone-less strings.
function utcMillis(value) {
  if (value instanceof Date) return value.getTime();
  if (typeof value !== 'string') return NaN;
  return Date.parse(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(value) ? value + 'Z' : value);
}

// The sender also sees this link. It identifies one offer, never the customer.
// A fresh browser still has to confirm the address before it can select it.
function whatsAppSignature(request, installerId, interestId) {
  const consent = utcMillis(request.whatsapp_contact_consent_at);
  const expiry = utcMillis(request.expires_at);
  if (!request.client_access_token || !consent || !(expiry > Date.now()) ||
      !interestId || !installerId || request.direct_installer_id || request.moderation_hidden_at ||
      !['open', 'selected'].includes(request.status)) return '';
  const scope = [request.id, installerId, interestId, request.client_user_id || 0, consent, expiry].join(':');
  return createHmac('sha256', request.client_access_token)
    .update(`instalarpro:whatsapp-choice:v1:${scope}`).digest('base64url');
}

function entries(req) {
  return readCookie(req, name).split('~').slice(0, 4).filter((item) =>
    /^\d{1,10}\.\d{13}\.[a-f0-9]{64}$/.test(item) && Number(item.split('.')[1]) > Date.now());
}

function readProof(req, requestId) {
  if (req.userId || req.headers['sec-fetch-site'] === 'cross-site') return null;
  const installerId = Number(req.headers['x-guest-choice']);
  if (!Number.isInteger(installerId) || installerId <= 0 || installerId > 2147483647) return null;
  const item = entries(req).find((value) => value.startsWith(`${requestId}.`));
  const link = req.headers['x-whatsapp-choice'];
  const whatsapp = typeof link === 'string' && /^[A-Za-z0-9_-]{43}$/.test(link) ? link : '';
  if (!item && !whatsapp) return null;
  const [, until, mac] = (item || '').split('.');
  return { requestId, installerId, until, mac, whatsapp };
}

function matchesRequest(proof, request) {
  return Boolean(proof && request && !request.client_user_id && !request.moderation_hidden_at
    && proof.requestId === Number(request.id) && Number(proof.until) > Date.now()
    && request.client_access_token && timingSafeEqual(Buffer.from(proof.mac), Buffer.from(
      signature(request.id, proof.until, request.client_access_token))));
}

function choiceMethod(proof, request, interestId) {
  if (matchesRequest(proof, request)) return 'browser';
  if (!proof?.whatsapp || proof.requestId !== Number(request?.id)) return null;
  const expected = whatsAppSignature(request, proof.installerId, interestId);
  return expected && timingSafeEqual(Buffer.from(proof.whatsapp), Buffer.from(expected)) ? 'whatsapp' : null;
}

function houseNumber(value) {
  if (typeof value !== 'string' || value.length > 20) return '';
  return value.trim().toUpperCase().replace(/\s+/g, '');
}

function confirmsAddress(request, body) {
  const postalCode = normalizePostalCode(request.zip_code);
  const number = houseNumber(request.direct_quote_details?.house_number);
  if (!postalCode || !number || typeof body?.zip_code !== 'string' || body.zip_code.length > 9) return false;
  return normalizePostalCode(body.zip_code) === postalCode && houseNumber(body.house_number) === number;
}

function rememberChoice(req, res, request) {
  if (req.userId || request.client_user_id || request.status !== 'open' || request.moderation_hidden_at
    || !request.client_access_token || request.is_direct) return;
  const recent = entries(req);
  const until = Math.min(Date.now() + lifetime, request.expires_at ? Date.parse(request.expires_at) : Infinity);
  if (!(until > Date.now())) return;
  const item = `${request.id}.${until}.${signature(request.id, until, request.client_access_token)}`;
  const others = recent.filter((value) => !value.startsWith(`${request.id}.`));
  res.cookie(name, [item, ...others.slice(0, 3)].join('~'), options);
}

function clearChoices(res) {
  res.clearCookie(name, options);
}

module.exports = { readProof, matchesRequest, rememberChoice, clearChoices, whatsAppSignature, choiceMethod, confirmsAddress };
