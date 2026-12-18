const { createHmac, timingSafeEqual } = require('node:crypto');
const { readCookie } = require('../middleware/csrfMiddleware');

const secure = process.env.NODE_ENV === 'production';
const name = secure ? '__Host-instalarpro_choice' : 'instalarpro_choice';
const options = { httpOnly: true, sameSite: 'strict', secure, path: '/' };
const lifetime = 24 * 60 * 60 * 1000;

// A session proof is not a tracking credential: never send the tracking
// secret to another tab or put it in the installer's WhatsApp link.
function signature(id, until, token) {
  return createHmac('sha256', token).update(`instalarpro:choice:v1:${id}:${until}`).digest('hex');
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
  if (!item) return null;
  const [, until, mac] = item.split('.');
  return { requestId, installerId, until, mac };
}

function matchesRequest(proof, request) {
  return Boolean(proof && request && !request.client_user_id && !request.moderation_hidden_at
    && proof.requestId === Number(request.id) && Number(proof.until) > Date.now()
    && request.client_access_token && timingSafeEqual(Buffer.from(proof.mac), Buffer.from(
      signature(request.id, proof.until, request.client_access_token))));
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

module.exports = { readProof, matchesRequest, rememberChoice, clearChoices };
