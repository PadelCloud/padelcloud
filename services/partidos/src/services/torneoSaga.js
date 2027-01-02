const promClient = require('prom-client');
const Torneo = require('../models/torneo');
const Partido = require('../models/partido');
const AppError = require('../errors/AppError');
const reservas = require('../clients/reservas');
const space = require('../clients/space');
const torneos = require('./torneos');
const { register } = require('../middlewares/metrics');

/**
 * Saga «crear torneo» (comunicacion.md §10, docs/partidos/README.md «Crear torneo (saga)»):
 * 1. SPACE: cabe un torneo más en el plan del club → se consume 1 de `torneosMes`.
 * 2. Se guarda el torneo `pendiente`.
 * 3. Una reserva por partido (`POST /reservas` con el JWT del admin), 4 a la vez, apuntando cada una en el torneo.
 * 4. Si van todas: un `Partido` por reserva y el torneo pasa a `confirmado`.
 *    Si falla una: `DELETE` de las creadas, torneo `rechazado` con su motivo y `revert` del consumo en SPACE.
 */

const FUNCIONALIDAD = 'torneos';
const LIMITE = 'torneosMes';
// Errores de Reservas con sentido para el usuario: rechazan el torneo y se responde 201 con el estado final.
// El resto (Reservas caído, fallo de integración) también lo rechaza, pero se devuelve el error (503, 500).
const RECHAZOS_DE_RESERVAS = new Set([400, 403, 404, 409]);
// Reservas a la vez: un cuadro grande cabe en el timeout del gateway sin cargar de golpe a Reservas.
const RESERVAS_A_LA_VEZ = 4;

// Cómo acaba cada saga, para el panel (T51). Las series nacen a 0 para que `increase()` vea la primera.
const RESULTADOS_SAGA = ['confirmado', 'rechazado', 'sin_plan', 'borrado', 'error'];
const sagas = new promClient.Counter({
  name: 'torneos_saga_total',
  help: 'Sagas de crear torneo por resultado: confirmado, rechazado (Reservas rechaza una reserva), sin_plan, borrado o error (503/500)',
  labelNames: ['resultado'],
  registers: [register],
});
RESULTADOS_SAGA.forEach((resultado) => sagas.inc({ resultado }, 0));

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

async function reservarPartido(torneo, indice, ctx) {
  let reserva;
  try {
    reserva = await reservas.crear(datosReserva(torneo, torneo.partidos[indice]), ctx);
  } catch (err) {
    throw Object.assign(err, { partido: indice + 1 });
  }
  await apuntarReserva(torneo, indice, reserva.id);
}

/** El fallo que se cuenta: el torneo borrado y, si no, el del primer partido del cuadro que ha fallado. */
const fallosPorPartido = (a, b) => (a.partido ?? Infinity) - (b.partido ?? Infinity);
const primerFallo = (fallos) => fallos.find((err) => err instanceof TorneoBorrado) ?? fallos.sort(fallosPorPartido)[0];

/**
 * Paso 3: una reserva por partido, como mucho `RESERVAS_A_LA_VEZ` a la vez. Tras el primer fallo no se pide
 * ninguna más, pero se espera a las que ya estaban en marcha para que queden apuntadas y se puedan liberar.
 */
async function reservarPartidos(torneo, ctx) {
  const fallos = [];
  let siguiente = 0;
  const reservarHastaQueFalle = async () => {
    while (fallos.length === 0 && siguiente < torneo.partidos.length) {
      const indice = siguiente++;
      await reservarPartido(torneo, indice, ctx).catch((err) => fallos.push(err));
    }
  };
  await Promise.all(Array.from({ length: RESERVAS_A_LA_VEZ }, reservarHastaQueFalle));
  if (fallos.length > 0) throw primerFallo(fallos);
}

/** Paso 4 (todo bien): los partidos del torneo, sin jugadores (los pone el admin con PUT, T12), y `confirmado`. */
async function confirmar(torneo, organizadorId) {
  await Partido.insertMany(
    torneo.partidos.map(({ reservaId, inicio }) => ({
      reservaId,
      inicio,
      clubId: torneo.clubId,
      organizadorId,
      torneoId: torneo._id,
      jugadores: [],
    })),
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

/**
 * Guarda el torneo `rechazado` con su motivo y las reservas que no se han podido liberar, si sigue `pendiente`.
 * Devuelve null si se ha borrado mientras tanto, como `confirmar`.
 */
function guardarRechazo(torneo, err) {
  const reservasQueQuedan = Object.fromEntries(torneo.partidos.map((p, i) => [`partidos.${i}.reservaId`, p.reservaId]));
  return Torneo.findOneAndUpdate(
    { _id: torneo._id, estado: 'pendiente' },
    { $set: { estado: 'rechazado', motivoRechazo: motivo(err), ...reservasQueQuedan } },
    { returnDocument: 'after' },
  );
}

/**
 * Deshace la saga: compensa, devuelve el consumo y deja el torneo `rechazado`. Un rechazo de Reservas acaba en
 * 201 `rechazado`; si el torneo se ha borrado mientras tanto, 409; cualquier otro fallo se propaga.
 */
async function deshacer(torneo, err, consumptionId, ctx) {
  await compensar(torneo, ctx);
  await devolverCupo(torneo, consumptionId, ctx);
  const rechazado = err instanceof TorneoBorrado ? null : await guardarRechazo(torneo, err);
  if (!rechazado) throw new AppError(409, 'CONFLICT', 'El torneo se ha borrado mientras se reservaban sus pistas');
  if (!(err.partido && RECHAZOS_DE_RESERVAS.has(err.status))) throw err;
  return rechazado;
}

/** El resultado de una saga que no ha llegado a su estado final: sin cupo en el plan, borrado a mitad o un fallo. */
function resultadoDeError(err) {
  if (err.code === 'FEATURE_NOT_IN_PLAN' || err.code === 'PLAN_LIMIT_EXCEEDED') return 'sin_plan';
  if (err.status === 409 && err.code === 'CONFLICT') return 'borrado';
  return 'error';
}

/** Ejecuta la saga y cuenta cómo acaba. */
async function contarSaga(saga) {
  try {
    const torneo = await saga();
    sagas.inc({ resultado: torneo.estado });
    return torneo;
  } catch (err) {
    sagas.inc({ resultado: resultadoDeError(err) });
    throw err;
  }
}

/** POST /torneos: crea el torneo y responde con su estado final (`confirmado` o `rechazado`). */
async function crear(datos, usuario, ctx) {
  const torneo = torneos.nuevo(datos, usuario);
  await torneo.validate(); // 400 antes de gastar una consulta a SPACE
  return contarSaga(() => ejecutar(torneo, usuario, ctx));
}

/** Los pasos 1 a 4 de la saga, con el torneo ya validado. */
async function ejecutar(torneo, usuario, ctx) {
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
