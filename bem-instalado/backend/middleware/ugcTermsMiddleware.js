function createTermsGuard(readAcceptance, version) {
  return async (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    if (!Number.isSafeInteger(Number(req.userId)) || Number(req.userId) < 1) {
      return res.status(401).json({ error: 'Entre na sua conta para continuar.' });
    }
    let accepted;
    try {
      accepted = await readAcceptance(Number(req.userId));
    } catch {
      return res.status(503).json({ error: 'Não foi possível conferir o aceite dos Termos de Uso. Tente novamente.' });
    }
    if (!accepted) {
      return res.status(409).json({
        error: 'Aceite os Termos de Uso antes de publicar conteúdo.',
        code: 'UGC_TERMS_REQUIRED',
        version,
      });
    }
    return next();
  };
}

function requireUgcTerms(req, res, next) {
  const pool = require('../config/database');
  const { hasAcceptedUgcTerms, UGC_TERMS_VERSION } = require('../services/moderation');
  return createTermsGuard((id) => hasAcceptedUgcTerms(pool, id), UGC_TERMS_VERSION)(req, res, next);
}

function requirePublicProfileUploadTerms(req, res, next) {
  const kind = typeof req.body?.kind === 'string' ? req.body.kind.trim().toLowerCase() : '';
  if (!['logo', 'installer-photo', 'gallery'].includes(kind)) return next();
  return requireUgcTerms(req, res, next);
}

function requireRequestUploadConsent(req, res, next) {
  if (req.body?.privacy_consent !== 'true') {
    return res.status(400).json({ error: 'Confirme os Termos de Uso antes de enviar a foto.', code: 'UGC_TERMS_REQUIRED' });
  }
  return next();
}

module.exports = { createTermsGuard, requireUgcTerms, requirePublicProfileUploadTerms, requireRequestUploadConsent };
