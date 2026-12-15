const express = require('express');
const controller = require('../controllers/clientController');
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

router.post('/', controller.createClient);
router.get('/', markPanelListOwner, controller.getClients);
router.get('/:id', controller.getClient);
router.put('/:id', controller.updateClient);
router.delete('/:id', controller.deleteClient);

module.exports = router;
