const { Error: MongooseError } = require('mongoose');
const AppError = require('../errors/AppError');
const { ESTADOS, puedePasar, esFinal } = require('../models/partidoEstados');
const { obtener, puedeGestionar } = require('./partidos');
const { registrarResultado } = require('./partidoElo');
const { exigirMatchmaking } = require('./matchmaking');
const { prohibido } = require('./permisos');
const { repetirSiCambia } = require('./concurrencia');
const {
  conflicto,
  sinEfectos,
  cancelarReserva,
  comprobarEmpezada,
  sincronizarJugadores,
  moverAReservaNueva,
} = require('./partidoReserva');

// Lo que reemplaza el PUT. El resto (club, organizador, torneo, eloPendiente, fechas) lo pone el servidor y se ignora.
const CAMPOS = ['reservaId', 'nivelObjetivo', 'jugadores', 'estado', 'resultado'];
const ESTADOS_ACTIVOS = ['abierto', 'completo'];
const DUPLICATE_KEY = 11000;

const estadoInvalido = (message) => new AppError(409, 'INVALID_STATE', message);

const foto = (partido) => ({
  estado: partido.estado,
  reservaId: String(partido.reservaId),
  jugadores: partido.jugadores.map(String),
});

/** Sin `reservaId` no hay cambio: de que falte ya avisa la validación. */
const cambiaReserva = (partido, antes) => Boolean(partido.reservaId) && String(partido.reservaId) !== antes.reservaId;

function mismosJugadores(partido, antes) {
  const ids = partido.jugadores.map(String);
  return ids.length === antes.jugadores.length && ids.every((id) => antes.jugadores.includes(id));
}

/** Transiciones que puede pedir un usuario (docs/partidos §2). `aplazado` solo lo pone el evento reserva.cancelada. */
function comprobarTransicion(partido, antes) {
  const { estado } = partido;
  if (!ESTADOS.includes(estado)) return; // Lo rechaza la validación con un 400.
  const reprograma = antes.estado === 'aplazado' && ESTADOS_ACTIVOS.includes(estado);
  if (cambiaReserva(partido, antes) && !reprograma) {
    throw estadoInvalido('La reserva solo se cambia al reprogramar un partido aplazado');
  }
  if (reprograma && !cambiaReserva(partido, antes)) {
    throw estadoInvalido('Para reprogramar un partido aplazado hace falta otra reserva');
  }
  if (estado !== antes.estado && (estado === 'aplazado' || !puedePasar(antes.estado, estado))) {
    throw estadoInvalido(`Un partido ${antes.estado} no puede pasar a ${estado}`);
  }
}

/** Con los datos ya validados: qué no se puede cambiar. */
function comprobarCambios(partido, antes) {
  if (esFinal(antes.estado)) throw estadoInvalido(`Un partido ${antes.estado} ya no se puede modificar`);
  if (!partido.torneoId && !mismosJugadores(partido, antes)) {
    throw new AppError(409, 'CONFLICT', 'Los jugadores solo cambian al unirse o salir (/partidos/{id}/jugadores)');
  }
}

/** Primero Reservas y después el partido: si Reservas falla, no cambia nada. Devuelve cómo deshacerlo. */
async function aplicarEnReservas(partido, antes, usuario, ctx) {
  if (partido.estado === 'cancelado') {
    // La reserva de un partido aplazado ya está cancelada.
    if (antes.estado !== 'aplazado') await cancelarReserva(partido.reservaId, ctx);
    return sinEfectos;
  }
  if (partido.estado === 'jugado') await comprobarEmpezada(partido.reservaId, ctx);
  if (cambiaReserva(partido, antes)) return moverAReservaNueva(partido, usuario, ctx);
  if (!mismosJugadores(partido, antes)) return sincronizarJugadores(partido, antes.jugadores, ctx);
  return sinEfectos;
}

async function guardar(partido, deshacer) {
  try {
    await partido.save();
  } catch (err) {
    // Otra petición se ha adelantado: lo hecho en Reservas puede ser ya suyo y no se deshace.
    if (err instanceof MongooseError.VersionError) throw err;
    if (err.code === DUPLICATE_KEY) throw conflicto();
    await deshacer();
    throw err;
  }
}

async function aplicar(id, datos, usuario, ctx) {
  const partido = await obtener(id);
  if (!puedeGestionar(partido, usuario)) throw prohibido('Solo el organizador o el club pueden modificar el partido');
  const antes = foto(partido);
  CAMPOS.forEach((campo) => partido.set(campo, datos?.[campo]));
  comprobarTransicion(partido, antes);
  await partido.validate();
  if (!partido.isModified()) return partido; // Repetir el mismo PUT no tiene efectos.
  comprobarCambios(partido, antes);
  // Reenviar el mismo nivel no consulta el plan: así se puede cancelar o jugar aunque el club haya bajado a Básico.
  if (partido.isModified('nivelObjetivo')) await exigirMatchmaking(partido, ctx);

  const seHaJugado = partido.estado === 'jugado';
  partido.eloPendiente = seHaJugado;
  await guardar(partido, await aplicarEnReservas(partido, antes, usuario, ctx));
  if (seHaJugado) await registrarResultado(partido, ctx);
  return partido;
}

/**
 * PUT /partidos/{id}: reemplazo completo e idempotente. Si otra petición cambia el partido a la vez, se repite una vez
 * con los datos nuevos: así dos PUT iguales simultáneos dan 200 y los efectos ocurren una sola vez.
 */
const reemplazar = (...args) => repetirSiCambia(() => aplicar(...args), 2);

module.exports = { reemplazar };
