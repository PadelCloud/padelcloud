const promClient = require('prom-client');
const Partido = require('../models/partido');
const JugadorMV = require('../models/jugadorMV');
const { ACTIVA } = require('./jugadoresMV');
const { ganadora } = require('../models/partidoResultado');
const ranking = require('../clients/ranking');
const { publicar } = require('../events/publisher');
const { register } = require('../middlewares/metrics');

// ELO de los partidos jugados: `origen` resultado (el PUT) o reintento (el job); `resultado` calculado o pendiente.
const calculos = new promClient.Counter({
  name: 'elo_calculos_total',
  help: 'Cálculos de ELO con Ranking por origen (resultado, reintento) y resultado (calculado, pendiente)',
  labelNames: ['origen', 'resultado'],
  registers: [register],
});
for (const origen of ['resultado', 'reintento']) {
  for (const resultado of ['calculado', 'pendiente']) calculos.inc({ origen, resultado }, 0);
}

/**
 * Las dos parejas con los datos que pide `POST /elo`, en el orden de `jugadores` (comunicacion.md §7.4).
 * Un jugador eliminado cuenta como que no está: su ficha ya no tiene datos.
 */
async function parejasDe(partido) {
  const fichas = await JugadorMV.find({ jugadorId: { $in: partido.jugadores }, ...ACTIVA });
  const porId = new Map(fichas.map((ficha) => [String(ficha.jugadorId), ficha]));
  const jugadores = partido.jugadores.map((id) => {
    const ficha = porId.get(String(id));
    if (!ficha) throw new Error(`el jugador ${id} todavía no está en JugadorMV`);
    const { nombre, nivel, elo, ciudad } = ficha;
    return { jugadorId: String(id), nombre, nivel, elo, ciudad };
  });
  return [jugadores.slice(0, 2), jugadores.slice(2)];
}

async function calcularYPublicar(partido, ctx) {
  const datos = {
    partidoId: partido.id,
    clubId: String(partido.clubId),
    parejas: await parejasDe(partido),
    ganadora: ganadora(partido.resultado),
  };
  const { calculadoEn, elos } = await ranking.calcularElo(datos, ctx);
  void publicar('elo.actualizado', { partidoId: partido.id, elos }, { occurredAt: calculadoEn });
}

/**
 * Pide el ELO a Ranking y publica `elo.actualizado`. Nunca lanza: si algo falla, el partido sigue `jugado` con
 * `eloPendiente` y lo reintenta el job. Repetirlo no suma dos veces: la Lambda es idempotente por `partidoId`.
 */
async function actualizarElo(partido, ctx, origen) {
  try {
    await calcularYPublicar(partido, ctx);
    // No es un cambio del usuario: `actualizadoEn` se queda como está.
    await Partido.updateOne({ _id: partido.id }, { eloPendiente: false }, { timestamps: false });
    partido.eloPendiente = false;
    calculos.inc({ origen, resultado: 'calculado' });
  } catch (err) {
    calculos.inc({ origen, resultado: 'pendiente' });
    console.error(`[${ctx.requestId}] ELO pendiente del partido ${partido.id}: ${err.message}`);
  }
}

/**
 * Efectos de pasar a `jugado`, con el partido ya guardado. `partido.jugado` no depende de Ranking.
 * `publicar` nunca rechaza y no se espera: con el broker caído, sus reintentos retrasarían la respuesta al usuario.
 */
async function registrarResultado(partido, ctx) {
  void publicar('partido.jugado', {
    partidoId: partido.id,
    clubId: String(partido.clubId),
    jugadores: partido.jugadores.map(String),
    resultado: partido.resultado.map(({ pareja1, pareja2 }) => ({ pareja1, pareja2 })),
  });
  await actualizarElo(partido, ctx, 'resultado');
}

/** Reintenta los pendientes de uno en uno y del más antiguo al más nuevo, porque los ELO se acumulan. */
async function reintentarPendientes(ctx = { requestId: 'job-elo' }) {
  const pendientes = await Partido.find({ estado: 'jugado', eloPendiente: true }).sort({ actualizadoEn: 1 });
  for (const partido of pendientes) await actualizarElo(partido, ctx, 'reintento');
}

module.exports = { registrarResultado, reintentarPendientes };
