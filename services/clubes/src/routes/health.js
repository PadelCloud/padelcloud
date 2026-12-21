const { Router } = require('express');
const mongoose = require('mongoose');
const broker = require('../events/broker');
const { version } = require('../../package.json');

const SERVICE = 'clubes';
const status = (up) => (up ? 'ok' : 'down');

function dependencyChecks() {
  return {
    mongo: status(mongoose.connection.readyState === mongoose.ConnectionStates.connected),
    rabbitmq: status(broker.isConnected()),
  };
}

const router = Router();

// comunicacion.md §9: 503 "degraded" si falla alguna dependencia.
router.get('/health', (req, res) => {
  const checks = dependencyChecks();
  const healthy = Object.values(checks).every((check) => check === 'ok');
  res.status(healthy ? 200 : 503).json({ status: healthy ? 'ok' : 'degraded', service: SERVICE, version, checks });
});

// Solo dice que el proceso responde: es la ruta de la sonda de Kubero, que la usa también como liveness.
// Con /health, una caída de RabbitMQ reiniciaría clubes sin motivo (docs/clubes/README.md, fila del 2026-12-21).
router.get('/health/live', (req, res) => {
  res.status(200).json({ status: 'ok', service: SERVICE, version });
});

module.exports = router;
