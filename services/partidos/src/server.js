const mongoose = require('mongoose');
const config = require('./config');
const app = require('./app');
const broker = require('./events/broker');
const { consumer } = require('./events/consumer');
const jobElo = require('./jobs/eloPendiente');

/**
 * Kubero y Docker paran el contenedor con SIGTERM (Ctrl+C manda SIGINT): deja de aceptar peticiones, termina las
 * que hay y cierra RabbitMQ y Mongo con orden.
 */
function apagarConOrden(server, pararJob) {
  const apagar = (senal) => {
    console.log(`${senal} recibido, cerrando partidos…`);
    pararJob();
    server.close(async () => {
      await broker.cerrar().catch((err) => console.error('[rabbitmq] al cerrar:', err.message));
      await mongoose.disconnect();
      process.exit(0);
    });
  };
  process.once('SIGTERM', apagar);
  process.once('SIGINT', apagar);
}

async function start() {
  await mongoose.connect(config.mongoUrl);
  // RabbitMQ no es imprescindible para arrancar: se conecta (y reconecta) en segundo plano.
  if (config.rabbitmqUrl) await broker.conectar(config.rabbitmqUrl, { onMessage: consumer.onMessage });
  else console.warn('Sin RABBITMQ_URL: Partidos no publicará ni consumirá eventos');
  const pararJob = jobElo.iniciar(config.ranking.reintentoMs);
  const server = app.listen(config.port, () => console.log(`partidos escuchando en el puerto ${config.port}`));
  apagarConOrden(server, pararJob);
}

start().catch((err) => {
  console.error('No se pudo arrancar partidos:', err);
  process.exit(1);
});
