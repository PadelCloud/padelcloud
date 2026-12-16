const { randomUUID } = require('node:crypto');
const client = require('prom-client');
const config = require('../config');
const { register } = require('../middlewares/metrics');
const broker = require('./broker');

const publicados = new client.Counter({
  name: 'eventos_publicados_total',
  help: 'Eventos publicados en RabbitMQ por tipo y resultado (publicado, fallido)',
  labelNames: ['type', 'resultado'],
  registers: [register],
});

const ATTEMPTS = 3;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const envelope = (type, data) => ({
  id: randomUUID(),
  type,
  version: 1,
  occurredAt: new Date().toISOString(),
  source: 'jugadores',
  data,
});

function publishOnce(channel, event) {
  if (!channel) throw new Error('sin conexión con RabbitMQ');
  const options = { persistent: true, contentType: 'application/json', messageId: event.id };
  return new Promise((resolve, reject) => {
    channel.publish(broker.EXCHANGE, event.type, Buffer.from(JSON.stringify(event)), options, (err) => (err ? reject(err) : resolve()));
  });
}

// Nunca lanza: la operación del usuario ya está guardada y no se deshace (comunicacion.md §8).
function createPublisher({ enabled, getChannel = broker.getPublishChannel, retryDelayMs = 500 }) {
  async function publish(type, data) {
    if (!enabled) return false;
    const event = envelope(type, data);
    for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
      try {
        await publishOnce(getChannel(), event);
        publicados.inc({ type, resultado: 'publicado' });
        return true;
      } catch (err) {
        if (attempt === ATTEMPTS) {
          console.error(`[eventos] no se pudo publicar ${type} (${event.id}):`, err.message);
          publicados.inc({ type, resultado: 'fallido' });
          return false;
        }
        await sleep(retryDelayMs * attempt);
      }
    }
  }
  return { publish };
}

module.exports = { createPublisher, publisher: createPublisher({ enabled: Boolean(config.rabbitmqUrl) }) };
