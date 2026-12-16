const Partido = require('../models/partido');
const AppError = require('../errors/AppError');
const reservas = require('../clients/reservas');

const MAX_JUGADORES = 4;
const DUPLICATE_KEY = 11000;

const conflicto = () => new AppError(409, 'CONFLICT', 'Esta reserva ya tiene un partido');
const prohibido = (message) => new AppError(403, 'FORBIDDEN', message);
const esError = (err, status, code) => err.status === status && (!code || err.code === code);

/** Valida la entrada con las reglas del modelo antes de tocar Reservas (400 VALIDATION_ERROR). */
function validarApertura({ reservaId, nivelObjetivo }) {
  const error = new Partido({ reservaId, nivelObjetivo }).validateSync(['reservaId', 'nivelObjetivo']);
  if (error) throw error;
}

/** La reserva tiene que ser del organizador, estar confirmada y no haber empezado (docs/partidos §2). */
function comprobarReserva(reserva, organizadorId) {
  if (String(reserva.jugadorId) !== organizadorId) {
    throw prohibido('Solo puedes abrir un partido desde una reserva tuya');
  }
  if (reserva.estado !== 'confirmada' || new Date(reserva.inicio) <= new Date()) {
    throw new AppError(409, 'INVALID_STATE', 'La reserva está cancelada o ya ha empezado');
  }
}

const cambiarApertura = (reserva, abierta, ctx) => reservas.actualizar(reserva.id, { ...reserva, abierta }, ctx);

/** Si el partido no se ha podido guardar, la reserva vuelve a cerrarse. Si eso también falla, solo se registra. */
async function cerrarTrasFallo(reserva, ctx) {
  try {
    await cambiarApertura(reserva, false, ctx);
  } catch (err) {
    console.error(`[${ctx.requestId}] No se ha podido volver a cerrar la reserva ${reserva.id}: ${err.message}`);
  }
}

function nuevoPartido(reserva, { nivelObjetivo }, organizadorId) {
  const jugadores = reserva.jugadores ?? [organizadorId];
  return new Partido({
    reservaId: reserva.id,
    clubId: reserva.clubId,
    organizadorId,
    jugadores,
    jugadoresReserva: jugadores,
    nivelObjetivo,
    estado: jugadores.length >= MAX_JUGADORES ? 'completo' : 'abierto',
  });
}

async function guardarNuevo(partido, reserva, ctx) {
  try {
    return await partido.save();
  } catch (err) {
    // Doble clic: la otra petición ya ha guardado su partido y la reserva abierta es suya; no se cierra.
    if (err.code === DUPLICATE_KEY) throw conflicto();
    await cerrarTrasFallo(reserva, ctx);
    throw err;
  }
}

/** POST /partidos: abre un partido desde una reserva del organizador (docs/partidos §2, «Abrir un partido»). */
async function abrir(datos, usuario, ctx) {
  validarApertura(datos);
  if (await Partido.exists({ reservaId: datos.reservaId })) throw conflicto();
  const reserva = await reservas.obtener(datos.reservaId, ctx);
  comprobarReserva(reserva, usuario.id);
  await cambiarApertura(reserva, true, ctx);
  return guardarNuevo(nuevoPartido(reserva, datos, usuario.id), reserva, ctx);
}

async function listar({ limit, offset }) {
  const [items, total] = await Promise.all([
    Partido.find().sort({ creadoEn: -1, _id: -1 }).skip(offset).limit(limit),
    Partido.countDocuments(),
  ]);
  return { items, total };
}

async function obtener(id) {
  const partido = await Partido.findById(id);
  if (!partido) throw new AppError(404, 'NOT_FOUND', 'El partido no existe');
  return partido;
}

function puedeGestionar(partido, usuario) {
  if (usuario.rol === 'admin_club') return String(partido.clubId) === usuario.clubId;
  return String(partido.organizadorId) === usuario.id;
}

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

/**
 * DELETE /partidos/{id}: solo el organizador o el admin_club del club. Si Reservas falla, el partido no se borra.
 * Un partido jugado no se borra: su resultado ya cuenta en el ELO y en el ranking del club.
 */
async function borrar(id, usuario, ctx) {
  const partido = await obtener(id);
  if (!puedeGestionar(partido, usuario)) throw prohibido('Solo el organizador o el club pueden borrar el partido');
  if (partido.estado === 'jugado') {
    throw new AppError(409, 'INVALID_STATE', 'Un partido jugado no se puede borrar: su resultado ya cuenta en el ranking');
  }
  await liberarReserva(partido, ctx);
  await partido.deleteOne();
}

module.exports = { abrir, listar, obtener, borrar };
