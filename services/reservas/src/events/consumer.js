// Consumidor de la cola reservas.events (comunicacion.md §8): idempotente por `id`, ack solo
// después de guardar, hasta 3 reintentos y, si no, a la cola de fallidos (padelcloud.dlq).
const { Error: MongooseError } = require('mongoose');
const client = require('prom-client');
const { register, iniciarSeries } = require('../middlewares/metrics');
const { ProcessedEvent } = require('../models/ProcessedEvent');
const pistasMV = require('../services/pistasMV');
const cancelaciones = require('../services/cancelaciones');
const { QUEUE } = require('./broker');

const VERSION = 1;
const MAX_REINTENTOS = 3;
const DUPLICATE_KEY = 11000;

const guardarPista = (data, occurredAt) => pistasMV.guardar(data, occurredAt);

// Puede llegar repetido con otro id: la segunda vez no quedan reservas que cancelar.
async function eliminarPista(data, occurredAt) {
  await pistasMV.marcarEliminada(data, occurredAt);
  await cancelaciones.cancelarFuturasDePista(data);
}

const HANDLERS = {
  'pista.creada': guardarPista,
  'pista.actualizada': guardarPista,
  'pista.eliminada': eliminarPista,
};

const consumidos = new client.Counter({
  name: 'eventos_consumidos_total',
  help: 'Eventos de reservas.events por tipo y resultado (procesado, repetido, ignorado, reintento, dlq)',
  labelNames: ['type', 'resultado'],
  registers: [register],
});
iniciarSeries(consumidos, {
  type: [...Object.keys(HANDLERS), 'otro'],
  resultado: ['procesado', 'repetido', 'ignorado', 'reintento', 'dlq'],
});
// Un tipo desconocido cuenta como "otro", para no crear una serie por cada uno.
const contar = (type, resultado) => consumidos.inc({ type: Object.hasOwn(HANDLERS, type) ? type : 'otro', resultado });

const esperar = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// Datos no válidos: reintentar no los arregla.
const esPermanente = (err) => err instanceof MongooseError.ValidationError || err instanceof MongooseError.CastError;

function leer(msg) {
  try {
    const evento = JSON.parse(msg.content.toString());
    return typeof evento?.id === 'string' && typeof evento.type === 'string' ? evento : null;
  } catch {
    return null;
  }
}

async function marcarProcesado({ id, type }) {
  try {
    await ProcessedEvent.create({ _id: id, type });
  } catch (err) {
    if (err.code !== DUPLICATE_KEY) throw err;
  }
}

async function procesar(evento) {
  if (!Object.hasOwn(HANDLERS, evento.type) || evento.version !== VERSION) {
    console.warn(`[eventos] ignorado ${evento.type} v${evento.version} (${evento.id})`);
    return 'ignorado';
  }
  if (await ProcessedEvent.exists({ _id: evento.id })) return 'repetido';
  await HANDLERS[evento.type](evento.data ?? {}, evento.occurredAt);
  await marcarProcesado(evento);
  return 'procesado';
}

function descartar(canal, msg, type, motivo) {
  console.error(`[eventos] ${type} (${msg.properties.messageId}) a la DLQ: ${motivo}`);
  contar(type, 'dlq');
  canal.nack(msg, false, false);
}

function createConsumer({ esperaMs = 1000 } = {}) {
  // Reintentar = mandar a la cola una copia con un intento más y confirmar el original.
  async function reintentar(canal, msg, evento, err) {
    const { contentType, messageId, headers } = msg.properties;
    const intentos = Number(headers?.['x-retries']) || 0;
    if (esPermanente(err) || intentos >= MAX_REINTENTOS) return descartar(canal, msg, evento.type, err.message);

    await esperar(esperaMs * (intentos + 1));
    const opciones = { persistent: true, contentType, messageId, headers: { ...headers, 'x-retries': intentos + 1 } };
    canal.sendToQueue(QUEUE, msg.content, opciones);
    canal.ack(msg);
    contar(evento.type, 'reintento');
  }

  async function onMessage(canal, msg) {
    if (!msg) return; // RabbitMQ ha cancelado el consumidor; vuelve al reconectar
    const evento = leer(msg);
    if (!evento) return descartar(canal, msg, 'otro', 'mensaje mal formado');
    try {
      contar(evento.type, await procesar(evento));
    } catch (err) {
      return reintentar(canal, msg, evento, err);
    }
    canal.ack(msg);
  }

  return { onMessage };
}

module.exports = { createConsumer, ...createConsumer() };
