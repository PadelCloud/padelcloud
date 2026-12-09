// Valida las variables de entorno y construye la configuración. Función pura (recibe el
// entorno como parámetro) para poder probarla; la que usa la app es la de index.js.
const REQUIRED = ['MONGO_URL', 'JWT_PUBLIC_KEY'];

// En los .env la clave PEM va en una sola línea con "\n" escritos: aquí se convierten
// en saltos de línea reales, que es lo que espera jsonwebtoken.
const toPem = (value) => value.replace(/\\n/g, '\n');

function loadConfig(env) {
  const missing = REQUIRED.filter((name) => !env[name]);
  if (missing.length > 0) {
    throw new Error(`Faltan variables de entorno: ${missing.join(', ')}`);
  }

  return Object.freeze({
    serviceName: 'reservas',
    env: env.NODE_ENV || 'development',
    port: Number(env.PORT) || 3000,
    mongoUrl: env.MONGO_URL,
    jwtPublicKey: toPem(env.JWT_PUBLIC_KEY),
  });
}

module.exports = { loadConfig };
