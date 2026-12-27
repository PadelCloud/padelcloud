const mongoose = require('mongoose');
const config = require('./config');
const app = require('./app');
const jobElo = require('./jobs/eloPendiente');

async function start() {
  await mongoose.connect(config.mongoUrl);
  jobElo.iniciar(config.ranking.reintentoMs);
  app.listen(config.port, () => console.log(`partidos escuchando en el puerto ${config.port}`));
}

start().catch((err) => {
  console.error('No se pudo arrancar partidos:', err);
  process.exit(1);
});
