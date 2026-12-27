const mongoose = require('mongoose');
const config = require('./config');
const app = require('./app');
const broker = require('./events/broker');
const jobElo = require('./jobs/eloPendiente');

async function start() {
  await mongoose.connect(config.mongoUrl);
  // RabbitMQ no es imprescindible para arrancar: se conecta (y reconecta) en segundo plano.
  if (config.rabbitmqUrl) await broker.conectar(config.rabbitmqUrl);
  else console.warn('Sin RABBITMQ_URL: Partidos no publicará eventos');
  jobElo.iniciar(config.ranking.reintentoMs);
  app.listen(config.port, () => console.log(`partidos escuchando en el puerto ${config.port}`));
}

start().catch((err) => {
  console.error('No se pudo arrancar partidos:', err);
  process.exit(1);
});
