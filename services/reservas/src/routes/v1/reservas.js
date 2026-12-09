// Rutas de /api/v1/reservas: URL + verbo → validación, permisos y controlador, sin lógica.
// Todas exigen token: el middleware de autenticación se aplica en app.js.
const { Router } = require('express');
const controller = require('../../controllers/reservas');
const { validar, cargarReserva, autorizar } = require('../../middlewares/autorizacion');
const { puede } = require('../../policies/reservas');
const { reglas } = require('../../validators/reservas');

const router = Router();
const RESERVA = { message: 'La reserva no es válida' };

router.post('/', validar(reglas.crear, RESERVA), autorizar(puede.crear), controller.crear);
router.delete('/:id', cargarReserva, autorizar(puede.eliminar), controller.eliminar);

module.exports = router;
