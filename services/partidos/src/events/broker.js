const amqplib = require('amqplib');

/**
 * Conexión con RabbitMQ (infra/rabbitmq/README.md). La topología (exchange, colas, enlaces, DLQ) la crea P3 al
 * arrancar el broker: aquí solo se comprueba que existe, nunca se declara. La reconexión la hace amqplib (`recovery`),
 * que vuelve a llamar a `preparar` en cada conexión: así el canal de publicación y el consumidor de `partidos.events`
 * vuelven solos tras una caída.
 */

const EXCHANGE = 'padelcloud.events';
const QUEUE = 'partidos.events';
// Mensajes sin ack a la vez: un reintento que espera no bloquea a los demás y Mongo no recibe una avalancha.
const PREFETCH = 10;

let conexion = null;
let canalPublicacion = null;

// Un ECONNREFUSED de Node llega como AggregateError sin mensaje: entonces vale el código.
const registrarError = (que) => (err) => console.error(`[rabbitmq] ${que}: ${err.message || err.code || err.name}`);

async function prepararPublicacion(modelo) {
  const canal = await modelo.createConfirmChannel();
  canal.on('error', registrarError('canal de publicación'));
  await canal.checkExchange(EXCHANGE);
  canalPublicacion = canal;
}

/** Canal propio para consumir: si RabbitMQ lo cierra por un error, no se lleva por delante la publicación. */
async function prepararConsumo(modelo, onMessage) {
  const canal = await modelo.createChannel();
  canal.on('error', registrarError('canal de consumo'));
  await canal.prefetch(PREFETCH);
  await canal.checkQueue(QUEUE);
  // Si el canal se cierra a mitad (por ejemplo, durante la espera de un reintento), el ack o el reenvío fallan:
  // se registra y RabbitMQ reentrega el mensaje sin confirmar al reconectar. Sin el catch, Node terminaría el proceso.
  const recibir = (msg) =>
    Promise.resolve()
      .then(() => onMessage(canal, msg))
      .catch(registrarError('mensaje sin confirmar'));
  await canal.consume(QUEUE, recibir);
}

/**
 * Empieza a conectar sin esperar al broker: Partidos arranca y atiende peticiones aunque RabbitMQ no esté.
 * Con `onMessage`, consume además `partidos.events` (src/events/consumer.js).
 */
async function conectar(url, { onMessage } = {}) {
  const preparar = async (modelo) => {
    await prepararPublicacion(modelo);
    if (onMessage) await prepararConsumo(modelo, onMessage);
  };
  conexion = await amqplib.connect(url, {
    recovery: { waitForConnect: false, maxDelay: 30_000, maxRetries: Infinity, setup: preparar },
  });
  conexion.on('connect', () => console.log('[rabbitmq] conectado'));
  conexion.on('connect-failed', registrarError('no se ha podido conectar'));
  conexion.on('disconnect', () => {
    canalPublicacion = null;
    console.warn('[rabbitmq] desconectado; se reintenta solo');
  });
  // Obligatorio con recovery: sin un listener de `error`, el proceso se cae aunque amqplib fuera a reconectar.
  conexion.on('error', registrarError('error de conexión'));
}

async function cerrar() {
  canalPublicacion = null;
  const abierta = conexion;
  conexion = null;
  if (abierta) await abierta.close();
}

/** Canal de confirmación listo para publicar, o `null` si ahora mismo no hay conexión. */
const canalDePublicacion = () => canalPublicacion;

module.exports = { conectar, cerrar, canalDePublicacion, EXCHANGE, QUEUE };
