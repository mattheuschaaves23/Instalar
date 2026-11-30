const express = require('express');
const pool = require('../config/database');
const auth = require('../middleware/authMiddleware');
const admin = require('../middleware/adminMiddleware');
const adminAudit = require('../middleware/adminAuditMiddleware');
const { createRateLimiter } = require('../middleware/rateLimit');
const service = require('../services/moderation');
const { getLinkInstaller, mayUseClientLink, hasLinkTokenShape, readInstallerLinkToken } = require('../services/installerClientLink');

const router = express.Router();

const userLimiter = (bucket, max) => createRateLimiter({ bucket, max, windowMs: 600000, keyGenerator: req => req.userId });
const reportLimit = userLimiter('moderation-report', 10);
const blockLimit = userLimiter('moderation-block', 30);
const decisionLimit = userLimiter('moderation-decision', 50);

function handle(action) {
  return async (req, res) => {
    try {
      return await action(req, res);
    } catch (error) {
      if (error instanceof service.ModerationError) return res.status(error.status).json({ error: error.message, code: error.code });
      // Reports may contain personal information. Never log user text, tokens or provider data.
      console.error('Falha na moderação.', { code: /^[0-9A-Z]{5}$/.test(error?.code || '') ? error.code : 'UNEXPECTED' });
      return res.status(500).json({ error: 'Não foi possível concluir a ação de segurança. Tente novamente.' });
    }
  };
}

function targetOptions(req) {
  const token = readInstallerLinkToken(req);
  return {
    canViewProfileLink: hasLinkTokenShape(token)
      ? async (db, id) => mayUseClientLink(await getLinkInstaller(id, db), token, db)
      : undefined,
  };
}

router.use(auth);
router.use((_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  return next();
});
router.get('/terms', handle(async (req, res) => res.json({
  version: service.UGC_TERMS_VERSION,
  accepted: await service.hasAcceptedUgcTerms(pool, req.userId),
})));
router.put('/terms', blockLimit, handle(async (req, res) =>
  res.json(await service.acceptUgcTerms(pool, req.userId, req.body?.version))));
router.post('/reports', reportLimit, handle(async (req, res) =>
  res.status(201).json(await service.createReport(pool, req.userId, req.body, targetOptions(req)))));
router.get('/blocks', handle(async (req, res) => res.json({ items: await service.listBlocks(pool, req.userId) })));
router.put('/blocks', blockLimit, handle(async (req, res) =>
  res.json(await service.blockTarget(pool, req.userId, req.body, targetOptions(req)))));
router.delete('/blocks/:id', blockLimit, handle(async (req, res) => {
  await service.unblockUser(pool, req.userId, req.params.id);
  return res.status(204).end();
}));

router.use('/admin', admin, adminAudit);
router.get('/admin/reports', handle(async (req, res) => res.json(await service.listReports(pool, req.query))));
router.patch('/admin/reports/:id', decisionLimit, handle(async (req, res) =>
  res.json(await service.decideReport(pool, req.userId, req.params.id, req.body))));

module.exports = router;
