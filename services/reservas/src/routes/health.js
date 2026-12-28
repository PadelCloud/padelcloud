// GET /health (comunicacion.md §9): 200 si todas las dependencias van bien, 503 si no.
const { Router } = require('express');
const mongoose = require('mongoose');
const { version } = require('../../package.json');

function checkMongo() {
  return mongoose.connection.readyState === 1 ? 'ok' : 'down';
}

const router = Router();

router.get('/', (req, res) => {
  const checks = { mongo: checkMongo() }; // Sin RabbitMQ la API sigue funcionando: no cuenta.
  const healthy = Object.values(checks).every((check) => check === 'ok');

  res.status(healthy ? 200 : 503).json({
    status: healthy ? 'ok' : 'degraded',
    service: 'reservas',
    version,
    checks,
  });
});

module.exports = router;
