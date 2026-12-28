const JugadorMV = require('../models/jugadorMV');
const AppError = require('../errors/AppError');

/** Lo que mantiene la `JugadorMV` a partir de los eventos (docs/ranking/README.md §4, comunicacion.md §8). */

const DUPLICATE_KEY = 11000;
const ACTIVA = { eliminado: { $ne: true } };

/** Solo las fichas sin fecha o con una anterior a `fecha`: así un evento atrasado no pisa uno más nuevo. */
const anteriorA = (campo, fecha) => ({ $or: [{ [campo]: null }, { [campo]: { $lt: fecha } }] });

const datosInvalidos = (message) => new AppError(400, 'VALIDATION_ERROR', message);

const guardarFicha = (filtro, cambios, runValidators) =>
  JugadorMV.updateOne(filtro, cambios, { upsert: true, runValidators });

/**
 * Crea la ficha si no existe o la actualiza si `filtro` la encuentra. Con `prefetch` 10, dos eventos del mismo jugador
 * pueden llegar a la vez sin ficha: los dos intentan crearla y el segundo choca con el índice único de `jugadorId`.
 * Entonces se repite una vez: la ficha ya existe y el filtro de fechas decide. Si vuelve a chocar, la ficha tiene datos
 * más nuevos (o está eliminada) y no hay nada que hacer (revisión de Juan en la #156).
 */
async function upsertSiProcede(filtro, cambios, { runValidators = true } = {}) {
  const ignorarSiDuplicado = (err) => {
    if (err.code !== DUPLICATE_KEY) throw err;
  };
  try {
    await guardarFicha(filtro, cambios, runValidators);
  } catch (err) {
    ignorarSiDuplicado(err);
    await guardarFicha(filtro, cambios, runValidators).catch(ignorarSiDuplicado);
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
  if (!elos.every((entrada) => Number.isFinite(entrada?.elo))) throw datosInvalidos('elo.actualizado con un elo que no es un número');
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
