const express = require('express');
const controller = require('../controllers/authController');
const auth = require('../middleware/authMiddleware');
const { createRateLimiter, getClientIp } = require('../middleware/rateLimit');
const { issueCsrfToken } = require('../middleware/csrfMiddleware');
const { requireTurnstile } = require('../middleware/turnstileMiddleware');
const adminMfa = require('../controllers/adminMfaController');

const router = express.Router();

const authBurstLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 60,
  message: 'Muitas tentativas de autenticação. Aguarde alguns minutos.',
});

const loginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 12,
  bucket: 'identity',
  keyGenerator: (req) => {
    const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 254);
    return `${getClientIp(req)}:${email || 'anonymous'}`;
  },
  message: 'Muitas tentativas de login. Tente novamente em alguns minutos.',
});

const passwordRecoveryLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 8,
  bucket: 'identity',
  keyGenerator: (req) => `${getClientIp(req)}:${String(req.body?.email || '').trim().toLowerCase().slice(0, 254) || 'anonymous'}`,
  message: 'Muitas tentativas de recuperação de senha. Aguarde alguns minutos.',
});

const passwordResetLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 12,
  message: 'Muitas tentativas de redefinição de senha. Aguarde alguns minutos.',
});

const adminMfaLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  max: 5,
  bucket: 'admin-mfa-user',
  keyGenerator: (req) => req.userId,
  message: 'Muitas tentativas de verificação. Aguarde alguns minutos.',
});

router.get('/capabilities', controller.getCapabilities);
router.get('/csrf', issueCsrfToken);
router.get('/admin-mfa', auth, adminMfa.guard, adminMfa.status);
router.post('/admin-mfa/start', auth, adminMfa.guard, adminMfa.browserOnly, adminMfaLimiter, adminMfa.start);
router.post('/admin-mfa/confirm', auth, adminMfa.guard, adminMfa.browserOnly, adminMfaLimiter, adminMfa.confirm);
router.post('/admin-mfa/verify', auth, adminMfa.guard, adminMfa.browserOnly, adminMfaLimiter, adminMfa.verify);
router.post('/register', authBurstLimiter, requireTurnstile, controller.register);
router.post('/register/client', authBurstLimiter, requireTurnstile, controller.registerClient);
router.post('/login', authBurstLimiter, loginLimiter, controller.login);
router.get('/oauth/:provider', authBurstLimiter, controller.startOAuth);
router.get('/oauth/:provider/callback', authBurstLimiter, controller.handleOAuthCallback);
router.post('/forgot-password', authBurstLimiter, passwordRecoveryLimiter, requireTurnstile, controller.forgotPassword);
router.post('/reset-password', passwordResetLimiter, controller.resetPassword);
router.post('/verify-email', authBurstLimiter, auth, controller.verifyEmail);
router.get('/session', auth, controller.getSession);
router.post('/logout', controller.logout);
router.post('/resend-verification', auth, authBurstLimiter, controller.resendEmailVerification);

module.exports = router;
