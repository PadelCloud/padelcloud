// Capa HTTP de reservas: toma lo que han dejado los middlewares (req.user, req.datos,
// req.reserva), llama al servicio y elige el código y la respuesta. Sin lógica de negocio.
const reservasService = require('../services/reservas');

// POST /api/v1/reservas → 201 + Location
async function crear(req, res) {
  const reserva = await reservasService.crear(req.datos, req.user);
  res.status(201).location(`${req.baseUrl}/${reserva.id}`).json(reserva);
}

// DELETE /api/v1/reservas/:id → 204
async function eliminar(req, res) {
  await reservasService.eliminar(req.reserva);
  res.status(204).end();
}

module.exports = { crear, eliminar };
