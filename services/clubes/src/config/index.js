// Único sitio del servicio que lee process.env. Se valida todo al arrancar para que un
// error de configuración (p. ej. en Kubero) se vea en el arranque y no en la primera petición.

const { createPublicKey } = require('node:crypto');
const path = require('node:path');

const DEFAULT_PORT = 3000;
// Planes, precios, límites y add-ons (B7): el PadelCloud.yml del repo, que es el que tiene cargado
// SPACE. En la imagen, el Dockerfile lo copia y fija PRICING_FILE.
const DEFAULT_PRICING_FILE = path.resolve(__dirname, '../../../../infra/pricing/PadelCloud.yml');
const MAX_PORT = 65535;
// La política de uso de Nominatim permite como mucho 1 petición por segundo.
const DEFAULT_GEOCODING_INTERVAL_MS = 1000;

const REQUIRED = [
  'MONGO_URL',
  'RABBITMQ_URL',
  'JWT_PUBLIC_KEY',
  'SPACE_URL',
  'SPACE_API_KEY',
  'GEOCODING_URL',
  'S3_ENDPOINT',
  'S3_PUBLIC_URL',
  'S3_BUCKET',
  'S3_ACCESS_KEY_ID',
  'S3_SECRET_ACCESS_KEY',
];

// Cloudflare R2 no tiene regiones: el SDK de S3 pide una y R2 espera «auto».
const DEFAULT_S3_REGION = 'auto';

const URL_PROTOCOLS = {
  MONGO_URL: ['mongodb:', 'mongodb+srv:'],
  RABBITMQ_URL: ['amqp:', 'amqps:'],
  SPACE_URL: ['http:', 'https:'],
  GEOCODING_URL: ['http:', 'https:'],
  S3_ENDPOINT: ['http:', 'https:'],
  S3_PUBLIC_URL: ['http:', 'https:'],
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

const withoutTrailingSlash = (url) => url?.replace(/\/+$/, '') || undefined;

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

// Entero positivo opcional: sin valor, el de por defecto; con uno que no vale, null.
function parsePositiveInteger(value, { fallback, max = Number.MAX_SAFE_INTEGER }) {
  if (value === undefined || value === '') return fallback;
  const number = Number(value);
  return Number.isInteger(number) && number > 0 && number <= max ? number : null;
}

const parsePort = (value) => parsePositiveInteger(value, { fallback: DEFAULT_PORT, max: MAX_PORT });
const parseGeocodingInterval = (value) => parsePositiveInteger(value, { fallback: DEFAULT_GEOCODING_INTERVAL_MS });

function problemsWith(env) {
  const problems = [];
  const missing = missingVariables(env);
  if (missing.length) problems.push(`Faltan variables de entorno: ${missing.join(', ')}`);
  if (parsePort(env.PORT) === null) problems.push(`PORT debe ser un entero entre 1 y ${MAX_PORT}`);
  if (parseGeocodingInterval(env.GEOCODING_MIN_INTERVAL_MS) === null) {
    problems.push('GEOCODING_MIN_INTERVAL_MS debe ser un número entero de milisegundos mayor que 0');
  }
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
    geocoding: { url: env.GEOCODING_URL, minIntervalMs: parseGeocodingInterval(env.GEOCODING_MIN_INTERVAL_MS) },
    pricing: { file: env.PRICING_FILE || DEFAULT_PRICING_FILE },
    // Almacenamiento de las fotos: Cloudflare R2, o MinIO en local; cualquiera con la API de S3
    // (docs/clubes/R2.md). publicUrl es la dirección pública del bucket.
    storage: {
      endpoint: withoutTrailingSlash(env.S3_ENDPOINT),
      publicUrl: withoutTrailingSlash(env.S3_PUBLIC_URL),
      bucket: env.S3_BUCKET,
      region: env.S3_REGION || DEFAULT_S3_REGION,
      accessKeyId: env.S3_ACCESS_KEY_ID,
      secretAccessKey: env.S3_SECRET_ACCESS_KEY,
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
