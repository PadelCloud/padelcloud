const { Router } = require('express');
const mongoose = require('mongoose');
const { version } = require('../../package.json');

const CONNECTED = 1;

const router = Router();

router.get('/health', (req, res) => {
  const mongo = mongoose.connection.readyState === CONNECTED ? 'ok' : 'down';
  const ok = mongo === 'ok';
  res.status(ok ? 200 : 503).json({
    status: ok ? 'ok' : 'degraded',
    service: 'partidos',
    version,
    checks: { mongo },
  });
});

module.exports = router;
