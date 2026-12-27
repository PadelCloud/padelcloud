const config = require('../config');
const { conectar } = require('../db');
const repo = require('../repositories/ranking');
const { calcularElo, ELO_INICIAL } = require('../elo/calculo');
const { categoria } = require('../elo/categoria');

const DUPLICATE_KEY = 11000;

/** Respuesta de `POST /elo`: la misma la primera vez y en cada repetición. */
const respuesta = ({ partidoId, calculadoEn, elos }) => ({
  partidoId: String(partidoId),
  calculadoEn: new Date(calculadoEn).toISOString(),
  elos: elos.map(({ jugadorId, elo }) => ({ jugadorId: String(jugadorId), elo })),
});

/** ELO de partida: el guardado (la Lambda es la fuente de verdad); si no está, el que manda Partidos; si no, 1500. */
const eloDePartida = (guardados, jugador) => guardados.get(jugador.jugadorId) ?? jugador.elo ?? ELO_INICIAL;

/** Los 4 jugadores en el orden de `parejas`, con su ELO nuevo, su categoría y si han ganado. */
function resultadoJugadores({ parejas, ganadora }, guardados) {
  const nuevos = calcularElo(parejas.map((pareja) => pareja.map((j) => eloDePartida(guardados, j))), ganadora, config.eloK);
  return parejas.flatMap((pareja, p) =>
    pareja.map((jugador, j) => ({ ...jugador, elo: nuevos[p][j], categoria: categoria(jugador.nivel), gana: p === ganadora })),
  );
}

/**
 * Calcula y guarda un partido dentro de la transacción. Si otra llamada con el mismo `partidoId` llega antes,
 * el índice único hace fallar `registrarProcesado` y no se guarda nada de esta.
 */
async function calcularYGuardar(datos, session) {
  const ids = datos.parejas.flat().map((jugador) => jugador.jugadorId);
  const jugadores = resultadoJugadores(datos, await repo.elosGuardados(ids, session));
  const procesado = {
    partidoId: datos.partidoId,
    clubId: datos.clubId,
    elos: jugadores.map(({ jugadorId, elo }) => ({ jugadorId, elo })),
    calculadoEn: new Date(),
  };
  await repo.registrarProcesado(procesado, session);
  await repo.guardarJugadores(jugadores, session);
  await repo.sumarParticipaciones(datos.clubId, jugadores, session);
  return procesado;
}

/**
 * `POST /elo`, idempotente por `partidoId`: un partido ya calculado devuelve lo guardado sin sumar nada.
 * Todo va en una transacción: o se guardan el partido, los jugadores y las participaciones, o nada.
 */
async function registrarPartido(datos) {
  await conectar();
  const previo = await repo.buscarProcesado(datos.partidoId);
  if (previo) return respuesta(previo);
  try {
    return respuesta(await repo.enTransaccion((session) => calcularYGuardar(datos, session)));
  } catch (err) {
    if (err.code !== DUPLICATE_KEY) throw err;
    return respuesta(await repo.buscarProcesado(datos.partidoId));
  }
}

module.exports = { registrarPartido };
