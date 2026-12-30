// cargarPista → 404 si la pista no existe, está eliminada o no es de ese club; 503 si hay que
// pedirla a Clubes y no responde. La deja en req.pista: de ella salen el precio, el horario
// y el club cuyo plan se aplica.
const pistasMV = require('../services/pistasMV');
const { AppError } = require('../errors/AppError');
const { llamarA } = require('../errors/dependencias');

async function cargarPista(req, res, next) {
  const { clubId, pistaId } = req.datos;
  const pista = await llamarA('clubes', () => pistasMV.obtener(clubId, pistaId));
  if (!pista || String(pista.clubId) !== clubId) {
    throw new AppError(404, 'NOT_FOUND', 'La pista no existe en ese club');
  }
  req.pista = pista;
  next();
}

module.exports = { cargarPista };
