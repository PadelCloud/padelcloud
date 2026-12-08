const express = require('express');
const controller = require('../../controllers/auth');
const { loginThrottle } = require('../../middlewares/loginThrottle');
const { requireAuth } = require('../../middlewares/auth');

const router = express.Router();

router.post('/login', loginThrottle, controller.login);
router.post('/refresh', requireAuth, controller.refresh);

module.exports = router;
