// Rutas de /api/v1/reservas: URL + verbo → validación, permisos y controlador, sin lógica.
// Todas exigen token: el middleware de autenticación se aplica en app.js.
const { Router } = require('express');
const controller = require('../../controllers/reservas');
const { validar, cargarReserva, autorizar } = require('../../middlewares/autorizacion');
const { puede } = require('../../policies/reservas');
const { reglas } = require('../../validators/reservas');

const router = Router();
const BUSQUEDA = { message: 'Parámetros de búsqueda no válidos' };
const RESERVA = { message: 'La reserva no es válida' };

router.get('/', validar(reglas.listado, BUSQUEDA), controller.listar);
router.post('/', validar(reglas.crear, RESERVA), autorizar(puede.crear), controller.crear);
// Antes que /:id, para que "ocupacion" no se tome por un id.
router.get('/ocupacion', validar(reglas.ocupacion, BUSQUEDA), controller.ocupacion);
router.get('/:id', cargarReserva, autorizar(puede.ver), controller.obtener);
router.put('/:id', cargarReserva, validar(reglas.actualizar, RESERVA), autorizar(puede.modificar), controller.actualizar);
router.delete('/:id', cargarReserva, autorizar(puede.eliminar), controller.eliminar);

module.exports = router;
