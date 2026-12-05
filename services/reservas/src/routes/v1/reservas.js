// Rutas de /api/v1/reservas: solo el mapa URL + verbo → controlador, sin lógica.
const { Router } = require('express');
const controller = require('../../controllers/reservas');

const router = Router();

// EJEMPLO del patrón, borrar al implementar la primera ruta real.
// GET /api/v1/reservas/ejemplo?nombre=Ana → 200 { "mensaje": "Hola, Ana" }
router.get('/ejemplo', controller.ejemplo);

module.exports = router;
