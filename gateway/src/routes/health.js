const { Router } = require('express');
const { version } = require('../../package.json');

const router = Router();

router.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'gateway', version });
});

module.exports = router;
