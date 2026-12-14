const { loadConfig } = require('../../src/config');

const validEnv = () => ({
  PORT: '4000',
  MONGO_URL: 'mongodb://localhost:27017/clubes',
  RABBITMQ_URL: 'amqp://guest:guest@localhost:5672',
  JWT_PUBLIC_KEY: '-----BEGIN PUBLIC KEY-----\\nABC\\n-----END PUBLIC KEY-----',
  SPACE_URL: 'http://localhost:5403/api/v1',
  SPACE_API_KEY: 'space-key',
  GOOGLE_MAPS_API_KEY: 'maps-key',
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
      jwt: { publicKey: '-----BEGIN PUBLIC KEY-----\nABC\n-----END PUBLIC KEY-----' },
      space: { url: 'http://localhost:5403/api/v1', apiKey: 'space-key' },
      googleMaps: { apiKey: 'maps-key' },
      aws: { region: 'eu-west-1', accessKeyId: 'aws-id', secretAccessKey: 'aws-secret', s3Bucket: 'padelcloud-clubes' },
    });
  });

  test('usa el puerto 3000 si no se indica PORT', () => {
    expect(loadConfig(without('PORT')).port).toBe(3000);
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
  ])('rechaza %s=%s por su esquema', (name, value) => {
    expect(() => loadConfig({ ...validEnv(), [name]: value })).toThrow(new RegExp(name));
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
