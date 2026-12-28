// Punto de entrada: conecta las dependencias, arranca el servidor y lo apaga con orden.
const mongoose = require('mongoose');
const config = require('./config');
const { createApp } = require('./app');
const broker = require('./events/broker');
const { onMessage } = require('./events/consumer');
const jobLluvia = require('./jobs/lluvia');

function iniciarJobLluvia() {
  if (config.rabbitmqUrl && config.openWeather.apiKey) return jobLluvia.iniciar(config.lluviaCron);
  console.warn('Job de lluvia desactivado: necesita OPENWEATHER_API_KEY y RABBITMQ_URL');
  return null;
}

async function start() {
  await mongoose.connect(config.mongoUrl);
  console.log('Conectado a MongoDB');
  if (config.rabbitmqUrl) await broker.conectar(config.rabbitmqUrl, onMessage);
  const job = iniciarJobLluvia();

  const server = createApp().listen(config.port, () => {
    console.log(`${config.serviceName} escuchando en el puerto ${config.port}`);
  });

  // Docker manda SIGTERM al parar el contenedor (Ctrl+C manda SIGINT):
  // dejamos de aceptar peticiones, terminamos las que hay y cerramos RabbitMQ y Mongo.
  const shutdown = (signal) => {
    console.log(`${signal} recibido, cerrando…`);
    job?.stop();
    server.close(async () => {
      await broker.cerrar().catch((err) => console.error('[rabbitmq] al cerrar:', err.message));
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
