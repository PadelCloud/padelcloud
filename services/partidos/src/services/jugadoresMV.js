const JugadorMV = require('../models/jugadorMV');
const AppError = require('../errors/AppError');

/** Lo que mantiene la `JugadorMV` a partir de los eventos (docs/ranking/README.md §4, comunicacion.md §8). */

const DUPLICATE_KEY = 11000;
const ACTIVA = { eliminado: { $ne: true } };

/** Solo las fichas sin fecha o con una anterior a `fecha`: así un evento atrasado no pisa uno más nuevo. */
const anteriorA = (campo, fecha) => ({ $or: [{ [campo]: null }, { [campo]: { $lt: fecha } }] });

const datosInvalidos = (message) => new AppError(400, 'VALIDATION_ERROR', message);

/**
 * Crea la ficha si no existe o la actualiza si `filtro` la encuentra. Si existe pero el filtro no la encuentra (tiene
 * datos más nuevos o está eliminada), el upsert choca con el índice único de `jugadorId` y no hay nada que hacer.
 */
async function upsertSiProcede(filtro, cambios, { runValidators = true } = {}) {
  try {
    await JugadorMV.updateOne(filtro, cambios, { upsert: true, runValidators });
  } catch (err) {
    if (err.code !== DUPLICATE_KEY) throw err;
  }
}

/**
 * `jugador.creado` y `jugador.actualizado`: nombre, nivel y ciudad. El ELO del evento solo se usa al crear la ficha:
 * después lo cambia únicamente `elo.actualizado`. Si no hay ficha (se perdió el `jugador.creado`), se crea. Los datos
 * se validan antes: `updateOne` no comprueba los campos obligatorios que faltan y dejaría una ficha a medias.
 */
async function guardarJugador({ jugadorId, nombre, nivel, ciudad, elo }, occurredAt) {
  await new JugadorMV({ jugadorId, nombre, nivel, ciudad, elo }).validate();
  const fecha = new Date(occurredAt);
  await upsertSiProcede(
    { jugadorId, ...ACTIVA, ...anteriorA('datosActualizadosEn', fecha) },
    { $set: { nombre, nivel, ciudad, datosActualizadosEn: fecha }, $setOnInsert: { elo } },
  );
}

/**
 * `jugador.eliminado`: la ficha se queda marcada, sin datos, con la fecha del evento. Sin los validadores del update:
 * no saben que la ficha pasa a `eliminado` y exigirían el nombre que se está quitando (el id ya está validado).
 */
async function eliminarJugador({ jugadorId }, occurredAt) {
  await new JugadorMV({ jugadorId, eliminado: true }).validate();
  const fecha = new Date(occurredAt);
  await upsertSiProcede(
    { jugadorId, ...anteriorA('datosActualizadosEn', fecha) },
    { $set: { eliminado: true, datosActualizadosEn: fecha }, $unset: { nombre: 1, nivel: 1, ciudad: 1, elo: 1 } },
    { runValidators: false },
  );
}

function comprobarElos(elos) {
  if (!Array.isArray(elos)) throw datosInvalidos('elo.actualizado sin la lista de elos');
  if (!elos.every(({ elo } = {}) => Number.isFinite(elo))) throw datosInvalidos('elo.actualizado con un elo que no es un número');
}

/** `elo.actualizado`: el ELO acumulado de la Lambda. Se salta a quien no está en la vista o está eliminado. */
async function actualizarElos({ elos }, occurredAt) {
  comprobarElos(elos);
  const fecha = new Date(occurredAt);
  await Promise.all(
    elos.map(({ jugadorId, elo }) =>
      JugadorMV.updateOne(
        { jugadorId, ...ACTIVA, ...anteriorA('eloActualizadoEn', fecha) },
        { $set: { elo, eloActualizadoEn: fecha } },
        { runValidators: true },
      ),
    ),
  );
}

module.exports = { guardarJugador, eliminarJugador, actualizarElos, ACTIVA };
