const { normalizeBrazilianWhatsApp } = require('./installerEligibility');
const generateWhatsAppLink = require('./whatsapp');

function getPublicAppUrl(req) {
  const configured = String(process.env.FRONTEND_URL || process.env.APP_URL || '').trim();
  const deploymentHost = String(
    process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL || ''
  ).trim();
  const trustedValue = configured || (deploymentHost
    ? deploymentHost.includes('://') ? deploymentHost : `https://${deploymentHost}`
    : '');

  if (trustedValue) {
    try {
      const trustedUrl = new URL(trustedValue);
      if (['http:', 'https:'].includes(trustedUrl.protocol)) {
        return trustedUrl.toString().replace(/\/+$/, '');
      }
    } catch (_error) {
      // Em desenvolvimento, a URL da requisição ainda pode ser usada como alternativa.
    }
  }

  const protocol = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
  const requestUrl = host ? `${protocol}://${host}` : '';

  if (process.env.NODE_ENV === 'production') {
    return '';
  }

  try {
    const parsed = new URL(requestUrl);
    return ['http:', 'https:'].includes(parsed.protocol) ? parsed.origin : '';
  } catch (_error) {
    return '';
  }
}

function interestedProfilePath(requestId, installerId) {
  return `/installers/${installerId}?pedido=${requestId}`;
}

function buildInterestWhatsAppLink(req, installer, request, quote = '') {
  if (!request.whatsapp_contact_consent_at || request.status !== 'open'
    || (request.expires_at && new Date(request.expires_at) <= new Date())) return null;

  const phone = normalizeBrazilianWhatsApp(request.client_phone);
  const baseUrl = getPublicAppUrl(req);
  if (!phone || !baseUrl) return null;

  const installerName = installer.business_name || installer.name || 'instalador da InstalarPro';
  const region = [installer.city, installer.state].filter(Boolean).join(' - ') || installer.service_region;
  const profileUrl = `${baseUrl}${interestedProfilePath(request.id, installer.id)}`;
  return generateWhatsAppLink(phone, [
    `Olá! Sou ${installerName}${region ? `, de ${region}` : ''}, instalador da InstalarPro.`,
    `Tenho interesse em atender seu pedido #${request.id} de ${request.service_label || 'instalação de papel de parede'}.`,
    quote,
    `Veja meu perfil: ${profileUrl}`,
    'Se quiser seguir comigo, abra o perfil e toque em “Escolher este instalador”.',
  ].filter(Boolean).join('\n\n'));
}

module.exports = { getPublicAppUrl, interestedProfilePath, buildInterestWhatsAppLink };
