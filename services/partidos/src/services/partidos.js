const Partido = require('../models/partido');
const AppError = require('../errors/AppError');
const reservas = require('../clients/reservas');
const { esAdminDelClub, prohibido } = require('./permisos');
const { conflicto, comprobarReserva, cambiarApertura, cerrarTrasFallo, liberarReserva } = require('./partidoReserva');

const MAX_JUGADORES = 4;
const DUPLICATE_KEY = 11000;

/** Valida la entrada con las reglas del modelo antes de tocar Reservas (400 VALIDATION_ERROR). */
function validarApertura({ reservaId, nivelObjetivo }) {
  const error = new Partido({ reservaId, nivelObjetivo }).validateSync(['reservaId', 'nivelObjetivo']);
  if (error) throw error;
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
  if (usuario.rol === 'admin_club') return esAdminDelClub(partido.clubId, usuario);
  return String(partido.organizadorId) === usuario.id;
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

module.exports = { abrir, listar, obtener, borrar, puedeGestionar };
