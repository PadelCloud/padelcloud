const { loadConfig, getConfig } = require('../../src/config');
const { generateKeyPairSync } = require('node:crypto');
const { publicKey, newKeyPair } = require('../helpers/auth');

// En las variables de entorno la clave PEM llega en una línea, con los saltos escritos como \n.
const ONE_LINE_KEY = publicKey.replace(/\n/g, '\\n');

const validEnv = () => ({
  PORT: '4000',
  MONGO_URL: 'mongodb://localhost:27017/clubes',
  RABBITMQ_URL: 'amqp://guest:guest@localhost:5672',
  JWT_PUBLIC_KEY: ONE_LINE_KEY,
  SPACE_URL: 'http://localhost:5403/api/v1',
  SPACE_API_KEY: 'space-key',
  GEOCODING_URL: 'https://nominatim.openstreetmap.org',
  GEOCODING_MIN_INTERVAL_MS: '1500',
  AWS_REGION: 'eu-west-1',
  AWS_ACCESS_KEY_ID: 'aws-id',
  AWS_SECRET_ACCESS_KEY: 'aws-secret',
  S3_BUCKET: 'padelcloud-clubes',
});

const without = (...names) => {
  const env = validEnv();
  names.forEach((name) => delete env[name]);
  return env;
};

describe('loadConfig', () => {
  test('agrupa la configuración cuando están todas las variables', () => {
    const config = loadConfig(validEnv());

    expect(config).toEqual({
      port: 4000,
      mongo: { url: 'mongodb://localhost:27017/clubes' },
      rabbitmq: { url: 'amqp://guest:guest@localhost:5672' },
      jwt: { publicKey },
      space: { url: 'http://localhost:5403/api/v1', apiKey: 'space-key' },
      geocoding: { url: 'https://nominatim.openstreetmap.org', minIntervalMs: 1500 },
      pricing: { file: expect.stringMatching(/infra[\\/]pricing[\\/]PadelCloud\.yml$/) },
      aws: { region: 'eu-west-1', accessKeyId: 'aws-id', secretAccessKey: 'aws-secret', s3Bucket: 'padelcloud-clubes' },
    });
  });

  test('sin PRICING_FILE usa el PadelCloud.yml del repo, y con ella el que se indique', () => {
    const { existsSync } = require('node:fs');
    expect(existsSync(loadConfig(validEnv()).pricing.file)).toBe(true);
    expect(loadConfig({ ...validEnv(), PRICING_FILE: '/app/PadelCloud.yml' }).pricing.file).toBe('/app/PadelCloud.yml');
  });

  test('usa el puerto 3000 si no se indica PORT', () => {
    expect(loadConfig(without('PORT')).port).toBe(3000);
  });

  test('espera 1 s entre búsquedas de direcciones si no se indica GEOCODING_MIN_INTERVAL_MS (máximo de Nominatim)', () => {
    expect(loadConfig(without('GEOCODING_MIN_INTERVAL_MS')).geocoding.minIntervalMs).toBe(1000);
  });

  test.each(['abc', '0', '-5', '1.5'])('rechaza GEOCODING_MIN_INTERVAL_MS=%s', (interval) => {
    expect(() => loadConfig({ ...validEnv(), GEOCODING_MIN_INTERVAL_MS: interval })).toThrow(/GEOCODING_MIN_INTERVAL_MS/);
  });

  test('exige GEOCODING_URL', () => {
    expect(() => loadConfig(without('GEOCODING_URL'))).toThrow(/Faltan variables de entorno: GEOCODING_URL/);
  });

  test('nombra en un solo error todas las variables que faltan', () => {
    expect(() => loadConfig(without('MONGO_URL', 'SPACE_API_KEY', 'S3_BUCKET'))).toThrow(
      /Faltan variables de entorno: MONGO_URL, SPACE_API_KEY, S3_BUCKET/,
    );
  });

  test('trata una variable vacía como si faltara', () => {
    expect(() => loadConfig({ ...validEnv(), JWT_PUBLIC_KEY: '' })).toThrow(/JWT_PUBLIC_KEY/);
  });

  test.each(['abc', '0', '70000', '3000.5'])('rechaza PORT=%s', (port) => {
    expect(() => loadConfig({ ...validEnv(), PORT: port })).toThrow(/PORT/);
  });

  test.each([
    ['MONGO_URL', 'http://localhost:27017/clubes'],
    ['RABBITMQ_URL', 'mongodb://localhost'],
    ['SPACE_URL', 'ftp://space'],
    ['SPACE_URL', 'no es una url'],
    ['GEOCODING_URL', 'nominatim.openstreetmap.org'],
  ])('rechaza %s=%s por su esquema', (name, value) => {
    expect(() => loadConfig({ ...validEnv(), [name]: value })).toThrow(new RegExp(name));
  });

  test('rechaza un JWT_PUBLIC_KEY que no es una clave pública', () => {
    const notAKey = '-----BEGIN PUBLIC KEY-----\\nABC\\n-----END PUBLIC KEY-----';

    expect(() => loadConfig({ ...validEnv(), JWT_PUBLIC_KEY: notAKey })).toThrow(/JWT_PUBLIC_KEY/);
  });

  test('rechaza un JWT_PUBLIC_KEY que es una clave EC, que no sirve para RS256', () => {
    const ecKey = generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey.export({ type: 'spki', format: 'pem' });

    expect(() => loadConfig({ ...validEnv(), JWT_PUBLIC_KEY: ecKey })).toThrow(/JWT_PUBLIC_KEY/);
  });

  test('rechaza un JWT_PUBLIC_KEY que es una clave privada', () => {
    const { privateKey } = newKeyPair();

    expect(() => loadConfig({ ...validEnv(), JWT_PUBLIC_KEY: privateKey })).toThrow(/JWT_PUBLIC_KEY/);
  });

  test('acepta mongodb+srv:// (Atlas) y amqps://', () => {
    const config = loadConfig({
      ...validEnv(),
      MONGO_URL: 'mongodb+srv://user:pass@cluster.mongodb.net/clubes',
      RABBITMQ_URL: 'amqps://user:pass@broker',
    });

    expect(config.mongo.url).toMatch(/^mongodb\+srv:/);
    expect(config.rabbitmq.url).toMatch(/^amqps:/);
  });
});

describe('getConfig', () => {
  test('carga la configuración de process.env', () => {
    expect(getConfig().jwt.publicKey).toBe(process.env.JWT_PUBLIC_KEY);
  });

  test('la carga una sola vez y devuelve siempre el mismo objeto', () => {
    expect(getConfig()).toBe(getConfig());
  });
});
