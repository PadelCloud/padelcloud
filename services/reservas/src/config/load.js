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
    // Clave que manda Partidos (x-internal-key) cuando un jugador se une a una reserva
    // abierta. Opcional: sin ella nadie puede unirse por su cuenta.
    internalKey: env.INTERNAL_KEY || '',
    // Opcional: sin clave no hay previsión y no se cancela nada por lluvia.
    openWeather: Object.freeze({
      apiKey: env.OPENWEATHER_API_KEY || '',
      url: env.OPENWEATHER_URL || 'https://api.openweathermap.org',
    }),
    // Sin broker no se publican ni consumen eventos, y el job de lluvia no arranca: cancelaría sin avisar.
    rabbitmqUrl: env.RABBITMQ_URL || '',
    lluviaCron: env.LLUVIA_CRON || '0 * * * *',
    clubesUrl: env.CLUBES_URL || 'http://localhost:4000',
    space: Object.freeze({
      url: env.SPACE_URL || 'http://localhost:5403',
      apiKey: env.SPACE_API_KEY || '',
    }),
  });
}

module.exports = { loadConfig };
