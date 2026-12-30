// Contra el contenedor: docker compose up --build --wait (desde gateway); levanta también Jugadores.
const { randomUUID } = require('node:crypto');

const BASE = process.env.BASE_URL || 'http://localhost:8080';
const LIMITE = 120; // peticiones por minuto de un jugador

const cuenta = {
  nombre: 'Ana López',
  email: `ana-${randomUUID()}@example.com`,
  password: 'padel-1234',
  nivel: 3.5,
  ciudad: 'Sevilla',
};

const post = (path, body) =>
  fetch(BASE + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const get = (path, token) => fetch(BASE + path, { headers: token ? { Authorization: `Bearer ${token}` } : {} });

let alta, id, token;
beforeAll(async () => {
  alta = await post('/api/v1/jugadores', cuenta);
  ({ id } = await alta.json());
  ({ token } = await (await post('/api/v1/auth/login', cuenta)).json());
});

describe('gateway en contenedor', () => {
  test('GET /health responde ok', async () => {
    const res = await get('/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'ok', service: 'gateway' });
  });

  test('sin token: 401 UNAUTHORIZED', async () => {
    const res = await get('/api/v1/jugadores');
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: 'UNAUTHORIZED', requestId: res.headers.get('x-request-id') });
  });

  test('enruta a Jugadores: alta, login y lectura con el token que emite', async () => {
    expect(alta.status).toBe(201);
    const res = await get(`/api/v1/jugadores/${id}`, token);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id, email: cuenta.email });
  });

  test('un servicio sin URL: 503 SERVICE_UNAVAILABLE', async () => {
    const res = await get('/api/v1/ranking');
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({
      error: 'SERVICE_UNAVAILABLE',
      details: [{ field: 'dependency', message: 'ranking' }],
    });
  });

  test('publica la documentación en /api/v1/docs/ y la de Jugadores', async () => {
    const docs = await get('/api/v1/docs/');
    expect(docs.status).toBe(200);
    expect(await docs.text()).toContain('PadelCloud · API');

    const spec = await get('/api/v1/docs/jugadores/openapi.json');
    expect(spec.status).toBe(200);
    expect((await spec.json()).openapi).toMatch(/^3\./);
  });

  // El último: agota el límite del jugador de prueba.
  test('al pasar el límite por minuto: 429 con Retry-After', async () => {
    const respuestas = await Promise.all(Array.from({ length: LIMITE + 1 }, () => get('/api/v1/no-existe', token)));
    const limitadas = respuestas.filter((r) => r.status === 429);

    expect(limitadas.length).toBeGreaterThan(0);
    expect(Number(limitadas[0].headers.get('retry-after'))).toBeGreaterThan(0);
    expect((await limitadas[0].json()).error).toBe('TOO_MANY_REQUESTS');
    expect(respuestas.some((r) => r.status === 404)).toBe(true);
  });
});
