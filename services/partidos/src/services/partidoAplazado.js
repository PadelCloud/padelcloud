const Partido = require('../models/partido');
const AppError = require('../errors/AppError');

const SE_APLAZAN = ['abierto', 'completo'];

/**
 * `reserva.cancelada` → el partido de esa reserva pasa a `aplazado` (docs/partidos «Estados de un partido»), solo si
 * está `abierto` o `completo`: uno `cancelado` o `jugado` no cambia, y una reserva sin partido no hace nada.
 * Sube la versión del partido para que un `PUT` a la vez choque con `VersionError` en vez de pisar el aplazamiento.
 */
async function aplazarPorReservaCancelada({ reservaId }) {
  // Sin reservaId, el filtro buscaría partidos sin reserva: no es un evento válido.
  if (!reservaId) throw new AppError(400, 'VALIDATION_ERROR', 'reserva.cancelada sin reservaId');
  await Partido.updateOne(
    { reservaId, estado: { $in: SE_APLAZAN } },
    { $set: { estado: 'aplazado' }, $inc: { __v: 1 } },
  );
}

module.exports = { aplazarPorReservaCancelada };
