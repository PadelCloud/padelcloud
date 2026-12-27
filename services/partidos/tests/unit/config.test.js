const cargarConfig = () => {
  let config;
  jest.isolateModules(() => {
    config = require('../../src/config');
  });
  return config;
};

describe('Configuración', () => {
  const original = process.env.INTERNAL_KEY;
  afterEach(() => {
    process.env.INTERNAL_KEY = original;
  });

  test('lee INTERNAL_KEY del entorno', () => {
    process.env.INTERNAL_KEY = 'clave-compartida';

    expect(cargarConfig().internalKey).toBe('clave-compartida');
  });

  test('no arranca sin INTERNAL_KEY', () => {
    delete process.env.INTERNAL_KEY;

    expect(cargarConfig).toThrow('Falta la variable de entorno INTERNAL_KEY');
  });
});

describe('Configuración · JWT_PUBLIC_KEY', () => {
  const original = process.env.JWT_PUBLIC_KEY;
  afterEach(() => {
    process.env.JWT_PUBLIC_KEY = original;
  });

  test('acepta la clave en una línea con \\n literales, como llega en producción', () => {
    process.env.JWT_PUBLIC_KEY = original.trim().replace(/\n/g, '\\n');

    expect(cargarConfig().jwt.publicKey.asymmetricKeyType).toBe('rsa');
  });

  test('no arranca sin JWT_PUBLIC_KEY', () => {
    delete process.env.JWT_PUBLIC_KEY;

    expect(cargarConfig).toThrow('Falta la variable de entorno JWT_PUBLIC_KEY');
  });

  test.each([
    ['entre comillas', `"${original}"`],
    ['cortada', original.slice(0, 120)],
    ['inventada', 'no-es-una-clave'],
  ])('no arranca con una clave %s', (_caso, valor) => {
    process.env.JWT_PUBLIC_KEY = valor;

    expect(cargarConfig).toThrow('JWT_PUBLIC_KEY no es una clave pública PEM válida');
  });
});

describe('Configuración · URLs de otros servicios', () => {
  const originales = { RESERVAS_URL: process.env.RESERVAS_URL, RANKING_URL: process.env.RANKING_URL };
  afterEach(() => Object.assign(process.env, originales));

  test('quita la barra final (la Function URL de AWS acaba en /)', () => {
    process.env.RESERVAS_URL = 'http://reservas:3000/';
    process.env.RANKING_URL = 'https://abc.lambda-url.eu-west-1.on.aws//';

    const config = cargarConfig();
    expect(config.reservasUrl).toBe('http://reservas:3000');
    expect(config.ranking.url).toBe('https://abc.lambda-url.eu-west-1.on.aws');
  });
});

describe('Configuración · RabbitMQ', () => {
  const original = process.env.RABBITMQ_URL;
  afterEach(() => {
    if (original === undefined) delete process.env.RABBITMQ_URL;
    else process.env.RABBITMQ_URL = original;
  });

  test('lee RABBITMQ_URL', () => {
    process.env.RABBITMQ_URL = 'amqp://guest:guest@rabbitmq:5672';

    expect(cargarConfig().rabbitmqUrl).toBe('amqp://guest:guest@rabbitmq:5672');
  });

  test('es opcional: sin ella no se publican eventos (tests y desarrollo sin broker)', () => {
    delete process.env.RABBITMQ_URL;

    expect(cargarConfig().rabbitmqUrl).toBeNull();
  });
});

describe('Configuración · SPACE', () => {
  const original = { url: process.env.SPACE_URL, apiKey: process.env.SPACE_API_KEY };
  afterEach(() => {
    process.env.SPACE_URL = original.url;
    process.env.SPACE_API_KEY = original.apiKey;
  });

  test('lee la URL sin la barra final y la API key', () => {
    process.env.SPACE_URL = 'https://space.score.us.es/';

    expect(cargarConfig().space).toEqual({ url: 'https://space.score.us.es', apiKey: 'test-space-key' });
  });

  test.each(['SPACE_URL', 'SPACE_API_KEY'])('no arranca sin %s', (variable) => {
    delete process.env[variable];

    expect(cargarConfig).toThrow(`Falta la variable de entorno ${variable}`);
  });
});
