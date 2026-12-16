const { Router } = require('express');
const docs = require('../docs');
const pistas = require('./pistas');

// Rutas de /api/v1. Cada recurso añade aquí su línea (clubes, pistas, fotos, suscripción).
const router = Router();

router.use('/docs', docs);
router.use('/clubes/:id/pistas', pistas);

module.exports = router;
