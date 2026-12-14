const mongoose = require('mongoose');
const { loadConfig } = require('./config');
const broker = require('./events/broker');
const app = require('./app');

function listen(port) {
  return new Promise((resolve) => {
    const server = app.listen(port, () => {
      console.info(`clubes escuchando en el puerto ${port}`);
      resolve(server);
    });
  });
}

function closeOnSignals(server) {
  const shutdown = async (signal) => {
    console.info(`${signal} recibido: cerrando clubes`);
    await new Promise((resolve) => server.close(resolve));
    await Promise.allSettled([broker.close(), mongoose.disconnect()]);
    process.exit(0);
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

// Mongo es imprescindible; RabbitMQ no: se conecta en segundo plano y /health lo refleja.
async function start() {
  const config = loadConfig();
  await mongoose.connect(config.mongo.url);
  void broker.connect(config.rabbitmq.url);
  closeOnSignals(await listen(config.port));
}

start().catch((err) => {
  console.error('No se pudo arrancar clubes:', err.message);
  process.exit(1);
});
