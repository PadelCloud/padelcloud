const mongoose = require('mongoose');
const config = require('./config');
const app = require('./app');
const { connectBroker } = require('./events/broker');
const { consumer } = require('./events/consumer');

async function start() {
  await mongoose.connect(config.mongoUrl);
  // No espera al broker: la API funciona sin él y la conexión se reintenta sola.
  if (config.rabbitmqUrl) await connectBroker(config.rabbitmqUrl, consumer.onMessage);
  else console.warn('Sin RABBITMQ_URL: no se publican ni se consumen eventos');
  app.listen(config.port, () => console.log(`jugadores escuchando en el puerto ${config.port}`));
}

start().catch((err) => {
  console.error('No se pudo arrancar jugadores:', err);
  process.exit(1);
});
