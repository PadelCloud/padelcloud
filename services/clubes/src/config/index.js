// Único sitio del servicio que lee process.env. Se valida todo al arrancar para que un
// error de configuración (p. ej. en Kubero) se vea en el arranque y no en la primera petición.

const { createPublicKey } = require('node:crypto');

const DEFAULT_PORT = 3000;
const MAX_PORT = 65535;

const REQUIRED = [
  'MONGO_URL',
  'RABBITMQ_URL',
  'JWT_PUBLIC_KEY',
  'SPACE_URL',
  'SPACE_API_KEY',
  'GOOGLE_MAPS_API_KEY',
  'AWS_REGION',
  'AWS_ACCESS_KEY_ID',
  'AWS_SECRET_ACCESS_KEY',
  'S3_BUCKET',
];

const URL_PROTOCOLS = {
  MONGO_URL: ['mongodb:', 'mongodb+srv:'],
  RABBITMQ_URL: ['amqp:', 'amqps:'],
  SPACE_URL: ['http:', 'https:'],
};

function missingVariables(env) {
  return REQUIRED.filter((name) => !env[name]);
}

function protocolOf(value) {
  try {
    return new URL(value).protocol;
  } catch {
    return null;
  }
}

function invalidUrls(env) {
  return Object.entries(URL_PROTOCOLS)
    .filter(([name, protocols]) => env[name] && !protocols.includes(protocolOf(env[name])))
    .map(([name, protocols]) => `${name} debe empezar por ${protocols.map((p) => `${p}//`).join(' o ')}`);
}

// Las claves PEM llegan en una sola línea con los saltos escritos como \n.
const pem = (value) => value.replace(/\\n/g, '\n');

// Una clave mal copiada haría que todos los tokens dieran 401: mejor no arrancar. createPublicKey
// también acepta una clave privada (saca de ella la pública), así que se descarta aparte.
function isRsaPublicKey(value) {
  if (pem(value).includes('PRIVATE KEY')) return false;
  try {
    return createPublicKey(pem(value)).asymmetricKeyType === 'rsa';
  } catch {
    return false;
  }
}

function parsePort(value) {
  if (value === undefined || value === '') return DEFAULT_PORT;
  const port = Number(value);
  return Number.isInteger(port) && port > 0 && port <= MAX_PORT ? port : null;
}

function problemsWith(env) {
  const problems = [];
  const missing = missingVariables(env);
  if (missing.length) problems.push(`Faltan variables de entorno: ${missing.join(', ')}`);
  if (parsePort(env.PORT) === null) problems.push(`PORT debe ser un entero entre 1 y ${MAX_PORT}`);
  if (env.JWT_PUBLIC_KEY && !isRsaPublicKey(env.JWT_PUBLIC_KEY)) problems.push('JWT_PUBLIC_KEY no es una clave pública RSA en PEM');
  return problems.concat(invalidUrls(env));
}

function loadConfig(env = process.env) {
  const problems = problemsWith(env);
  if (problems.length) throw new Error(`Configuración no válida. ${problems.join('. ')}`);

  return {
    port: parsePort(env.PORT),
    mongo: { url: env.MONGO_URL },
    rabbitmq: { url: env.RABBITMQ_URL },
    jwt: { publicKey: pem(env.JWT_PUBLIC_KEY) },
    space: { url: env.SPACE_URL, apiKey: env.SPACE_API_KEY },
    googleMaps: { apiKey: env.GOOGLE_MAPS_API_KEY },
    aws: {
      region: env.AWS_REGION,
      accessKeyId: env.AWS_ACCESS_KEY_ID,
      secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
      s3Bucket: env.S3_BUCKET,
    },
  };
}

let cached;

// La configuración del proceso, cargada la primera vez que se pide. Los módulos la piden dentro
// de cada petición y no al cargarse, para que un error salga en el arranque de server.js.
function getConfig() {
  cached ??= loadConfig();
  return cached;
}

module.exports = { loadConfig, getConfig };
