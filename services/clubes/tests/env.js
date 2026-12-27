// Configuración válida para que getConfig() funcione en los tests. La clave pública es la del
// par que genera el helper, así que los tokens firmados con él se validan.
const { publicKey } = require('./helpers/auth');

Object.assign(process.env, {
  MONGO_URL: 'mongodb://localhost:27017/clubes-test',
  RABBITMQ_URL: 'amqp://guest:guest@localhost:5672',
  JWT_PUBLIC_KEY: publicKey,
  SPACE_URL: 'http://localhost:5403',
  SPACE_API_KEY: 'space-key',
  GEOCODING_URL: 'http://localhost:8088',
  // Sin esperar 1 s entre búsquedas; los tests del rate limit ponen su propio intervalo.
  GEOCODING_MIN_INTERVAL_MS: '1',
  // En local: un test que se olvide de mockear el cliente falla aquí en vez de llamar a Cloudflare.
  S3_ENDPOINT: 'http://localhost:9000',
  S3_PUBLIC_URL: 'https://pub-fotos.r2.dev',
  S3_BUCKET: 'padelcloud-clubes',
  S3_ACCESS_KEY_ID: 's3-id',
  S3_SECRET_ACCESS_KEY: 's3-secret',
});
