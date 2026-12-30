// Rutas de /api/v1/reservas: URL + verbo → validación, permisos y controlador, sin lógica.
// Todas exigen token: el middleware de autenticación se aplica en app.js.
const { Router } = require('express');
const controller = require('../../controllers/reservas');
const { validar, cargarReserva, autorizar } = require('../../middlewares/autorizacion');
const { puede } = require('../../policies/reservas');
const { comprobarClaveInterna } = require('../../middlewares/claveInterna');
const { cargarPista } = require('../../middlewares/pista');
const { antelacionAlCrear, antelacionAlCambiarHora } = require('../../middlewares/plan');
const { reglas } = require('../../validators/reservas');

const router = Router();
const BUSQUEDA = { message: 'Parámetros de búsqueda no válidos' };
const RESERVA = { message: 'La reserva no es válida' };
const JUGADOR = { message: 'El jugador no es válido' };
const ID_JUGADOR = { code: 'INVALID_ID', message: 'El id del jugador no es válido' };

router.get('/', validar(reglas.listado, BUSQUEDA), controller.listar);
router.post('/', validar(reglas.crear, RESERVA), cargarPista, autorizar(puede.crear), antelacionAlCrear, controller.crear);
// Antes que /:id, para que "ocupacion" y "condiciones" no se tomen por un id.
router.get('/ocupacion', validar(reglas.ocupacion, BUSQUEDA), controller.ocupacion);
router.get('/condiciones', validar(reglas.condiciones, BUSQUEDA), controller.condiciones);
router.get('/:id', cargarReserva, autorizar(puede.ver), controller.obtener);
router.put(
  '/:id',
  cargarReserva,
  validar(reglas.actualizar, RESERVA),
  autorizar(puede.modificar),
  antelacionAlCambiarHora,
  controller.actualizar,
);
router.delete('/:id', cargarReserva, autorizar(puede.eliminar), controller.eliminar);
router.post(
  '/:id/jugadores',
  cargarReserva,
  validar(reglas.jugador, JUGADOR),
  comprobarClaveInterna,
  autorizar(puede.anadirJugador),
  controller.anadirJugador,
);
router.delete(
  '/:id/jugadores/:jugadorId',
  cargarReserva,
  validar(reglas.jugadorDeLaRuta, ID_JUGADOR),
  autorizar(puede.quitarJugador),
  controller.quitarJugador,
);

module.exports = router;
