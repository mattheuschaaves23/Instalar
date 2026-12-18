const express = require('express');
const controller = require('../controllers/publicController');
const serviceRequestController = require('../controllers/serviceRequestController');
const directServiceRequestController = require('../controllers/directServiceRequestController');
const marketplaceFlowController = require('../controllers/marketplaceFlowController');
const { createRateLimiter } = require('../middleware/rateLimit');
const { requireTurnstile, requireDirectRequestTurnstile } = require('../middleware/turnstileMiddleware');
const { requireUgcTerms, requireRequestUploadConsent } = require('../middleware/ugcTermsMiddleware');
const authMiddleware = require('../middleware/authMiddleware');
const optionalAuthMiddleware = require('../middleware/optionalAuthMiddleware');
const monitoringController = require('../controllers/monitoringController');
const profileUpload = require('../middleware/profileUpload');
const assetController = require('../controllers/assetController');
const installerAppReleaseController = require('../controllers/installerAppReleaseController');
const pool = require('../config/database');
const { dashboardAdMediaHandler } = require('../utils/dashboardAdMedia');

const router = express.Router();

const publicSearchLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 90,
  message: 'Muitas buscas em sequência. Aguarde alguns segundos para continuar.',
});

const reviewLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 5,
  keyGenerator: (req) => `user:${req.userId || 'unknown'}`,
  message: 'Muitas avaliações em sequência. Aguarde alguns minutos para enviar outra.',
});

const serviceRequestLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 8,
  message: 'Muitas solicitações em sequência. Aguarde alguns minutos para publicar outra.',
});

// Per signed link as well as per IP. Reopening a conversation or sending a
// quote uses the same signature and cannot reset the confirmation quota.
const addressChoiceLimiter = createRateLimiter({
  bucket: 'whatsapp-choice',
  keyGenerator: (req) => req.headers['x-whatsapp-choice'],
  windowMs: 30 * 60 * 1000,
  max: 5,
  message: 'Muitas tentativas neste link. Aguarde 30 minutos ou abra o pedido no navegador original.',
});

const clientErrorLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  max: 12,
  message: 'Muitos registros de erro em sequência.',
});
const publicUploadSingle = (req, res, next) => {
  profileUpload.single('file')(req, res, (error) => {
    if (!error) return next();
    if (error.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'A foto excede 4MB.' });
    return res.status(400).json({ error: error.message || 'Foto inválida.' });
  });
};

router.get('/installers', publicSearchLimiter, optionalAuthMiddleware, controller.getInstallers);
router.get('/sitemap.xml', controller.getSitemap);
router.get('/installer-app-release', publicSearchLimiter, installerAppReleaseController.getInstallerAppRelease);
router.get('/assets/:assetKey', publicSearchLimiter, optionalAuthMiddleware, assetController.getPublicAsset);
router.post('/client-errors', clientErrorLimiter, optionalAuthMiddleware, monitoringController.reportClientError);
router.post('/service-request-uploads', serviceRequestLimiter, publicUploadSingle, requireRequestUploadConsent, serviceRequestController.uploadPublicRequestPhoto);
router.get('/recommended-stores', publicSearchLimiter, controller.getRecommendedStores);
router.get('/dashboard-ads', publicSearchLimiter, controller.getDashboardAds);
router.get('/dashboard-ads/media/:key', publicSearchLimiter, dashboardAdMediaHandler(pool));
router.get('/location/reverse', publicSearchLimiter, controller.reverseLocation);
router.get('/location/search', publicSearchLimiter, controller.searchLocation);
router.get('/installers/:id', publicSearchLimiter, optionalAuthMiddleware, controller.getInstallerProfile);
router.post('/installers/:id/direct-requests', serviceRequestLimiter, requireDirectRequestTurnstile, optionalAuthMiddleware, directServiceRequestController.create);
router.post('/service-requests', serviceRequestLimiter, requireTurnstile, optionalAuthMiddleware, serviceRequestController.createPublicServiceRequest);
router.get('/service-requests/mine', authMiddleware, publicSearchLimiter, serviceRequestController.getMyServiceRequests);
router.post('/service-requests/forget-choice', publicSearchLimiter, serviceRequestController.forgetGuestChoice);
router.post('/service-requests/:id/claim', authMiddleware, serviceRequestLimiter, serviceRequestController.claimServiceRequest);
router.get('/service-requests/:id/interests', publicSearchLimiter, optionalAuthMiddleware, serviceRequestController.getPublicServiceRequestInterests);
router.post('/service-requests/:id/interests/:interestId/select', serviceRequestLimiter,
  (req, res, next) => req.headers['x-whatsapp-choice'] ? addressChoiceLimiter(req, res, next) : next(),
  optionalAuthMiddleware, serviceRequestController.selectServiceRequestInterest);
router.get('/service-requests/:id/proposal', publicSearchLimiter, optionalAuthMiddleware, marketplaceFlowController.getClientProposal);
router.post('/service-requests/:id/proposal/respond', serviceRequestLimiter, optionalAuthMiddleware, marketplaceFlowController.respondToProposal);
router.patch('/service-requests/:id/status', serviceRequestLimiter, optionalAuthMiddleware, serviceRequestController.updateClientServiceRequestStatus);
router.post('/installers/:id/reviews', authMiddleware, requireUgcTerms, reviewLimiter, requireTurnstile, controller.createReview);

module.exports = router;
