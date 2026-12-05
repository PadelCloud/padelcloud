// Lee y valida las variables de entorno al arrancar. Si falta una obligatoria,
// el servicio no arranca: mejor fallar aquí que en mitad de una petición.
require('dotenv').config({ quiet: true });

const REQUIRED = ['MONGO_URL'];

function loadConfig(env = process.env) {
  const missing = REQUIRED.filter((name) => !env[name]);
  if (missing.length > 0) {
    throw new Error(`Faltan variables de entorno: ${missing.join(', ')}`);
  }

  return Object.freeze({
    serviceName: 'reservas',
    env: env.NODE_ENV || 'development',
    port: Number(env.PORT) || 3000,
    mongoUrl: env.MONGO_URL,
  });
}

module.exports = { loadConfig };
