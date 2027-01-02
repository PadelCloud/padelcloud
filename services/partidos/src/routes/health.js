const { Router } = require('express');
const mongoose = require('mongoose');
const { version } = require('../../package.json');

const SERVICE = 'partidos';
const CONNECTED = 1;

const router = Router();

router.get('/health', (req, res) => {
  const mongo = mongoose.connection.readyState === CONNECTED ? 'ok' : 'down';
  const ok = mongo === 'ok';
  res.status(ok ? 200 : 503).json({
    status: ok ? 'ok' : 'degraded',
    service: SERVICE,
    version,
    checks: { mongo },
  });
});

// Solo dice que el proceso responde: es la ruta de la sonda de Kubero, que la usa también para reiniciar el pod.
// Con /health, unos segundos sin Mongo reiniciarían Partidos sin motivo.
router.get('/health/live', (req, res) => {
  res.status(200).json({ status: 'ok', service: SERVICE, version });
});

module.exports = router;
