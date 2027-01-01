const { conectar } = require('../db');
const repo = require('../repositories/ranking');
const { exigirRankingClub } = require('./planClub');

/** Fila del ranking (comunicacion.md §7.5). Los partidos y victorias salen de `contadores`: el total o los del club. */
const fila = (jugador, posicion, contadores) => ({
  posicion,
  jugadorId: String(jugador.jugadorId),
  nombre: jugador.nombre,
  ciudad: jugador.ciudad,
  categoria: jugador.categoria,
  elo: jugador.elo,
  partidosJugados: contadores.partidosJugados,
  victorias: contadores.victorias,
});

/** Página del ranking: `posicion` es el puesto dentro de la lista ya filtrada. */
async function pagina(filtro, { limit, offset }, contadoresDe) {
  const { jugadores, total } = await repo.paginaJugadores(filtro, { limit, offset });
  return { items: jugadores.map((jugador, i) => fila(jugador, offset + i + 1, contadoresDe(jugador))), total };
}

/** Todos los jugadores con algún partido. */
async function general(filtro, paginacion) {
  await conectar();
  return pagina(filtro, paginacion, (jugador) => jugador);
}

/** Jugadores con algún partido en el club, con su ELO único y sus partidos y victorias allí. */
async function deClub(club, filtro, paginacion, requestId) {
  // A la vez: seguidos, SPACE (3 s) y Mongo (2 s) podrían agotar los 5 s que da el gateway.
  await Promise.all([exigirRankingClub(club, requestId), conectar()]);
  const participaciones = await repo.participacionesClub(club);
  return pagina({ ...filtro, jugadorId: { $in: [...participaciones.keys()] } }, paginacion, (jugador) =>
    participaciones.get(String(jugador.jugadorId)),
  );
}

/** `GET /ranking`: general, o del club si viene `club`. → `{ items, total }` */
function consultar({ club, ciudad, categoria, pagina: paginacion }, requestId) {
  const filtro = { ...(ciudad && { ciudad }), ...(categoria && { categoria }) };
  return club ? deClub(club, filtro, paginacion, requestId) : general(filtro, paginacion);
}

module.exports = { consultar };
