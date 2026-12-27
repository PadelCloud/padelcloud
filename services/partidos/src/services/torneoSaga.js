const Torneo = require('../models/torneo');
const Partido = require('../models/partido');
const AppError = require('../errors/AppError');
const reservas = require('../clients/reservas');
const space = require('../clients/space');
const torneos = require('./torneos');

/**
 * Saga «crear torneo» (comunicacion.md §10, docs/partidos/README.md «Crear torneo (saga)»):
 * 1. SPACE: cabe un torneo más en el plan del club → se consume 1 de `torneosMes`.
 * 2. Se guarda el torneo `pendiente`.
 * 3. Una reserva por partido (`POST /reservas` con el JWT del admin), apuntando cada una en el torneo.
 * 4. Si van todas: un `Partido` por reserva y el torneo pasa a `confirmado`.
 *    Si falla una: `DELETE` de las creadas, torneo `rechazado` con su motivo y `revert` del consumo en SPACE.
 */

const FUNCIONALIDAD = 'torneos';
const LIMITE = 'torneosMes';
// Errores de Reservas con sentido para el usuario: rechazan el torneo y se responde 201 con el estado final.
// El resto (Reservas caído, fallo de integración) también lo rechaza, pero se devuelve el error (503, 500).
const RECHAZOS_DE_RESERVAS = new Set([400, 403, 404, 409]);

/** El torneo se ha borrado (`DELETE /torneos/{id}`) mientras la saga reservaba sus pistas. */
class TorneoBorrado extends Error {}

/** Paso 1: si cabe un torneo más en el plan del club, lo consume (infra/pricing/README.md §4). */
async function consumirCupo(clubId, ctx) {
  const { cabe, limite, consumptionId } = await space.consumir(clubId, FUNCIONALIDAD, LIMITE, ctx);
  if (cabe) return consumptionId;
  if (limite === 0) throw new AppError(403, 'FEATURE_NOT_IN_PLAN', 'El plan de tu club no incluye torneos');
  throw new AppError(403, 'PLAN_LIMIT_EXCEEDED', 'Has llegado al límite de torneos al mes de tu plan', [
    { field: LIMITE, message: `Tu plan permite ${limite} torneos al mes y ya los has creado` },
  ]);
}

/** Deshace el consumo de SPACE. Si no se puede, solo se registra: el torneo no sale adelante igualmente. */
async function devolverCupo(torneo, consumptionId, ctx) {
  if (!consumptionId) return;
  try {
    await space.revertir(String(torneo.clubId), FUNCIONALIDAD, consumptionId, ctx);
  } catch (err) {
    console.error(`[${ctx.requestId}] Torneo ${torneo.id}: no se ha podido devolver el consumo ${consumptionId} de torneosMes: ${err.message}`);
  }
}

/** Paso 2. Si falla el guardado, el consumo se devuelve. */
async function guardarPendiente(torneo, consumptionId, ctx) {
  try {
    await torneo.save();
  } catch (err) {
    await devolverCupo(torneo, consumptionId, ctx);
    throw err;
  }
}

/** Apunta la reserva en el torneo guardado, para poder liberarla aunque la saga se corte. Si ya no está, para. */
async function apuntarReserva(torneo, indice, reservaId) {
  torneo.partidos[indice].reservaId = reservaId;
  const { matchedCount } = await Torneo.updateOne(
    { _id: torneo._id, estado: 'pendiente' },
    { $set: { [`partidos.${indice}.reservaId`]: reservaId } },
  );
  if (matchedCount === 0) throw new TorneoBorrado();
}

const datosReserva = (torneo, { pistaId, inicio, fin }) => ({
  clubId: String(torneo.clubId),
  pistaId: String(pistaId),
  inicio: inicio.toISOString(),
  fin: fin.toISOString(),
});

/** Paso 3: una reserva por partido, en orden. Para en la primera que falla y apunta qué partido era. */
async function reservarPartidos(torneo, ctx) {
  for (const [indice, partido] of torneo.partidos.entries()) {
    let reserva;
    try {
      reserva = await reservas.crear(datosReserva(torneo, partido), ctx);
    } catch (err) {
      throw Object.assign(err, { partido: indice + 1 });
    }
    await apuntarReserva(torneo, indice, reserva.id);
  }
}

/** Paso 4 (todo bien): los partidos del torneo, sin jugadores (los pone el admin con PUT, T12), y `confirmado`. */
async function confirmar(torneo, organizadorId) {
  await Partido.insertMany(
    torneo.partidos.map(({ reservaId }) => ({ reservaId, clubId: torneo.clubId, organizadorId, torneoId: torneo._id, jugadores: [] })),
  );
  const confirmado = await Torneo.findOneAndUpdate(
    { _id: torneo._id, estado: 'pendiente' },
    { estado: 'confirmado' },
    { returnDocument: 'after' },
  );
  if (!confirmado) throw new TorneoBorrado();
  return confirmado;
}

/**
 * Compensación: borra los partidos que se hayan creado y libera las reservas (404 cuenta como hecho).
 * Una reserva que no se puede liberar se queda apuntada en el torneo y en el log: `DELETE /torneos/{id}` la libera.
 */
async function compensar(torneo, ctx) {
  await Partido.deleteMany({ torneoId: torneo._id });
  for (const partido of torneo.partidos.filter((p) => p.reservaId)) {
    try {
      await reservas.borrar(partido.reservaId, ctx);
      partido.reservaId = null;
    } catch (err) {
      console.error(
        `[${ctx.requestId}] Saga del torneo ${torneo.id}: no se ha podido liberar la reserva ${partido.reservaId} (${err.message}). ` +
          `Se queda en el torneo para liberarla con DELETE /torneos/${torneo.id}`,
      );
    }
  }
}

function motivo(err) {
  if (!err.partido) return 'No se ha podido confirmar el torneo por un error interno';
  const message = err instanceof AppError ? err.message : 'Error interno';
  return `No se ha podido reservar el partido ${err.partido}: ${message} (${err.code ?? 'INTERNAL_ERROR'})`;
}

async function rechazar(torneo, err, consumptionId, ctx) {
  await compensar(torneo, ctx);
  torneo.set({ estado: 'rechazado', motivoRechazo: motivo(err) });
  await torneo.save();
  await devolverCupo(torneo, consumptionId, ctx);
}

/** Deshace la saga. Un rechazo de Reservas acaba en 201 `rechazado`; cualquier otro fallo se propaga. */
async function deshacer(torneo, err, consumptionId, ctx) {
  if (err instanceof TorneoBorrado) {
    await compensar(torneo, ctx);
    await devolverCupo(torneo, consumptionId, ctx);
    throw new AppError(409, 'CONFLICT', 'El torneo se ha borrado mientras se reservaban sus pistas');
  }
  await rechazar(torneo, err, consumptionId, ctx);
  if (!(err.partido && RECHAZOS_DE_RESERVAS.has(err.status))) throw err;
  return torneo;
}

/** POST /torneos: crea el torneo y responde con su estado final (`confirmado` o `rechazado`). */
async function crear(datos, usuario, ctx) {
  const torneo = torneos.nuevo(datos, usuario);
  await torneo.validate(); // 400 antes de gastar una consulta a SPACE
  const consumptionId = await consumirCupo(String(torneo.clubId), ctx);
  await guardarPendiente(torneo, consumptionId, ctx);
  try {
    await reservarPartidos(torneo, ctx);
    return await confirmar(torneo, usuario.id);
  } catch (err) {
    return deshacer(torneo, err, consumptionId, ctx);
  }
}

module.exports = { crear };
