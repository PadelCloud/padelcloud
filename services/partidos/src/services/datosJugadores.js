const JugadorMV = require('../models/jugadorMV');
const { ACTIVA } = require('./jugadoresMV');

/**
 * `datosJugadores`: nombre y nivel de los jugadores de un partido, solo de lectura (docs/partidos §2). `jugadores`
 * sigue siendo la lista de ids, que es lo que reemplaza el PUT.
 */

/** Las fichas de todos los partidos en una sola consulta, por `jugadorId`. */
async function fichasDe(partidos) {
  const ids = [...new Set(partidos.flatMap(({ jugadores }) => jugadores.map(String)))];
  if (ids.length === 0) return new Map();
  const fichas = await JugadorMV.find({ jugadorId: { $in: ids }, ...ACTIVA }, 'jugadorId nombre nivel').lean();
  return new Map(fichas.map((ficha) => [String(ficha.jugadorId), ficha]));
}

/** Quien aún no está en `JugadorMV` o ha borrado su cuenta sale con `null`: así no se descuadran las parejas. */
function datosDe(id, fichas) {
  const { nombre = null, nivel = null } = fichas.get(String(id)) ?? {};
  return { jugadorId: String(id), nombre, nivel };
}

/** Los partidos como salen en la API, con `datosJugadores` en el mismo orden que `jugadores`. */
async function conDatosJugadores(partidos) {
  const fichas = await fichasDe(partidos);
  return partidos.map((partido) => ({
    ...partido.toJSON(),
    datosJugadores: partido.jugadores.map((id) => datosDe(id, fichas)),
  }));
}

module.exports = { conDatosJugadores };
