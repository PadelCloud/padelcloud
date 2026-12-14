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

module.exports = router;
