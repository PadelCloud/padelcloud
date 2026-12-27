const { Error: MongooseError } = require('mongoose');
const client = require('prom-client');
const { register } = require('../middlewares/metrics');
const ProcessedEvent = require('../models/processedEvent');
const jugadoresMV = require('../services/jugadoresMV');
const { aplazarPorReservaCancelada } = require('../services/partidoAplazado');
const { QUEUE } = require('./broker');

/**
 * Consumidor de la cola `partidos.events` (comunicacion.md §8, infra/rabbitmq/README.md «Consumir»):
 * - idempotente por `id` (`processed_events`); `ack` solo después de procesar y guardar;
 * - ignora con `ack` y log los tipos que no consume y las `version` que no conoce;
 * - si falla, lo reenvía a su cola con `x-retries` + 1 hasta 3 veces y después lo manda a `padelcloud.dlq`;
 *   un mensaje mal formado o con datos inválidos va directo, porque reintentar no lo arregla.
 */

const VERSION = 1;
const MAX_REINTENTOS = 3;
const DUPLICATE_KEY = 11000;

const HANDLERS = {
  'jugador.creado': (data, ev) => jugadoresMV.guardarJugador(data, ev.occurredAt),
  'jugador.actualizado': (data, ev) => jugadoresMV.guardarJugador(data, ev.occurredAt),
  'jugador.eliminado': (data, ev) => jugadoresMV.eliminarJugador(data, ev.occurredAt),
  'elo.actualizado': (data, ev) => jugadoresMV.actualizarElos(data, ev.occurredAt),
  'reserva.cancelada': (data) => aplazarPorReservaCancelada(data),
};
const RESULTADOS = ['procesado', 'repetido', 'ignorado', 'reintento', 'dlq'];

const consumidos = new client.Counter({
  name: 'eventos_consumidos_total',
  help: 'Eventos de partidos.events por tipo y resultado (procesado, repetido, ignorado, reintento, dlq)',
  labelNames: ['type', 'resultado'],
  registers: [register],
});
// Series a 0 desde el arranque (como en el publicador). Un type que no consumimos cuenta como `otro`.
for (const type of [...Object.keys(HANDLERS), 'otro']) {
  for (const resultado of RESULTADOS) consumidos.inc({ type, resultado }, 0);
}
const contar = (type, resultado) => consumidos.inc({ type: Object.hasOwn(HANDLERS, type) ? type : 'otro', resultado });

const esperar = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// Datos que no se pueden procesar nunca: reintentar no los arregla (400 VALIDATION_ERROR de los servicios incluido).
const esPermanente = (err) =>
  err instanceof MongooseError.ValidationError || err instanceof MongooseError.CastError || err.status === 400;

function leer(msg) {
  try {
    const ev = JSON.parse(msg.content.toString());
    return typeof ev?.id === 'string' && typeof ev.type === 'string' ? ev : null;
  } catch {
    return null;
  }
}

async function marcarProcesado(ev) {
  try {
    await ProcessedEvent.create({ _id: ev.id, type: ev.type });
  } catch (err) {
    if (err.code !== DUPLICATE_KEY) throw err; // otro consumidor lo ha marcado a la vez
  }
}

/** Procesa el evento y devuelve cómo ha ido, para la métrica. */
async function procesar(ev) {
  const handler = Object.hasOwn(HANDLERS, ev.type) ? HANDLERS[ev.type] : null;
  if (!handler || ev.version !== VERSION) {
    console.warn(`[eventos] ignorado ${ev.type} v${ev.version} (${ev.id})`);
    return 'ignorado';
  }
  if (await ProcessedEvent.exists({ _id: ev.id })) return 'repetido';
  await handler(ev.data ?? {}, ev);
  await marcarProcesado(ev);
  return 'procesado';
}

function aLaDlq(canal, msg, type, motivo) {
  console.error(`[eventos] ${type} (${msg.properties.messageId ?? 'sin messageId'}) a la DLQ: ${motivo}`);
  contar(type, 'dlq');
  canal.nack(msg, false, false);
}

function createConsumer({ retryDelayMs = 1000 } = {}) {
  /** Reenvía una copia a la cola con un reintento más y confirma el original, o lo manda a la DLQ si no quedan. */
  async function reintentarOAbandonar(canal, msg, ev, err) {
    const reintentos = Number(msg.properties.headers?.['x-retries']) || 0;
    if (esPermanente(err) || reintentos >= MAX_REINTENTOS) {
      return aLaDlq(canal, msg, ev.type, `${err.message} (${reintentos} reintentos)`);
    }
    await esperar(retryDelayMs * (reintentos + 1));
    const { contentType, messageId, headers } = msg.properties;
    canal.sendToQueue(QUEUE, msg.content, { persistent: true, contentType, messageId, headers: { ...headers, 'x-retries': reintentos + 1 } });
    canal.ack(msg);
    contar(ev.type, 'reintento');
  }

  async function onMessage(canal, msg) {
    if (!msg) return; // RabbitMQ ha cancelado el consumidor; la reconexión lo vuelve a crear
    const ev = leer(msg);
    if (!ev) return aLaDlq(canal, msg, 'otro', 'no es un evento con id y type');
    try {
      contar(ev.type, await procesar(ev));
      canal.ack(msg);
    } catch (err) {
      await reintentarOAbandonar(canal, msg, ev, err);
    }
  }

  return { onMessage };
}

module.exports = { createConsumer, consumer: createConsumer(), QUEUE };
