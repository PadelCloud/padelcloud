// Punto de entrada: conecta las dependencias, arranca el servidor y lo apaga con orden.
const mongoose = require('mongoose');
const { loadConfig } = require('./config');
const { createApp } = require('./app');

async function start() {
  const config = loadConfig();

  await mongoose.connect(config.mongoUrl);
  console.log('Conectado a MongoDB');

  const server = createApp().listen(config.port, () => {
    console.log(`${config.serviceName} escuchando en el puerto ${config.port}`);
  });

  // Docker manda SIGTERM al parar el contenedor (Ctrl+C manda SIGINT):
  // dejamos de aceptar peticiones, terminamos las que hay y cerramos Mongo.
  const shutdown = (signal) => {
    console.log(`${signal} recibido, cerrando…`);
    server.close(async () => {
      await mongoose.disconnect();
      process.exit(0);
    });
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

start().catch((err) => {
  console.error('No se pudo arrancar el servicio:', err.message);
  process.exit(1);
});
