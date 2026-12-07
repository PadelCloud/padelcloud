const { Router } = require('express');
const mongoose = require('mongoose');
const { version } = require('../../package.json');

const router = Router();

router.get('/health', (req, res) => {
  const mongo = mongoose.connection.readyState === 1 ? 'ok' : 'down';
  const healthy = mongo === 'ok';
  res.status(healthy ? 200 : 503).json({
    status: healthy ? 'ok' : 'degraded',
    service: 'jugadores',
    version,
    checks: { mongo },
  });
});

module.exports = router;
