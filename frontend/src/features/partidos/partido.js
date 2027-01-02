// Funciones puras sobre un partido: quién es quién y qué puede hacer (docs/partidos §2). Quien decide es el servicio;
// aquí solo se usa para no ofrecer botones que van a fallar.
import { fueraDeNivel } from './nivel.js';

export const MAX_JUGADORES = 4;
const ACTIVOS = ['abierto', 'completo'];

export const juega = (partido, userId) => partido.jugadores.includes(userId);
export const esOrganizador = (partido, userId) => partido.organizadorId === userId;
export const plazasLibres = (partido) => MAX_JUGADORES - partido.jugadores.length;
/** Los partidos antiguos no tienen `inicio`: cuentan como no empezados y decide el servicio */
export const haEmpezado = (partido, now = new Date()) => Boolean(partido.inicio) && new Date(partido.inicio) <= now;

/** El organizador o el admin_club del club del partido */
export function puedeGestionar(partido, user) {
  if (user.rol === 'admin_club') return Boolean(user.clubId) && user.clubId === partido.clubId;
  return esOrganizador(partido, user.sub);
}

export const puedeRegistrarResultado = (partido, user, now) =>
  partido.estado === 'completo' && haEmpezado(partido, now) && puedeGestionar(partido, user);

/** Un partido aplazado se cancela aunque haya pasado su hora: su reserva ya no existe */
export function puedeCancelar(partido, user, now) {
  const aTiempo = partido.estado === 'aplazado' || (ACTIVOS.includes(partido.estado) && !haEmpezado(partido, now));
  return aTiempo && puedeGestionar(partido, user);
}

export function puedeSalir(partido, user, now) {
  if (!juega(partido, user.sub) || esOrganizador(partido, user.sub)) return false;
  return partido.estado === 'aplazado' || (ACTIVOS.includes(partido.estado) && !haEmpezado(partido, now));
}

/**
 * Por qué no se puede unir: 'rol', 'dentro', 'torneo', 'completo', 'cerrado' (jugado, aplazado o cancelado), 'empezado'
 * o 'nivel'. null si puede intentarlo.
 */
export function motivoNoUnirse(partido, user, nivel, now) {
  if (user.rol !== 'jugador') return 'rol';
  if (juega(partido, user.sub)) return 'dentro';
  if (partido.torneoId) return 'torneo';
  if (!ACTIVOS.includes(partido.estado)) return 'cerrado';
  if (haEmpezado(partido, now)) return 'empezado';
  if (partido.estado === 'completo') return 'completo';
  return fueraDeNivel(partido.nivelObjetivo, nivel) ? 'nivel' : null;
}

/** Las reservas desde las que puedo abrir un partido: mías, confirmadas, sin empezar y que no estén ya abiertas */
export const reservasParaAbrir = (reservas, userId, now = new Date()) =>
  reservas
    .filter((r) => r.jugadorId === userId && r.estado === 'confirmada' && !r.abierta && new Date(r.inicio) > now)
    .sort((a, b) => new Date(a.inicio) - new Date(b.inicio));

const porInicio = (a, b) => new Date(a.inicio ?? 0) - new Date(b.inicio ?? 0);

/** Reparte «Mis partidos» en bloques, en el orden en que se enseñan */
export function agruparMios(partidos, now = new Date()) {
  const grupos = { sinResultado: [], proximos: [], aplazados: [], anteriores: [] };
  for (const p of partidos) {
    if (p.estado === 'aplazado') grupos.aplazados.push(p);
    else if (ACTIVOS.includes(p.estado) && !haEmpezado(p, now)) grupos.proximos.push(p);
    else if (p.estado === 'completo') grupos.sinResultado.push(p);
    else grupos.anteriores.push(p);
  }
  grupos.sinResultado.sort(porInicio);
  grupos.proximos.sort(porInicio);
  grupos.aplazados.sort(porInicio);
  grupos.anteriores.sort(porInicio).reverse();
  return grupos;
}

/** Nombre y nivel de un jugador del partido. `null` en los dos si Partidos no los tiene (cuenta borrada o recién creada). */
export const datosJugador = (partido, id) =>
  partido.datosJugadores?.find((j) => j.jugadorId === id) ?? { jugadorId: id, nombre: null, nivel: null };

/** A quien no tiene nombre se le llama «Jugador» */
export const nombreJugador = (partido, id) => datosJugador(partido, id).nombre ?? 'Jugador';

/** "Ana y Luis" */
export const nombresPareja = (ids, nombreDe) => ids.map((id) => nombreDe(id).split(' ')[0]).join(' y ');
