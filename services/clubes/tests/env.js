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
  AWS_REGION: 'eu-west-1',
  AWS_ACCESS_KEY_ID: 'aws-id',
  AWS_SECRET_ACCESS_KEY: 'aws-secret',
  S3_BUCKET: 'padelcloud-clubes',
});
