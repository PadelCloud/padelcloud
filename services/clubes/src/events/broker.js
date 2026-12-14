// Conexión a RabbitMQ. No bloquea el arranque: si el broker no está, se reintenta en segundo
// plano y /health informa de ello. El publicador de eventos (A3) usa getChannel().
const amqp = require('amqplib');

const RETRY_DELAY_MS = 5000;

let url = null;
let connection = null;
let channel = null;
let retryTimer = null;
let closing = false;

function scheduleRetry() {
  if (closing || retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    open();
  }, RETRY_DELAY_MS);
  retryTimer.unref();
}

function onConnectionClosed() {
  connection = null;
  channel = null;
  if (closing) return;
  console.error(`[rabbitmq] Conexión cerrada; reintento en ${RETRY_DELAY_MS / 1000} s`);
  scheduleRetry();
}

// Un canal cerrado por el broker no se recupera: se cierra la conexión para abrir otra limpia.
function onChannelClosed(conn) {
  channel = null;
  conn.close().catch(() => {});
}

async function createChannel(conn) {
  try {
    return await conn.createConfirmChannel();
  } catch (err) {
    await conn.close().catch(() => {});
    throw err;
  }
}

async function open() {
  try {
    const conn = await amqp.connect(url);
    // Sin listener de 'error', amqplib lo relanza fuera de cualquier try/catch y el proceso cae:
    // se registra antes de cualquier otro await, en la conexión y en el canal.
    conn.on('error', (err) => console.error('[rabbitmq] Error de conexión:', err.message));
    const ch = await createChannel(conn);
    conn.on('close', onConnectionClosed);
    ch.on('error', (err) => console.error('[rabbitmq] Error de canal:', err.message));
    ch.on('close', () => onChannelClosed(conn));
    connection = conn;
    channel = ch;
    console.info('[rabbitmq] Conectado');
  } catch (err) {
    console.error(`[rabbitmq] No se pudo conectar (${err.message}); reintento en ${RETRY_DELAY_MS / 1000} s`);
    scheduleRetry();
  }
}

async function connect(rabbitmqUrl) {
  url = rabbitmqUrl;
  closing = false;
  await open();
}

function isConnected() {
  return Boolean(connection && channel);
}

function getChannel() {
  return channel;
}

async function close() {
  closing = true;
  clearTimeout(retryTimer);
  retryTimer = null;
  const conn = connection;
  connection = null;
  channel = null;
  if (conn) await conn.close().catch(() => {});
}

module.exports = { connect, isConnected, getChannel, close };
