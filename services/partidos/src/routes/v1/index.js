const { Router } = require('express');
const partidos = require('./partidos');
const torneos = require('./torneos');

// Rutas de la API v1.
const router = Router();
router.use('/partidos', partidos);
router.use('/torneos', torneos);

module.exports = router;
