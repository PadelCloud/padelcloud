const { Router } = require('express');
const docs = require('../docs');

// Rutas de /api/v1. Cada recurso añade aquí su línea (clubes, pistas, fotos, suscripción).
const router = Router();

router.use('/docs', docs);

module.exports = router;
