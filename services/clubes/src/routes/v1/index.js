const { Router } = require('express');
const docs = require('../docs');
const pistas = require('./pistas');
const suscripcion = require('./suscripcion');
const fotos = require('./fotos');
const clubes = require('./clubes');

// Rutas de /api/v1. Cada recurso añade aquí su línea (clubes, pistas, fotos, suscripción).
const router = Router();

router.use('/docs', docs);
router.use('/clubes/:id/pistas', pistas);
router.use('/clubes/:id/suscripcion', suscripcion);
router.use('/clubes/:id/fotos', fotos);
router.use('/clubes', clubes);

module.exports = router;
