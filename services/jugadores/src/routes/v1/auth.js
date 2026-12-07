const express = require('express');
const controller = require('../../controllers/auth');
const { loginThrottle } = require('../../middlewares/loginThrottle');

const router = express.Router();

router.post('/login', loginThrottle, controller.login);

module.exports = router;
