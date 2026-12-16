const amqplib = require('amqplib');

const EXCHANGE = 'padelcloud.events';
const QUEUE = 'jugadores.events';
const PREFETCH = 10;

let publishChannel = null;

const logError = (what) => (err) => console.error(`[rabbitmq] ${what}:`, err.message);

// La topología (exchange, cola, enlaces, DLQ) la crea P3 al arrancar RabbitMQ: aquí solo se comprueba.
async function setup(model, onMessage) {
  const confirm = await model.createConfirmChannel();
  confirm.on('error', logError('canal de publicación'));
  await confirm.checkExchange(EXCHANGE);

  const consume = await model.createChannel();
  consume.on('error', logError('canal de consumo'));
  await consume.checkQueue(QUEUE);
  await consume.prefetch(PREFETCH);
  // Si el canal se cierra a mitad (ack/nack fallan), RabbitMQ reentrega el mensaje: basta con registrarlo.
  await consume.consume(QUEUE, (msg) => onMessage(consume, msg).catch(logError('mensaje sin confirmar')));

  publishChannel = confirm;
}

async function connectBroker(url, onMessage) {
  const connection = await amqplib.connect(url, {
    recovery: { waitForConnect: false, maxDelay: 30_000, setup: (model) => setup(model, onMessage) },
  });
  connection.on('connect', () => console.log('[rabbitmq] conectado'));
  connection.on('connect-failed', logError('no se pudo conectar'));
  connection.on('disconnect', () => {
    publishChannel = null;
    console.warn('[rabbitmq] desconectado; reintentando');
  });
  connection.on('error', logError('error de conexión'));
  return connection;
}

const getPublishChannel = () => publishChannel;

module.exports = { connectBroker, getPublishChannel, EXCHANGE, QUEUE };
