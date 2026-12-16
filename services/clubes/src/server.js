const mongoose = require('mongoose');
const { getConfig } = require('./config');
const broker = require('./events/broker');
const relay = require('./events/relay');
const { getCatalog } = require('./pricing/catalog');
const cambiosPendientes = require('./jobs/cambiosPendientes');
const app = require('./app');
const Club = require('./models/Club');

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
    await relay.stop();
    await cambiosPendientes.stop();
    await Promise.allSettled([broker.close(), mongoose.disconnect()]);
    process.exit(0);
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

// Mongo es imprescindible; RabbitMQ no: se conecta en segundo plano y /health lo refleja.
// Mientras no hay broker, los eventos esperan en el outbox y el relay los envía al volver.
async function start() {
  const config = getConfig();
  getCatalog(); // un PadelCloud.yml que falta o no se entiende para el arranque
  await mongoose.connect(config.mongo.url);
  await Club.syncUbicacion();
  void broker.connect(config.rabbitmq.url);
  relay.start();
  cambiosPendientes.start();
  closeOnSignals(await listen(config.port));
}

start().catch((err) => {
  console.error('No se pudo arrancar clubes:', err.message);
  process.exit(1);
});
