const { Router } = require('express');
const partidos = require('./partidos');

// Rutas de la API v1. /torneos se monta aquí en T20.
const router = Router();
router.use('/partidos', partidos);

module.exports = router;
