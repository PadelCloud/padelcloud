// Capa HTTP de reservas: lee y valida la entrada (req), llama al servicio y elige
// el código y la respuesta (201 + Location, 200, 204…). Sin lógica de negocio.
const reservasService = require('../services/reservas');

// EJEMPLO del patrón, borrar al implementar la primera función real.
// req.user lo rellena el middleware de autenticación con los datos del token.
async function ejemplo(req, res) {
  const resultado = await reservasService.ejemplo(req.query.nombre || req.user.nombre);
  res.status(200).json(resultado);
}

module.exports = { ejemplo };
