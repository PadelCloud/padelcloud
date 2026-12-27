const { randomUUID } = require('node:crypto');
const client = require('prom-client');
const config = require('../config');
const { register } = require('../middlewares/metrics');
const broker = require('./broker');

/**
 * Publicador de eventos de Partidos (comunicacion.md §8, infra/rabbitmq/README.md «Publicar»).
 * Firma acordada con Juan para T12 (docs/partidos, PLAN 27 dic): `publicar(type, data, { occurredAt })`.
 */

const INTENTOS = 3;

const publicados = new client.Counter({
  name: 'eventos_publicados_total',
  help: 'Eventos publicados en RabbitMQ por tipo y resultado (publicado, fallido)',
  labelNames: ['type', 'resultado'],
  registers: [register],
});

// Series a 0 desde el arranque: una que nace ya en 1 no cuenta en increase() de Prometheus (lo vio P2 en A8).
for (const type of ['partido.jugado', 'elo.actualizado']) {
  for (const resultado of ['publicado', 'fallido']) publicados.inc({ type, resultado }, 0);
}

const esperar = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Sobre común de todos los eventos. `occurredAt`, si no llega, es ahora (para `elo.actualizado`, el `calculadoEn`). */
const sobre = (type, data, occurredAt = new Date()) => ({
  id: randomUUID(),
  type,
  version: 1,
  occurredAt: new Date(occurredAt).toISOString(),
  source: 'partidos',
  data,
});

/**
 * Una publicación confirmada por el broker (canal de confirmación); sin canal, el broker está caído.
 * Si no confirma en `timeoutMs` (por ejemplo, con flow control por memoria o disco), el intento cuenta como fallido.
 */
function publicarUnaVez(canal, evento, timeoutMs) {
  if (!canal) return Promise.reject(new Error('sin conexión con RabbitMQ'));
  const contenido = Buffer.from(JSON.stringify(evento));
  const opciones = { persistent: true, contentType: 'application/json', messageId: evento.id };
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`RabbitMQ no ha confirmado el evento en ${timeoutMs} ms`)), timeoutMs);
    canal.publish(broker.EXCHANGE, evento.type, contenido, opciones, (err) => {
      clearTimeout(timer);
      if (err) reject(err);
      else resolve();
    });
  });
}

/**
 * `publicar` **nunca rechaza**: se llama después de guardar y la operación del usuario no se deshace si el broker
 * falla (comunicacion.md §8). Reintenta 3 veces con espera creciente y, si no, lo registra y lo cuenta como fallido.
 * Perder un `elo.actualizado` se corrige solo: el siguiente lleva el ELO acumulado de la Lambda.
 *
 * **Se llama sin `await`** (`void publicar(...)`): con el broker caído, los reintentos tardan unos segundos y no
 * deben retrasar la respuesta al usuario (revisión de Juan en la #155). Así lo usan T12, la saga y T41.
 */
function createPublisher({ enabled, getChannel = broker.canalDePublicacion, retryDelayMs = 500, confirmTimeoutMs = 2000 }) {
  async function publicar(type, data, { occurredAt } = {}) {
    if (!enabled) return;
    const evento = sobre(type, data, occurredAt);
    for (let intento = 1; intento <= INTENTOS; intento += 1) {
      try {
        await publicarUnaVez(getChannel(), evento, confirmTimeoutMs);
        publicados.inc({ type, resultado: 'publicado' });
        return;
      } catch (err) {
        if (intento === INTENTOS) {
          console.error(`[eventos] no se ha podido publicar ${type} (${evento.id}) tras ${INTENTOS} intentos: ${err.message}`);
          publicados.inc({ type, resultado: 'fallido' });
          return;
        }
        await esperar(retryDelayMs * intento);
      }
    }
  }
  return { publicar };
}

const { publicar } = createPublisher({ enabled: Boolean(config.rabbitmqUrl) });

module.exports = { publicar, createPublisher };
