const config = require('../config');
const AppError = require('../errors/AppError');
const { createHttpClient } = require('./http');

/**
 * Llamadas a Reservas (comunicacion.md §7.1 y §7.2, docs/partidos/README.md §2).
 * `ctx` = { authorization, requestId } de la petición original (ver contextFrom en ./http).
 */
const client = createHttpClient({ name: 'reservas', baseUrl: `${config.reservasUrl}/api/v1/reservas` });

/** Solo ObjectId: un id como `..` cambiaría la ruta (DELETE /reservas/{id}/jugadores/.. borraría la reserva). */
function idSeguro(id) {
  if (!/^[0-9a-f]{24}$/i.test(String(id))) {
    throw new AppError(400, 'INVALID_ID', 'El identificador no tiene un formato válido');
  }
  return id;
}

/** En los borrados, 404 cuenta como hecho: la reserva o el jugador ya no estaban. */
function ignoreNotFound(err) {
  if (err.status !== 404) throw err;
}

const obtener = async (reservaId, ctx) => client.request({ method: 'GET', path: `/${idSeguro(reservaId)}`, ctx });

/** PUT reemplaza la reserva entera: hay que mandar su representación completa con `abierta`. */
const actualizar = async (reservaId, reserva, ctx) =>
  client.request({ method: 'PUT', path: `/${idSeguro(reservaId)}`, body: reserva, ctx });

/** Solo la saga de torneos crea reservas. */
const crear = (reserva, ctx) => client.request({ method: 'POST', body: reserva, ctx });

const borrar = async (reservaId, ctx) =>
  client.request({ method: 'DELETE', path: `/${idSeguro(reservaId)}`, ctx }).then(() => undefined, ignoreNotFound);

/** El alta de quien se une lleva su JWT y la clave interna compartida con Reservas. */
const unirJugador = async (reservaId, jugadorId, ctx) =>
  client.request({
    method: 'POST',
    path: `/${idSeguro(reservaId)}/jugadores`,
    body: { jugadorId },
    ctx,
    extraHeaders: { 'x-internal-key': config.internalKey },
  });

/** El creador de la reserva añade a otro jugador con su propio JWT, sin la clave interna (docs/reservas). */
const anadirJugador = async (reservaId, jugadorId, ctx) =>
  client.request({ method: 'POST', path: `/${idSeguro(reservaId)}/jugadores`, body: { jugadorId }, ctx });

const quitarJugador = async (reservaId, jugadorId, ctx) =>
  client
    .request({ method: 'DELETE', path: `/${idSeguro(reservaId)}/jugadores/${idSeguro(jugadorId)}`, ctx })
    .then(() => undefined, ignoreNotFound);

module.exports = { obtener, actualizar, crear, borrar, unirJugador, anadirJugador, quitarJugador, circuit: client.circuit };
