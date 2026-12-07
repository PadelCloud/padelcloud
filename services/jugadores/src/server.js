const mongoose = require('mongoose');
const config = require('./config');
const app = require('./app');

async function start() {
  await mongoose.connect(config.mongoUrl);
  app.listen(config.port, () => console.log(`jugadores escuchando en el puerto ${config.port}`));
}

start().catch((err) => {
  console.error('No se pudo arrancar jugadores:', err);
  process.exit(1);
});
