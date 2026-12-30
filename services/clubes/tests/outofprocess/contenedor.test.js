// Contra el contenedor levantado. Desde services/clubes:
//   docker compose -f docker-compose.yml -f docker-compose.test.yml up --build --wait
// CLUBES_URL apunta al servicio; por defecto, el puerto que publica el compose del servicio.
const BASE = process.env.CLUBES_URL || 'http://localhost:3001';
const CLUB_INEXISTENTE = '65a0000000000000000000ff';

async function get(path) {
  const res = await fetch(BASE + path);
  return { status: res.status, headers: res.headers, body: await res.json() };
}

describe('clubes en contenedor', () => {
  test('GET /health responde ok con Mongo y RabbitMQ conectados', async () => {
    const res = await get('/health');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', service: 'clubes', checks: { mongo: 'ok', rabbitmq: 'ok' } });
  });

  test('la imagen incluye openapi.yaml: el gateway puede leer la especificación', async () => {
    const res = await get('/api/v1/docs/openapi.json');

    expect(res.status).toBe(200);
    expect(res.body.openapi).toMatch(/^3\./);
  });

  test('las peticiones llegan a Mongo: un club que no existe da 404 NOT_FOUND', async () => {
    const res = await get(`/api/v1/clubes/${CLUB_INEXISTENTE}`);

    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ error: 'NOT_FOUND', requestId: res.headers.get('x-request-id') });
  });

  test('GET /metrics responde lo que lee Prometheus, con la petición anterior contada por su patrón', async () => {
    const res = await fetch(`${BASE}/metrics`);
    const text = await res.text();

    expect(res.status).toBe(200);
    expect(text).toMatch(/http_requests_total\{method="GET",route="\/api\/v1\/clubes\/:id",status="404"\} [1-9]/);
    expect(text).toContain('outbox_eventos_pendientes 0');
  });
});
