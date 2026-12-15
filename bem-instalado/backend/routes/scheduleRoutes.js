const express = require('express');
const controller = require('../controllers/scheduleController');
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

router.get('/', markPanelListOwner, controller.getSchedules);
router.patch('/:id/date', controller.reschedule);
router.put('/:id/status', controller.updateScheduleStatus);
router.delete('/:id', controller.deleteSchedule);

module.exports = router;
