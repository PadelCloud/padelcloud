const os = require('node:os');
const mongoose = require('mongoose');
const config = require('./config');
const models = [require('./models/jugador'), require('./models/participacion'), require('./models/partidoProcesado')];

// Si Mongo no responde, fallar antes de los 5 s de timeout que Partidos da a la Lambda (comunicacion.md §7).
const TIMEOUT_MS = 2000;
mongoose.set('bufferTimeoutMS', TIMEOUT_MS);

let conexion;

/** Crea colecciones e índices únicos antes de usarlos: la idempotencia depende de ellos y una transacción no los crea. */
const prepararColecciones = () => Promise.all(models.map((model) => model.init()));

/**
 * Conexión compartida entre invocaciones de la Lambda: la promesa vive fuera del handler y solo se abre una vez
 * por contenedor. Si falla, se olvida para que la siguiente invocación lo vuelva a intentar.
 */
function conectar() {
  conexion ??= mongoose
    // `os` ya cargado: el driver lo pide con un import() dinámico que Jest sin ESM no admite (igual que en Partidos).
    .connect(config.mongoUrl, { serverSelectionTimeoutMS: TIMEOUT_MS, runtimeAdapters: { os } })
    .then(prepararColecciones)
    .catch((err) => {
      conexion = undefined;
      throw err;
    });
  return conexion;
}

async function desconectar() {
  conexion = undefined;
  await mongoose.disconnect();
}

module.exports = { conectar, desconectar };
