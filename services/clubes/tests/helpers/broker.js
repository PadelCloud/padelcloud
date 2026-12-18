// Escucha los eventos que publica el contenedor en el RabbitMQ real.
const amqp = require('amqplib');
const { EXCHANGE } = require('../../src/events/topology');
const { waitFor } = require('./waitFor');

const parse = (msg) => ({ routingKey: msg.fields.routingKey, event: JSON.parse(msg.content.toString()) });

async function connect() {
  const connection = await amqp.connect(process.env.RABBITMQ_URL);
  const channel = await connection.createChannel();

  // Cola propia y temporal con una copia de los eventos: no se los quita a los servicios.
  async function listen(...routingKeys) {
    const received = [];
    const { queue } = await channel.assertQueue('', { exclusive: true });
    for (const routingKey of routingKeys) await channel.bindQueue(queue, EXCHANGE, routingKey);
    await channel.consume(queue, (msg) => received.push(parse(msg)), { noAck: true });
    return received;
  }

  async function drain(queue, found) {
    let msg;
    while ((msg = await channel.get(queue, { noAck: true }))) found.push(parse(msg).event);
    return found;
  }

  // Vacía la cola de otro servicio hasta que `done(eventos)` se cumple y devuelve los eventos.
  // Solo con el compose de clubes, donde nadie más consume esas colas.
  function take(queue, done) {
    const found = [];
    return waitFor(() => drain(queue, found), done);
  }

  return { listen, take, close: () => connection.close() };
}

module.exports = { connect };
