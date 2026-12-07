const { Router } = require('express');
const { version } = require('../../package.json');

const router = Router();

// El gateway no tiene dependencias con estado (ni BD ni broker): siempre ok mientras
// responde; la disponibilidad de cada servicio se comprueba al enrutar (503 con dependency).
router.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'gateway', version });
});

module.exports = router;
