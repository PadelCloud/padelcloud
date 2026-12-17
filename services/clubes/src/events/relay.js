// Envía a RabbitMQ los eventos pendientes del outbox. Lo dispara cada publish() y, por si el broker
// estaba caído, un temporizador periódico. Entrega al menos una vez: los consumidores son idempotentes.
const mongoose = require('mongoose');
const { Gauge } = require('prom-client');
const broker = require('./broker');
const OutboxEvent = require('../models/OutboxEvent');
const { EXCHANGE } = require('./topology');
const { register, metrics, initSeries } = require('../metrics');

const DEFAULT_INTERVAL_MS = 5000;
const BATCH_SIZE = 100;

let inFlight = null;
let rerun = false;
let timer = null;

// Con un canal de confirmación, el callback llega cuando el broker ha aceptado (o rechazado) el mensaje.
function send(channel, event) {
  const content = Buffer.from(JSON.stringify(event));
  const options = { persistent: true, contentType: 'application/json', messageId: event.id, type: event.type };
  return new Promise((resolve, reject) => {
    channel.publish(EXCHANGE, event.type, content, options, (err) => (err ? reject(err) : resolve()));
  });
}

async function markFailed(doc, err) {
  await OutboxEvent.updateOne({ _id: doc._id }, { $inc: { attempts: 1 } });
  console.error(`[outbox] No se pudo publicar ${doc.type} ${doc.eventId} (intento ${doc.attempts + 1}): ${err.message}`);
}

const countSent = (doc, resultado) => metrics.eventsPublished.inc({ type: doc.type, resultado });
// Los eventos que publica clubes (comunicacion.md §8), para crear sus series a 0.
const EVENT_TYPES = ['club.creado', 'club.eliminado', 'pista.creada', 'pista.actualizada', 'pista.eliminada'];
EVENT_TYPES.forEach((type) => initSeries(metrics.eventsPublished, 'resultado', ['ok', 'error'], { type }));

async function sendOne(channel, doc) {
  try {
    await send(channel, doc.toEvent());
  } catch (err) {
    countSent(doc, 'error');
    await markFailed(doc, err);
    return false;
  }
  countSent(doc, 'ok');
  await OutboxEvent.updateOne({ _id: doc._id }, { publishedAt: new Date() });
  return true;
}

// Eventos que esperan al broker, contados cuando Prometheus lee /metrics. Sin Mongo conectado no se
// cuentan: la consulta esperaría a que vuelva y dejaría colgada la lectura de las métricas.
new Gauge({
  name: 'outbox_eventos_pendientes',
  help: 'Eventos del outbox que aún no ha aceptado RabbitMQ',
  registers: [register],
  async collect() {
    if (mongoose.connection.readyState !== mongoose.ConnectionStates.connected) return;
    this.set(await OutboxEvent.countDocuments({ publishedAt: null }));
  },
});

// En orden de creación y parando en el primer fallo: pista.eliminada nunca sale después de club.eliminado.
async function drain() {
  const channel = broker.getChannel();
  if (!channel) return;
  const pending = await OutboxEvent.find({ publishedAt: null }).sort({ _id: 1 }).limit(BATCH_SIZE);
  for (const doc of pending) {
    if (!(await sendOne(channel, doc))) return;
  }
}

async function run() {
  do {
    rerun = false;
    await drain().catch((err) => console.error(`[outbox] Error al enviar los pendientes: ${err.message}`));
  } while (rerun);
  inFlight = null;
}

// Nunca lanza: un fallo se registra y el evento queda pendiente para la siguiente pasada. Si se pide
// mientras hay una pasada en curso, se repite al terminar, porque esa pasada no ve los eventos nuevos.
function flush() {
  if (inFlight) {
    rerun = true;
    return inFlight;
  }
  inFlight = run();
  return inFlight;
}

function start(intervalMs = DEFAULT_INTERVAL_MS) {
  stop();
  timer = setInterval(() => void flush(), intervalMs);
  timer.unref();
}

// Para el envío periódico y devuelve la pasada en curso, para que el apagado espere a que termine
// antes de cerrar el broker y Mongo.
function stop() {
  clearInterval(timer);
  timer = null;
  return inFlight ?? Promise.resolve();
}

module.exports = { flush, start, stop };
