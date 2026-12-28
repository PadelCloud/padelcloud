// Conexión con RabbitMQ. Los exchanges y las colas ya existen (infra/rabbitmq/README.md): aquí
// solo se comprueban. amqplib reconecta solo y repite `preparar` en cada conexión.
const amqplib = require('amqplib');

const EXCHANGE = 'padelcloud.events';
const QUEUE = 'reservas.events';
const PREFETCH = 10;

let conexion = null;
let canalPublicacion = null;

// Un ECONNREFUSED llega sin mensaje: entonces vale el código.
const registrarError = (que) => (err) => console.error(`[rabbitmq] ${que}: ${err.message || err.code || err.name}`);

async function prepararPublicacion(modelo) {
  const canal = await modelo.createConfirmChannel();
  canal.on('error', registrarError('canal de publicación'));
  await canal.checkExchange(EXCHANGE);
  canalPublicacion = canal;
}

async function prepararConsumo(modelo, onMessage) {
  const canal = await modelo.createChannel();
  canal.on('error', registrarError('canal de consumo'));
  await canal.checkQueue(QUEUE);
  await canal.prefetch(PREFETCH);
  // Si el ack falla porque el canal se ha cerrado, RabbitMQ vuelve a entregar el mensaje.
  await canal.consume(QUEUE, (msg) => onMessage(canal, msg).catch(registrarError('mensaje sin confirmar')));
}

// No espera a que el broker responda: la API funciona aunque RabbitMQ esté caído.
async function conectar(url, onMessage) {
  const preparar = async (modelo) => {
    await prepararPublicacion(modelo);
    await prepararConsumo(modelo, onMessage);
  };
  conexion = await amqplib.connect(url, {
    recovery: { waitForConnect: false, maxDelay: 30_000, maxRetries: Infinity, setup: preparar },
  });
  conexion.on('connect', () => console.log('[rabbitmq] conectado'));
  conexion.on('connect-failed', registrarError('no se pudo conectar'));
  conexion.on('disconnect', () => {
    canalPublicacion = null;
    console.warn('[rabbitmq] desconectado; se reintenta solo');
  });
  conexion.on('error', registrarError('error de conexión')); // sin este listener, el proceso se cae
}

async function cerrar() {
  canalPublicacion = null;
  await conexion?.close();
  conexion = null;
}

// Canal para publicar, o null si ahora no hay conexión.
const canalDePublicacion = () => canalPublicacion;

module.exports = { conectar, cerrar, canalDePublicacion, EXCHANGE, QUEUE };
