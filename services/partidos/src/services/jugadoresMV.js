const JugadorMV = require('../models/jugadorMV');

/** Lo que mantiene la `JugadorMV` a partir de los eventos (docs/ranking/README.md §4, comunicacion.md §8). */

const DUPLICATE_KEY = 11000;

/** Solo las fichas sin fecha o con una anterior a `fecha`: así un evento atrasado no pisa uno más nuevo. */
const anteriorA = (campo, fecha) => ({ $or: [{ [campo]: null }, { [campo]: { $lt: fecha } }] });

/**
 * `jugador.creado` y `jugador.actualizado`: nombre, nivel y ciudad. El ELO del evento solo se usa al crear la ficha:
 * después lo cambia únicamente `elo.actualizado`. Si no hay ficha (se perdió el `jugador.creado`), se crea.
 */
async function guardarJugador({ jugadorId, nombre, nivel, ciudad, elo }, occurredAt) {
  const fecha = new Date(occurredAt);
  try {
    await JugadorMV.updateOne(
      { jugadorId, ...anteriorA('datosActualizadosEn', fecha) },
      { $set: { nombre, nivel, ciudad, datosActualizadosEn: fecha }, $setOnInsert: { elo } },
      { upsert: true, runValidators: true },
    );
  } catch (err) {
    // La ficha existe y tiene datos más nuevos: el filtro no la encuentra e intenta crear otra con el mismo jugador.
    if (err.code !== DUPLICATE_KEY) throw err;
  }
}

const eliminarJugador = ({ jugadorId }) => JugadorMV.deleteOne({ jugadorId });

/** `elo.actualizado`: el ELO acumulado de la Lambda. Se salta a quien aún no está en la vista. */
async function actualizarElos({ elos }, occurredAt) {
  const fecha = new Date(occurredAt);
  await Promise.all(
    elos.map(({ jugadorId, elo }) =>
      JugadorMV.updateOne(
        { jugadorId, ...anteriorA('eloActualizadoEn', fecha) },
        { $set: { elo, eloActualizadoEn: fecha } },
        { runValidators: true },
      ),
    ),
  );
}

module.exports = { guardarJugador, eliminarJugador, actualizarElos };
