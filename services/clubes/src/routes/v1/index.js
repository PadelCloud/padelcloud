const { Router } = require('express');
const { mountedAt } = require('../../middlewares/metrics');
const docs = require('../docs');
const pistas = require('./pistas');
const suscripcion = require('./suscripcion');
const fotos = require('./fotos');
const clubes = require('./clubes');

// Donde monta app.js este router. Las métricas usan el patrón completo de cada recurso.
const BASE = '/api/v1';

// Rutas de /api/v1. Cada recurso añade aquí su línea (clubes, pistas, fotos, suscripción).
const router = Router();
const mount = (path, resource) => router.use(path, mountedAt(BASE + path), resource);

mount('/docs', docs);
mount('/clubes/:id/pistas', pistas);
mount('/clubes/:id/suscripcion', suscripcion);
mount('/clubes/:id/fotos', fotos);
mount('/clubes', clubes);

module.exports = router;
