const http = require('node:http');
const { createHttpClient } = require('../../src/clients/http');
const { register } = require('../../src/middlewares/metrics');

// Servidor falso: cada test decide cómo responde y cuenta las peticiones que le llegan.
let server;
let baseUrl;
let responder;
let received;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      received.push({ method: req.method, url: req.url, headers: req.headers, body });
      responder(req, res);
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});
afterAll(() => new Promise((resolve) => server.close(resolve)));
beforeEach(() => {
  received = [];
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

const reply = (status, body) => (req, res) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(body === undefined ? '' : JSON.stringify(body));
};
const sequence = (...handlers) => {
  let i = 0;
  return (req, res) => handlers[Math.min(i++, handlers.length - 1)](req, res);
};

// Esperas cortas para que los tests vayan rápidos; los valores reales son los de comunicacion.md §7.
const newClient = (options = {}) =>
  createHttpClient({ name: 'reservas', baseUrl, timeout: 200, retryDelays: [10, 20], ...options });

describe('Cliente HTTP · respuestas', () => {
  test('2xx devuelve el cuerpo y reenvía el JWT y el X-Request-Id', async () => {
    responder = reply(200, { id: 'r1' });

    const data = await newClient().request({ method: 'GET', path: '/r1', ctx: { authorization: 'Bearer abc', requestId: 'req-1' } });

    expect(data).toEqual({ id: 'r1' });
    expect(received[0]).toMatchObject({ method: 'GET', url: '/r1' });
    expect(received[0].headers).toMatchObject({ authorization: 'Bearer abc', 'x-request-id': 'req-1' });
  });

  test('envía el cuerpo en JSON y las cabeceras fijas del cliente', async () => {
    responder = reply(201, { id: 'r2' });

    await newClient({ headers: { 'x-api-key': 'k' } }).request({ method: 'POST', body: { a: 1 } });

    expect(JSON.parse(received[0].body)).toEqual({ a: 1 });
    expect(received[0].headers).toMatchObject({ 'content-type': 'application/json', 'x-api-key': 'k' });
  });

  test('204 devuelve undefined', async () => {
    responder = reply(204);

    await expect(newClient().request({ method: 'DELETE', path: '/r1' })).resolves.toBeUndefined();
  });

  test.each([400, 403, 404, 409])('%i se devuelve con el mismo código y error, sin reintentar', async (status) => {
    responder = reply(status, { error: 'PISTA_OCUPADA', message: 'La pista está ocupada', details: [{ field: 'x', message: 'y' }] });

    await expect(newClient().request({ method: 'PUT', path: '/r1', body: {} })).rejects.toMatchObject({
      status,
      code: 'PISTA_OCUPADA',
      message: 'La pista está ocupada',
      details: [{ field: 'x', message: 'y' }],
    });
    expect(received).toHaveLength(1);
  });

  test('un 4xx sin cuerpo usa el código por defecto', async () => {
    responder = reply(404);

    await expect(newClient().request({ method: 'GET', path: '/x' })).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });

  test('401 del servicio llamado es un fallo de integración → 500', async () => {
    responder = reply(401, { error: 'UNAUTHORIZED' });

    await expect(newClient().request({ method: 'GET', path: '/r1' })).rejects.toMatchObject({ status: 500, code: 'INTERNAL_ERROR' });
  });

  test('5xx → 503 SERVICE_UNAVAILABLE con la dependencia', async () => {
    responder = reply(500);

    await expect(newClient().request({ method: 'POST', body: {} })).rejects.toMatchObject({
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
      details: [{ field: 'dependency', message: 'reservas' }],
    });
  });

  test.each([408, 429])('%i (servicio saturado) es un fallo temporal → 503, no del usuario', async (status) => {
    responder = reply(status, { error: 'TOO_MANY_REQUESTS' });

    await expect(newClient({ retryDelays: [] }).request({ method: 'POST', body: {} })).rejects.toMatchObject({ status: 503 });
  });

  test('un 2xx que no es JSON cuenta como fallo → 503', async () => {
    responder = (req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<html>proxy</html>');
    };

    await expect(newClient().request({ method: 'POST', body: {} })).rejects.toMatchObject({ status: 503 });
  });

  test('el 503 deja en el log la causa y el X-Request-Id', async () => {
    responder = (req, res) => setTimeout(() => reply(200, {})(req, res), 400);

    await newClient({ retryDelays: [] }).request({ method: 'GET', path: '/lenta', ctx: { requestId: 'req-9' } }).catch(() => {});
    expect(console.error).toHaveBeenCalledWith('[req-9] reservas no disponible: timeout');
  });

  test('timeout → 503', async () => {
    responder = (req, res) => setTimeout(() => reply(200, {})(req, res), 400);

    await expect(newClient({ retryDelays: [] }).request({ method: 'GET', path: '/lenta' })).rejects.toMatchObject({ status: 503 });
  });

  test('servicio caído (conexión rechazada) → 503', async () => {
    const client = createHttpClient({ name: 'reservas', baseUrl: 'http://127.0.0.1:1', retryDelays: [] });

    await expect(client.request({ method: 'GET', path: '/r1' })).rejects.toMatchObject({ status: 503 });
  });
});

describe('Cliente HTTP · reintentos', () => {
  test.each(['GET', 'PUT', 'DELETE'])('%s se reintenta 2 veces tras un 5xx', async (method) => {
    responder = sequence(reply(503), reply(502), reply(200, { ok: true }));

    await expect(newClient().request({ method, path: '/r1' })).resolves.toEqual({ ok: true });
    expect(received).toHaveLength(3);
  });

  test('GET se rinde tras 2 reintentos → 503', async () => {
    responder = reply(500);

    await expect(newClient().request({ method: 'GET', path: '/r1' })).rejects.toMatchObject({ status: 503 });
    expect(received).toHaveLength(3);
  });

  test('POST nunca se reintenta', async () => {
    responder = sequence(reply(500), reply(201, {}));

    await expect(newClient().request({ method: 'POST', body: {} })).rejects.toMatchObject({ status: 503 });
    expect(received).toHaveLength(1);
  });
});

describe('Cliente HTTP · circuit breaker', () => {
  const fallar = (client, veces) =>
    Promise.allSettled(Array.from({ length: veces }, () => client.request({ method: 'POST', body: {} })));

  test('se abre con 5 fallos y ya no llama al servicio → 503', async () => {
    responder = reply(500);
    const client = newClient();
    await fallar(client, 5);
    received = [];

    await expect(client.request({ method: 'GET', path: '/r1' })).rejects.toMatchObject({ status: 503 });
    expect(client.circuit.opened).toBe(true);
    expect(received).toHaveLength(0);
  });

  test('los 429 sí abren el breaker', async () => {
    responder = reply(429);
    const client = newClient();
    await fallar(client, 5);

    expect(client.circuit.opened).toBe(true);
  });

  test('los 4xx no abren el breaker', async () => {
    responder = reply(409, { error: 'CONFLICT' });
    const client = newClient();
    await fallar(client, 6);

    expect(client.circuit.opened).toBe(false);
    expect(received).toHaveLength(6);
  });

  test('vuelve a probar tras resetTimeout y se cierra si el servicio responde', async () => {
    responder = reply(500);
    const client = newClient({ breaker: { volumeThreshold: 5, errorThresholdPercentage: 50, resetTimeout: 50 } });
    await fallar(client, 5);
    responder = reply(200, { id: 'r1' });
    await new Promise((resolve) => setTimeout(resolve, 80));

    await expect(client.request({ method: 'GET', path: '/r1' })).resolves.toEqual({ id: 'r1' });
    expect(client.circuit.closed).toBe(true);
  });
});

describe('Cliente HTTP · métricas', () => {
  // Cada test usa su propia dependencia, para no mezclar sus series con las de otros clientes.
  let dependencia = 0;
  const clienteMedido = (options) => newClient({ name: `dep-${++dependencia}`, ...options });

  async function serie(metrica, labels) {
    const { values } = await register.getSingleMetric(metrica).get();
    const coincide = (v) => Object.entries(labels).every(([k, val]) => v.labels[k] === val);
    return values.find(coincide)?.value;
  }
  const llamadas = (client, resultado) =>
    serie('dependencia_llamadas_total', { dependencia: client.circuit.name, resultado });
  const intentos = (client) =>
    serie('dependencia_duracion_segundos', { dependencia: client.circuit.name, le: '+Inf' });
  const estado = (client) => serie('circuito_estado', { dependencia: client.circuit.name });

  test('al crear el cliente, sus series existen a 0 y el breaker está cerrado', async () => {
    const client = clienteMedido();

    for (const resultado of ['ok', 'error_cliente', 'caida', 'rechazada']) expect(await llamadas(client, resultado)).toBe(0);
    expect(await estado(client)).toBe(0);
  });

  test('una llamada que va bien cuenta como ok y mide su duración', async () => {
    responder = reply(200, { id: 'r1' });
    const client = clienteMedido();

    await client.request({ method: 'GET', path: '/r1' });

    expect(await llamadas(client, 'ok')).toBe(1);
    expect(await intentos(client)).toBe(1);
  });

  test('un 4xx cuenta como error_cliente', async () => {
    responder = reply(409, { error: 'CONFLICT' });
    const client = clienteMedido();

    await expect(client.request({ method: 'POST', body: {} })).rejects.toMatchObject({ status: 409 });

    expect(await llamadas(client, 'error_cliente')).toBe(1);
  });

  test('un 5xx con sus reintentos cuenta una sola llamada caida y mide cada intento', async () => {
    responder = reply(500);
    const client = clienteMedido();

    await expect(client.request({ method: 'GET', path: '/r1' })).rejects.toMatchObject({ status: 503 });

    expect(await llamadas(client, 'caida')).toBe(1);
    expect(await intentos(client)).toBe(3);
  });

  test('con el breaker abierto: circuito_estado 2 y la llamada cuenta como rechazada, sin medir intento', async () => {
    responder = reply(500);
    const client = clienteMedido();
    await Promise.allSettled(Array.from({ length: 5 }, () => client.request({ method: 'POST', body: {} })));
    const medidos = await intentos(client);

    await expect(client.request({ method: 'POST', body: {} })).rejects.toMatchObject({ status: 503 });

    expect(await estado(client)).toBe(2);
    expect(await llamadas(client, 'rechazada')).toBe(1);
    expect(await intentos(client)).toBe(medidos);
  });

  test('semiabierto (1) tras resetTimeout y cerrado (0) cuando el servicio vuelve', async () => {
    responder = reply(500);
    const client = clienteMedido({ breaker: { volumeThreshold: 5, errorThresholdPercentage: 50, resetTimeout: 50 } });
    await Promise.allSettled(Array.from({ length: 5 }, () => client.request({ method: 'POST', body: {} })));
    await new Promise((resolve) => setTimeout(resolve, 80));

    expect(await estado(client)).toBe(1);
    responder = reply(200, { id: 'r1' });
    await client.request({ method: 'GET', path: '/r1' });
    expect(await estado(client)).toBe(0);
  });
});
