const express = require('express');
const controller = require('../controllers/budgetController');
const auth = require('../middleware/authMiddleware');
const requireAccountType = require('../middleware/accountTypeMiddleware');
const hasSubscription = require('../middleware/subscriptionMiddleware');
const requireVerifiedEmail = require('../middleware/verifiedEmailMiddleware');
const markPanelListOwner = require('../middleware/markPanelListOwner');

const router = express.Router();

router.use(auth);
router.use(requireAccountType('installer'));
router.use(requireVerifiedEmail);
router.use(hasSubscription);

router.post('/', controller.createBudget);
router.get('/', markPanelListOwner, controller.getBudgets);
router.get('/opportunity/:requestId', controller.getOpportunityQuote);
router.put('/opportunity/:requestId', controller.saveOpportunityQuote);
router.get('/:id/draft', controller.getBudgetDraft);
router.put('/:id/draft', controller.createBudget);
router.get('/:id', controller.getBudget);
router.put('/:id', controller.updateBudget);
router.put('/:id/approve', controller.approveBudget);
router.put('/:id/reject', controller.rejectBudget);
router.get('/:id/pdf', controller.generatePDF);
router.get('/:id/whatsapp', controller.sendWhatsApp);

module.exports = router;
