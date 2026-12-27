const { createPublicKey } = require('node:crypto');

function requireEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Falta la variable de entorno ${name}`);
  return value;
}

/** Las claves PEM llegan en una sola línea con `\n` literales (docs/jugadores, «Claves y tokens»). */
const pem = (value) => value.replace(/\\n/g, '\n');

/** URL de otro servicio sin la barra final (la Function URL de AWS termina en `/` y daría `//elo`). */
const url = (name) => requireEnv(name).replace(/\/+$/, '');

/** Falla al arrancar si la clave no es un PEM válido (con comillas, cortada…), en vez de dar 401 a todos los tokens. */
function publicKey(name) {
  const value = pem(requireEnv(name));
  try {
    return createPublicKey(value);
  } catch (err) {
    throw new Error(`${name} no es una clave pública PEM válida: ${err.message}`, { cause: err });
  }
}

module.exports = {
  port: Number(process.env.PORT) || 3000,
  mongoUrl: requireEnv('MONGO_URL'),
  jwt: {
    publicKey: publicKey('JWT_PUBLIC_KEY'),
    issuer: 'padelcloud-jugadores',
  },
  internalKey: requireEnv('INTERNAL_KEY'),
  reservasUrl: url('RESERVAS_URL'),
  // Opcional: sin ella no se publican eventos (tests y desarrollo sin broker). En el compose y en Kubero, siempre.
  rabbitmqUrl: process.env.RABBITMQ_URL || null,
  ranking: {
    url: url('RANKING_URL'),
    apiKey: requireEnv('RANKING_API_KEY'),
    reintentoMs: Number(process.env.ELO_REINTENTO_MS) || 5 * 60 * 1000,
  },
  // Plan del club (infra/pricing/README.md §1): SPACE real en la nube, el mock en local y en la CI.
  space: {
    url: url('SPACE_URL'),
    apiKey: requireEnv('SPACE_API_KEY'),
  },
};
