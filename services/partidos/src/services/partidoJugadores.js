const { MAX_JUGADORES } = require('../models/partido');
const JugadorMV = require('../models/jugadorMV');
const AppError = require('../errors/AppError');
const { encajaNivel } = require('../models/partidoNivel');
const { esFinal } = require('../models/partidoEstados');
const { ACTIVA } = require('./jugadoresMV');
const { obtener, puedeGestionar } = require('./partidos');
const { unirAReserva, sacarDeReserva } = require('./partidoReserva');
const { prohibido } = require('./permisos');
const { repetirSiCambia } = require('./concurrencia');

/** Unirse a un partido y salir de él (docs/partidos §2, «Unirse y salir»). Primero Reservas y después el partido. */

// Como mucho compiten por el partido los tres huecos libres y alguna baja o un PUT.
const INTENTOS = 5;

const conflicto = (message) => new AppError(409, 'CONFLICT', message);
const estadoInvalido = (message) => new AppError(409, 'INVALID_STATE', message);
const juega = (partido, jugadorId) => partido.jugadores.some((id) => String(id) === jugadorId);

/** El id de la URL, como lo guarda Mongo (en minúsculas), para compararlo con los del partido y del JWT. */
function idDeLaRuta(jugadorId) {
  if (!/^[0-9a-f]{24}$/i.test(jugadorId)) {
    throw new AppError(400, 'INVALID_ID', 'El identificador no tiene un formato válido', [
      { field: 'jugadorId', message: 'Debe ser un ObjectId' },
    ]);
  }
  return jugadorId.toLowerCase();
}

/** Sin nivel objetivo entra cualquiera. Si no conocemos su nivel no se puede comprobar, y no se le deja pasar. */
async function comprobarNivel({ nivelObjetivo }, jugadorId) {
  if (nivelObjetivo == null) return;
  const ficha = await JugadorMV.findOne({ jugadorId, ...ACTIVA });
  if (!ficha) {
    throw new AppError(503, 'SERVICE_UNAVAILABLE', 'Todavía no tenemos tu nivel, inténtalo en unos minutos');
  }
  if (!encajaNivel(nivelObjetivo, ficha.nivel)) {
    throw prohibido(`Tu nivel (${ficha.nivel}) no encaja con el del partido (${nivelObjetivo})`);
  }
}

async function comprobarAlta(partido, jugadorId) {
  if (partido.torneoId) throw prohibido('A los jugadores de un partido de torneo los pone el club');
  if (partido.estado === 'completo') throw conflicto('El partido ya está completo');
  if (partido.estado !== 'abierto') throw estadoInvalido(`No te puedes unir a un partido ${partido.estado}`);
  await comprobarNivel(partido, jugadorId);
}

/** Guarda el alta. Si otra petición del mismo jugador (doble clic) ya lo ha metido, no hay nada que cambiar. */
async function guardarAlta(id, jugadorId) {
  const partido = await obtener(id);
  if (juega(partido, jugadorId)) return partido;
  await comprobarAlta(partido, jugadorId);
  partido.jugadores.push(jugadorId);
  if (partido.jugadores.length === MAX_JUGADORES) partido.estado = 'completo';
  return partido.save();
}

/** POST /partidos/{id}/jugadores: se une quien hace la petición. Si no se puede guardar, sale otra vez de la reserva. */
async function unirse(id, usuario, ctx) {
  const partido = await obtener(id);
  if (juega(partido, usuario.id)) throw conflicto('Ya estás en este partido');
  await comprobarAlta(partido, usuario.id);
  const deshacer = await unirAReserva(partido.reservaId, usuario.id, ctx);
  try {
    return await repetirSiCambia(() => guardarAlta(id, usuario.id), INTENTOS);
  } catch (err) {
    await deshacer();
    throw err;
  }
}

function comprobarBaja(partido, jugadorId) {
  if (String(partido.organizadorId) === jugadorId) {
    throw conflicto('El organizador no puede salirse: si no va a jugar, que cancele el partido');
  }
  if (!juega(partido, jugadorId)) throw new AppError(404, 'NOT_FOUND', 'El jugador no está en el partido');
  if (esFinal(partido.estado)) throw estadoInvalido(`Un partido ${partido.estado} ya no se puede modificar`);
}

async function guardarBaja(id, jugadorId) {
  const partido = await obtener(id);
  comprobarBaja(partido, jugadorId);
  partido.jugadores.pull(jugadorId);
  // Si vuelve a unirse será por el partido: al borrarlo, también hay que quitarlo de la reserva.
  partido.jugadoresReserva.pull(jugadorId);
  if (partido.estado === 'completo') partido.estado = 'abierto';
  await partido.save();
}

/**
 * DELETE /partidos/{id}/jugadores/{jugadorId}: uno mismo, el organizador o el admin_club del club.
 * Si se corta después de salir de la reserva, repetirlo lo termina: en Reservas, 404 cuenta como hecho.
 */
async function salir(id, idRuta, usuario, ctx) {
  const jugadorId = idDeLaRuta(idRuta);
  const partido = await obtener(id);
  if (jugadorId !== usuario.id && !puedeGestionar(partido, usuario)) {
    throw prohibido('Solo el organizador o el club pueden quitar a otro jugador');
  }
  comprobarBaja(partido, jugadorId);
  await sacarDeReserva(partido, jugadorId, ctx);
  await repetirSiCambia(() => guardarBaja(id, jugadorId), INTENTOS);
}

module.exports = { unirse, salir };
