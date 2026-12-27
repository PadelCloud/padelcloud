const { Router } = require('express');
const { register } = require('../metrics');

const router = Router();

// Público, como /health: lo lee Prometheus por la red interna (clubes:3000/metrics).
router.get('/metrics', async (req, res) => {
  res.set('Content-Type', register.contentType);
  res.send(await register.metrics());
});

module.exports = router;
