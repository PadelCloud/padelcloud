// Publica eventos con el sobre común (comunicacion.md §8), con 3 intentos. Nunca lanza: la
// operación ya está guardada y no se deshace. Devuelve si el broker lo ha confirmado.
const { randomUUID } = require('node:crypto');
const client = require('prom-client');
const { register, iniciarSeries } = require('../middlewares/metrics');
const broker = require('./broker');

const INTENTOS = 3;

const publicados = new client.Counter({
  name: 'eventos_publicados_total',
  help: 'Eventos publicados en RabbitMQ por tipo y resultado (publicado, fallido)',
  labelNames: ['type', 'resultado'],
  registers: [register],
});
iniciarSeries(publicados, { type: ['reserva.creada', 'reserva.cancelada'], resultado: ['publicado', 'fallido'] });

const esperar = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const sobre = (type, data) => ({
  id: randomUUID(),
  type,
  version: 1,
  occurredAt: new Date().toISOString(),
  source: 'reservas',
  data,
});

function enviar(canal, evento, confirmTimeoutMs) {
  if (!canal) return Promise.reject(new Error('sin conexión con RabbitMQ'));
  const opciones = { persistent: true, contentType: 'application/json', messageId: evento.id };
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('RabbitMQ no ha confirmado el evento')), confirmTimeoutMs);
    canal.publish(broker.EXCHANGE, evento.type, Buffer.from(JSON.stringify(evento)), opciones, (err) => {
      clearTimeout(timer);
      if (err) reject(err);
      else resolve();
    });
  });
}

function createPublisher({ getCanal = broker.canalDePublicacion, esperaMs = 500, confirmTimeoutMs = 2000 } = {}) {
  async function publicar(type, data) {
    const evento = sobre(type, data);
    for (let intento = 1; intento <= INTENTOS; intento++) {
      try {
        await enviar(getCanal(), evento, confirmTimeoutMs);
        publicados.inc({ type, resultado: 'publicado' });
        return true;
      } catch (err) {
        if (intento < INTENTOS) await esperar(esperaMs * intento);
        else console.error(`[eventos] no se pudo publicar ${type} (${evento.id}): ${err.message}`);
      }
    }
    publicados.inc({ type, resultado: 'fallido' });
    return false;
  }
  return { publicar };
}

module.exports = { createPublisher, ...createPublisher() };
