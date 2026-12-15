// Único punto para publicar eventos de dominio. Se llama después de guardar el cambio: el evento
// queda en el outbox y se envía en cuanto hay broker. Si RabbitMQ falla no lanza ni deshace nada.
// Sí lanza si Mongo no puede guardar el evento; en ese caso el cambio ya está guardado.
const OutboxEvent = require('../models/OutboxEvent');
const { buildEvent } = require('./envelope');
const relay = require('./relay');

async function publish(type, data) {
  const event = buildEvent(type, data);
  await OutboxEvent.fromEvent(event);
  void relay.flush();
  return event;
}

module.exports = { publish };
