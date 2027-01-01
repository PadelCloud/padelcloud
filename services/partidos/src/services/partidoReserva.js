const Partido = require('../models/partido');
const AppError = require('../errors/AppError');
const reservas = require('../clients/reservas');
const { prohibido } = require('./permisos');

/** Lo que un partido hace con su reserva: abrirla, cerrarla, cancelarla y mover jugadores (docs/partidos §2). */

const esError = (err, status, code) => err.status === status && (!code || err.code === code);
const conflicto = () => new AppError(409, 'CONFLICT', 'Esta reserva ya tiene un partido');
const sinEfectos = async () => {};

/** La reserva tiene que ser de quien la usa, estar confirmada y no haber empezado. */
function comprobarReserva(reserva, usuarioId) {
  if (String(reserva.jugadorId) !== usuarioId) throw prohibido('La reserva del partido tiene que ser tuya');
  if (reserva.estado !== 'confirmada' || yaEmpezada(reserva)) {
    throw new AppError(409, 'INVALID_STATE', 'La reserva está cancelada o ya ha empezado');
  }
}

const yaEmpezada = (reserva) => new Date(reserva.inicio) <= new Date();

const cambiarApertura = (reserva, abierta, ctx) => reservas.actualizar(reserva.id, { ...reserva, abierta }, ctx);

/** Para deshacer: si falla, solo se registra, porque ya se está devolviendo otro error. */
async function intentar(descripcion, accion, ctx) {
  try {
    await accion();
  } catch (err) {
    console.error(`[${ctx.requestId}] No se ha podido ${descripcion}: ${err.message}`);
  }
}

/** Si el partido no se ha podido guardar, la reserva vuelve a cerrarse. */
const cerrarTrasFallo = (reserva, ctx) =>
  intentar(`volver a cerrar la reserva ${reserva.id}`, () => cambiarApertura(reserva, false, ctx), ctx);

const seUnieron = (partido) => {
  const deLaReserva = new Set(partido.jugadoresReserva.map(String));
  return partido.jugadores.map(String).filter((id) => !deLaReserva.has(id));
};

/**
 * Cierra la reserva y quita a quienes se unieron por el partido. La reserva no se borra: es del organizador.
 * Si ya no existe, o está cancelada o empezada (409 INVALID_STATE), no hay nada que deshacer.
 */
async function liberarReserva(partido, ctx) {
  try {
    const reserva = await reservas.obtener(partido.reservaId, ctx);
    await cambiarApertura(reserva, false, ctx);
    for (const jugadorId of seUnieron(partido)) {
      await reservas.quitarJugador(reserva.id, jugadorId, ctx);
    }
  } catch (err) {
    if (!esError(err, 404) && !esError(err, 409, 'INVALID_STATE')) throw err;
  }
}

const estaCancelada = (reserva) => reserva.estado !== 'confirmada';

/**
 * Cancela la reserva («Al cancelar»). Si ya no existe o ya estaba cancelada, cuenta como hecho.
 * Un 409 INVALID_STATE puede ser porque ya estaba cancelada (también por un reintento) o porque ya ha empezado:
 * solo en el segundo caso se devuelve el error.
 */
async function cancelarReserva(reservaId, ctx) {
  try {
    const reserva = await reservas.obtener(reservaId, ctx);
    if (estaCancelada(reserva)) return;
    await reservas.actualizar(reserva.id, { ...reserva, estado: 'cancelada' }, ctx);
  } catch (err) {
    if (esError(err, 404)) return;
    const quizaCancelada = esError(err, 409, 'INVALID_STATE');
    if (!quizaCancelada || !estaCancelada(await reservas.obtener(reservaId, ctx))) throw err;
  }
}

/**
 * Solo se registra el resultado de una reserva confirmada que ya ha empezado. Desde ese momento Reservas no deja
 * cancelarla, así que un partido `jugado` nunca se queda con la reserva cancelada por una petición simultánea.
 */
async function comprobarEmpezada(reservaId, ctx) {
  const reserva = await reservas.obtener(reservaId, ctx);
  if (estaCancelada(reserva) || !yaEmpezada(reserva)) {
    throw new AppError(409, 'INVALID_STATE', 'No se puede registrar el resultado: la reserva está cancelada o aún no ha empezado');
  }
}

/**
 * Quita y añade jugadores en la reserva con el JWT de su creador. Devuelve la función que lo deshace;
 * si falla a medias, lo deshace aquí mismo y propaga el error.
 */
async function cambiarJugadores(reservaId, { quitar = [], anadir = [] }, ctx) {
  const hechos = [];
  const deshacer = async () => {
    for (const { descripcion, accion } of hechos.reverse()) await intentar(descripcion, accion, ctx);
  };
  const deshacerAlta = (id) => ({ descripcion: `quitar a ${id} de la reserva`, accion: () => reservas.quitarJugador(reservaId, id, ctx) });
  const deshacerBaja = (id) => ({ descripcion: `devolver a ${id} a la reserva`, accion: () => reservas.anadirJugador(reservaId, id, ctx) });

  async function alta(id) {
    try {
      await reservas.anadirJugador(reservaId, id, ctx);
    } catch (err) {
      // Con un timeout, Reservas puede haberlo guardado: también se deshace (404 cuenta como hecho).
      if (esError(err, 503)) hechos.push(deshacerAlta(id));
      throw err;
    }
    hechos.push(deshacerAlta(id));
  }

  try {
    for (const id of quitar) {
      await reservas.quitarJugador(reservaId, id, ctx);
      hechos.push(deshacerBaja(id));
    }
    for (const id of anadir) await alta(id);
  } catch (err) {
    await deshacer();
    throw err;
  }
  return deshacer;
}

/**
 * Pone en la reserva a los jugadores de un partido de torneo, para que les lleguen los emails.
 * Se compara con lo que hay en Reservas, no con el partido: así repetir un PUT cortado a medias lo completa.
 * Si ya ha empezado, Reservas no admite cambios y ya no hay nada que avisar: solo cambia el partido.
 */
async function sincronizarJugadores(partido, idsAntes, ctx) {
  const reserva = await reservas.obtener(partido.reservaId, ctx);
  if (!estaCancelada(reserva) && yaEmpezada(reserva)) return sinEfectos;
  const enReserva = reserva.jugadores.map(String);
  const ids = partido.jugadores.map(String);
  const quitar = idsAntes.filter((id) => enReserva.includes(id) && !ids.includes(id));
  const anadir = ids.filter((id) => !enReserva.includes(id));
  return cambiarJugadores(reserva.id, { quitar, anadir }, ctx);
}

/** `false` si Reservas no le deja verla (403): solo la ven sus jugadores, el creador y el club. */
async function estaEnReserva(reservaId, jugadorId, ctx) {
  try {
    const reserva = await reservas.obtener(reservaId, ctx);
    return reserva.jugadores.map(String).includes(jugadorId);
  } catch (err) {
    if (esError(err, 403)) return false;
    throw err;
  }
}

/** Si otra petición suya (doble clic) ya lo ha metido en el partido, no se le quita de la reserva. */
async function deshacerUnion(reservaId, jugadorId, ctx) {
  const yaJuega = await Partido.exists({ reservaId, jugadores: jugadorId }).catch(() => null);
  if (yaJuega) return;
  await intentar(`quitar a ${jugadorId} de la reserva ${reservaId}`, () => reservas.quitarJugador(reservaId, jugadorId, ctx), ctx);
}

/**
 * Une a un jugador a la reserva con su JWT y la clave interna. Devuelve la función que lo deshace.
 * - 409 CONFLICT: puede ser que ya estuviera dentro (un intento anterior que se cortó). Entonces cuenta como hecho,
 *   y no se deshace, porque el alta no es de esta petición.
 * - 503: con un timeout, Reservas puede haberlo guardado; se deshace para que no ocupe una plaza sin jugar el partido.
 */
async function unirAReserva(reservaId, jugadorId, ctx) {
  const deshacer = () => deshacerUnion(reservaId, jugadorId, ctx);
  try {
    await reservas.unirJugador(reservaId, jugadorId, ctx);
    return deshacer;
  } catch (err) {
    if (esError(err, 503)) await deshacer();
    if (esError(err, 409, 'CONFLICT') && (await estaEnReserva(reservaId, jugadorId, ctx))) return sinEfectos;
    throw err;
  }
}

/**
 * Nadie se sale de un partido que ya ha empezado: volvería a `abierto` y no se podría registrar el resultado.
 * Si la reserva ya no existe (404), o quien se sale ya no está en ella (403, un intento anterior que se cortó),
 * no hay nada que comprobar.
 */
async function comprobarSinEmpezar(reservaId, ctx) {
  try {
    const reserva = await reservas.obtener(reservaId, ctx);
    if (estaCancelada(reserva) || !yaEmpezada(reserva)) return;
  } catch (err) {
    if (esError(err, 403) || esError(err, 404)) return;
    throw err;
  }
  throw new AppError(409, 'INVALID_STATE', 'El partido ya ha empezado: nadie se puede salir');
}

/** Saca a un jugador de la reserva. La de un partido aplazado ya está cancelada: no hace falta mirar si ha empezado. */
async function sacarDeReserva({ estado, reservaId }, jugadorId, ctx) {
  if (estado !== 'aplazado') await comprobarSinEmpezar(reservaId, ctx);
  await reservas.quitarJugador(reservaId, jugadorId, ctx);
}

/** La reserva nueva es del mismo club y no trae a nadie que no juegue el partido (ocuparía una plaza). */
function comprobarReservaNueva(reserva, partido, usuario) {
  comprobarReserva(reserva, usuario.id);
  if (String(reserva.clubId) !== String(partido.clubId)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Los datos no son válidos', [
      { field: 'reservaId', message: 'La reserva nueva tiene que ser del mismo club' },
    ]);
  }
  const ids = partido.jugadores.map(String);
  if (!reserva.jugadores.every((id) => ids.includes(String(id)))) {
    throw new AppError(409, 'CONFLICT', 'En la reserva nueva hay jugadores que no son del partido');
  }
}

/**
 * Reprograma un partido aplazado en otra reserva: mete en ella a los jugadores y la abre
 * (la de un torneo no: a sus jugadores los pone el club). Devuelve la función que lo deshace.
 */
async function moverAReservaNueva(partido, usuario, ctx) {
  if (await Partido.exists({ reservaId: partido.reservaId })) throw conflicto();
  const reserva = await reservas.obtener(partido.reservaId, ctx);
  comprobarReservaNueva(reserva, partido, usuario);
  const enReserva = reserva.jugadores.map(String);
  const anadir = partido.jugadores.map(String).filter((id) => !enReserva.includes(id));
  const deshacerAltas = await cambiarJugadores(reserva.id, { anadir }, ctx);
  partido.jugadoresReserva = enReserva;
  partido.inicio = reserva.inicio;
  if (partido.torneoId) return deshacerAltas;

  const deshacer = async () => {
    await cerrarTrasFallo(reserva, ctx);
    await deshacerAltas();
  };
  try {
    await cambiarApertura(reserva, true, ctx);
  } catch (err) {
    await deshacer();
    throw err;
  }
  return deshacer;
}

module.exports = {
  conflicto,
  sinEfectos,
  comprobarReserva,
  cambiarApertura,
  cerrarTrasFallo,
  liberarReserva,
  cancelarReserva,
  comprobarEmpezada,
  sincronizarJugadores,
  unirAReserva,
  sacarDeReserva,
  moverAReservaNueva,
};
