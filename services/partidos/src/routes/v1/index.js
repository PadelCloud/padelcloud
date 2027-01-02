const { Router } = require('express');
const partidos = require('./partidos');
const torneos = require('./torneos');
const { guardarPrefijo } = require('../../middlewares/metrics');

// Rutas de la API v1.
const router = Router();
router.use('/partidos', guardarPrefijo, partidos);
router.use('/torneos', guardarPrefijo, torneos);

module.exports = router;
