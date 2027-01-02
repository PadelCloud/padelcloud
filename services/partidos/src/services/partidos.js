const Partido = require('../models/partido');
const AppError = require('../errors/AppError');
const reservas = require('../clients/reservas');
const { rangoNivel } = require('../models/partidoNivel');
const { conMatchmaking, exigirMatchmaking } = require('./matchmaking');
const { esAdminDelClub, prohibido } = require('./permisos');
const { conflicto, comprobarReserva, cambiarApertura, cerrarTrasFallo, liberarReserva } = require('./partidoReserva');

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
    inicio: reserva.inicio,
    organizadorId,
    jugadores,
    jugadoresReserva: jugadores,
    nivelObjetivo,
    estado: jugadores.length >= Partido.MAX_JUGADORES ? 'completo' : 'abierto',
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
  const partido = nuevoPartido(reserva, datos, usuario.id);
  await exigirMatchmaking(partido, ctx);
  await cambiarApertura(reserva, true, ctx);
  return guardarNuevo(partido, reserva, ctx);
}

/**
 * Los abiertos son a los que uno se puede unir: ni los que ya han empezado (o no tienen fecha, los anteriores a T49)
 * ni los de torneo, porque a sus jugadores los pone el club.
 * Con `nivel`, solo los que piden un nivel que encaja y son de un club con matchmaking en su plan.
 * Con `jugador`, solo los que juega, en cualquier estado si no se piden los abiertos.
 */
async function filtroListado({ abiertos, nivel, jugador }, ctx) {
  const deJugador = jugador === undefined ? {} : { jugadores: jugador };
  if (!abiertos) return deJugador;
  const deAbiertos = { ...deJugador, estado: 'abierto', torneoId: null, inicio: { $gt: new Date() } };
  if (nivel === undefined) return deAbiertos;
  const { min, max } = rangoNivel(nivel);
  const deSuNivel = { ...deAbiertos, nivelObjetivo: { $gte: min, $lte: max } };
  const clubes = await conMatchmaking(await Partido.distinct('clubId', deSuNivel), ctx);
  return { ...deSuNivel, clubId: { $in: clubes } };
}

/** GET /partidos. Sin `nivel` no se consulta SPACE. */
async function listar({ limit, offset, ...filtros }, ctx) {
  const filtro = await filtroListado(filtros, ctx);
  const [items, total] = await Promise.all([
    Partido.find(filtro).sort({ creadoEn: -1, _id: -1 }).skip(offset).limit(limit),
    Partido.countDocuments(filtro),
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
