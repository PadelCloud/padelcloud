const client = require('prom-client');
const { register } = require('../middlewares/metrics');
const ProcessedEvent = require('../models/processedEvent');
const jugadores = require('../services/jugadores');
const notificaciones = require('../services/notificaciones');
const { QUEUE } = require('./broker');

const MAX_RETRIES = 3;
const VERSION = 1;
const DUPLICATE_KEY = 11000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// `eliminada` llega por un DELETE (p. ej. la saga de torneos): no se avisa (comunicacion.md §8).
async function reservaCancelada(data) {
  if (data.motivo !== 'eliminada') await notificaciones.avisarCancelacion(data);
}

const HANDLERS = {
  'reserva.cancelada': reservaCancelada,
  'elo.actualizado': (data, event) => jugadores.actualizarElos(data, event.occurredAt),
  'club.creado': (data) => jugadores.asignarClub(data),
  'club.eliminado': (data) => jugadores.quitarClub(data),
};

const consumidos = new client.Counter({
  name: 'eventos_consumidos_total',
  help: 'Eventos de jugadores.events por tipo y resultado (procesado, repetido, ignorado, reintento, dlq)',
  labelNames: ['type', 'resultado'],
  registers: [register],
});
// Solo los tipos conocidos como etiqueta: un type arbitrario no infla la cardinalidad.
const count = (type, resultado) => consumidos.inc({ type: Object.hasOwn(HANDLERS, type) ? type : 'otro', resultado });

async function markProcessed(event) {
  try {
    await ProcessedEvent.create({ _id: event.id, type: event.type });
  } catch (err) {
    if (err.code !== DUPLICATE_KEY) throw err;
  }
}

async function processEvent(event) {
  const handler = Object.hasOwn(HANDLERS, event.type) ? HANDLERS[event.type] : null;
  if (!handler || event.version !== VERSION) {
    console.warn(`[eventos] ignorado ${event.type} v${event.version} (${event.id})`);
    return 'ignorado';
  }
  if (await ProcessedEvent.exists({ _id: event.id })) return 'repetido';
  await handler(event.data ?? {}, event);
  await markProcessed(event);
  return 'procesado';
}

function parse(msg) {
  try {
    const event = JSON.parse(msg.content.toString());
    return typeof event?.id === 'string' && typeof event.type === 'string' ? event : null;
  } catch {
    return null;
  }
}

function createConsumer({ retryDelayMs = 1000 } = {}) {
  async function retryOrDeadLetter(channel, msg, event, err) {
    const retries = Number(msg.properties.headers?.['x-retries']) || 0;
    if (retries >= MAX_RETRIES) {
      console.error(`[eventos] ${event.type} (${event.id}) a la DLQ tras ${retries} reintentos:`, err.message);
      count(event.type, 'dlq');
      return channel.nack(msg, false, false);
    }
    await sleep(retryDelayMs * (retries + 1));
    const { contentType, messageId, headers } = msg.properties;
    channel.sendToQueue(QUEUE, msg.content, { persistent: true, contentType, messageId, headers: { ...headers, 'x-retries': retries + 1 } });
    channel.ack(msg);
    count(event.type, 'reintento');
  }

  async function onMessage(channel, msg) {
    if (!msg) return; // RabbitMQ ha cancelado el consumidor; la reconexión lo vuelve a crear
    const event = parse(msg);
    if (!event) {
      console.error('[eventos] mensaje mal formado, a la DLQ:', msg.properties.messageId);
      count('otro', 'dlq');
      return channel.nack(msg, false, false);
    }
    try {
      count(event.type, await processEvent(event));
      channel.ack(msg);
    } catch (err) {
      await retryOrDeadLetter(channel, msg, event, err);
    }
  }

  return { onMessage };
}

module.exports = { createConsumer, processEvent, consumer: createConsumer() };
