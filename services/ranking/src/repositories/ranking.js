const mongoose = require('mongoose');
const Jugador = require('../models/jugador');
const Participacion = require('../models/participacion');
const PartidoProcesado = require('../models/partidoProcesado');
const { SIN_TILDES } = require('../models/collation');

/** Ejecuta `fn(session)` en una transacción; el driver la reintenta entera si choca con otra (WriteConflict). */
const enTransaccion = (fn) => mongoose.connection.transaction(fn);

const buscarProcesado = (partidoId, session) => PartidoProcesado.findOne({ partidoId }, null, { session }).lean();

/** Falla con clave duplicada (11000) si el partido ya se ha calculado. */
const registrarProcesado = (procesado, session) => PartidoProcesado.create([procesado], { session });

/** ELO guardado de cada jugador que ya está en el ranking: `Map<jugadorId, elo>`. */
async function elosGuardados(jugadorIds, session) {
  const jugadores = await Jugador.find({ jugadorId: { $in: jugadorIds } }, { jugadorId: 1, elo: 1 }, { session }).lean();
  return new Map(jugadores.map(({ jugadorId, elo }) => [String(jugadorId), elo]));
}

/** Datos y ELO nuevos de cada jugador, +1 partido y +1 victoria si ha ganado. Crea los que no existen. */
function guardarJugadores(jugadores, session) {
  const updates = jugadores.map(({ jugadorId, nombre, ciudad, nivel, categoria, elo, gana }) => ({
    updateOne: {
      filter: { jugadorId },
      update: { $set: { nombre, ciudad, nivel, categoria, elo }, $inc: { partidosJugados: 1, victorias: gana ? 1 : 0 } },
      upsert: true,
    },
  }));
  return Jugador.bulkWrite(updates, { session });
}

/** +1 partido (y +1 victoria si ha ganado) de cada jugador en el club. */
function sumarParticipaciones(clubId, jugadores, session) {
  const updates = jugadores.map(({ jugadorId, gana }) => ({
    updateOne: {
      filter: { clubId, jugadorId },
      update: { $inc: { partidosJugados: 1, victorias: gana ? 1 : 0 } },
      upsert: true,
    },
  }));
  return Participacion.bulkWrite(updates, { session });
}

/** Jugadores que cumplen el `filtro`, por ELO descendente, y cuántos hay. A igual ELO, por id: las páginas no se pisan. */
async function paginaJugadores(filtro, { limit, offset }) {
  const [jugadores, total] = await Promise.all([
    Jugador.find(filtro).collation(SIN_TILDES).sort({ elo: -1, jugadorId: 1 }).skip(offset).limit(limit).lean(),
    Jugador.countDocuments(filtro).collation(SIN_TILDES),
  ]);
  return { jugadores, total };
}

/** Partidos y victorias en el club de cada jugador que ha jugado allí: `Map<jugadorId, participacion>`. */
async function participacionesClub(clubId) {
  const participaciones = await Participacion.find({ clubId }).lean();
  return new Map(participaciones.map((participacion) => [String(participacion.jugadorId), participacion]));
}

module.exports = {
  enTransaccion,
  buscarProcesado,
  registrarProcesado,
  elosGuardados,
  guardarJugadores,
  sumarParticipaciones,
  paginaJugadores,
  participacionesClub,
};
