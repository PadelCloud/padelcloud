// Capa HTTP de reservas: toma lo que han dejado los middlewares (req.user, req.datos,
// req.reserva), llama al servicio y elige el código y la respuesta. Sin lógica de negocio.
const reservasService = require('../services/reservas');
const planService = require('../services/plan');

// GET /api/v1/reservas → 200 [reservas] + X-Total-Count
async function listar(req, res) {
  const { items, total } = await reservasService.listar(req.datos, req.user);
  res.set('X-Total-Count', String(total)).json(items);
}

// GET /api/v1/reservas/ocupacion → 200 [{ pistaId, inicio, fin, tuya }]
async function ocupacion(req, res) {
  res.json(await reservasService.ocupacion(req.datos, req.user));
}

// GET /api/v1/reservas/condiciones?clubId= → 200 { clubId, antelacionDias, cancelacionLluvia }
async function condiciones(req, res) {
  res.json(await planService.condiciones(req.datos.clubId));
}

// GET /api/v1/reservas/:id → 200
function obtener(req, res) {
  res.json(req.reserva);
}

// POST /api/v1/reservas → 201 + Location
async function crear(req, res) {
  const reserva = await reservasService.crear(req.datos, req.user, req.pista);
  res.status(201).location(`${req.baseUrl}/${reserva.id}`).json(reserva);
}

// PUT /api/v1/reservas/:id → 200 (cancelar = estado "cancelada")
async function actualizar(req, res) {
  res.json(await reservasService.actualizar(req.reserva, req.datos, req.user));
}

// POST /api/v1/reservas/:id/jugadores → 201 + Location del jugador en la reserva
async function anadirJugador(req, res) {
  const { jugadorId } = req.datos;
  const reserva = await reservasService.anadirJugador(req.reserva, jugadorId);
  res.status(201).location(`${req.baseUrl}/${reserva.id}/jugadores/${jugadorId}`).json(reserva);
}

// DELETE /api/v1/reservas/:id/jugadores/:jugadorId → 204
async function quitarJugador(req, res) {
  await reservasService.quitarJugador(req.reserva, req.datos.jugadorId);
  res.status(204).end();
}

// DELETE /api/v1/reservas/:id → 204
async function eliminar(req, res) {
  await reservasService.eliminar(req.reserva);
  res.status(204).end();
}

module.exports = { listar, ocupacion, condiciones, obtener, crear, actualizar, anadirJugador, quitarJugador, eliminar };
