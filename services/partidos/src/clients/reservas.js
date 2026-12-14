const config = require('../config');
const { createHttpClient } = require('./http');

/**
 * Llamadas a Reservas (comunicacion.md §7.1 y §7.2, docs/partidos/README.md §2).
 * `ctx` = { authorization, requestId } de la petición original (ver contextFrom en ./http).
 */
const client = createHttpClient({ name: 'reservas', baseUrl: `${config.reservasUrl}/api/v1/reservas` });

/** En los borrados, 404 cuenta como hecho: la reserva o el jugador ya no estaban. */
function ignoreNotFound(err) {
  if (err.status !== 404) throw err;
}

const obtener = (reservaId, ctx) => client.request({ method: 'GET', path: `/${reservaId}`, ctx });

/** PUT reemplaza la reserva entera: hay que mandar su representación completa con `abierta`. */
const actualizar = (reservaId, reserva, ctx) =>
  client.request({ method: 'PUT', path: `/${reservaId}`, body: reserva, ctx });

/** Solo la saga de torneos crea reservas. */
const crear = (reserva, ctx) => client.request({ method: 'POST', body: reserva, ctx });

const borrar = (reservaId, ctx) =>
  client.request({ method: 'DELETE', path: `/${reservaId}`, ctx }).then(() => undefined, ignoreNotFound);

/** El alta de quien se une lleva su JWT y la clave interna compartida con Reservas. */
const unirJugador = (reservaId, jugadorId, ctx) =>
  client.request({
    method: 'POST',
    path: `/${reservaId}/jugadores`,
    body: { jugadorId },
    ctx,
    extraHeaders: { 'x-internal-key': config.internalKey },
  });

const quitarJugador = (reservaId, jugadorId, ctx) =>
  client.request({ method: 'DELETE', path: `/${reservaId}/jugadores/${jugadorId}`, ctx }).then(() => undefined, ignoreNotFound);

module.exports = { obtener, actualizar, crear, borrar, unirJugador, quitarJugador, circuit: client.circuit };
