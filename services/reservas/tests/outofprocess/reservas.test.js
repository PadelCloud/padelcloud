// Contra los contenedores levantados con el compose de mocks. Desde services/reservas:
//   docker compose -f docker-compose.mock.yml up --build --wait
//   npm run test:outofprocess
// Reservas usa su Mongo, su RabbitMQ y mock-servicios (login, Clubes y SPACE) de verdad.
const RESERVAS = process.env.RESERVAS_URL || 'http://localhost:3000';
const MOCKS = process.env.MOCKS_URL || 'http://localhost:4000';

// Nervión Indoor Pádel (fixtures de dev/mocks): plan Premium, 14 días de antelación y sin
// límite de reservas al mes, para poder repetir los tests sin agotar el cupo.
const NERVION = '6751a0c2e4b0a1b2c3d4e5f8';
const PISTA_NERVION = '6751a0c2e4b0a1b2c3d4e702';
const PISTA_INEXISTENTE = '6751a0c2e4b0a1b2c3d4e7ff';
const MS_DIA = 86_400_000;

async function llamar(method, path, { token, body } = {}) {
  const res = await fetch(`${RESERVAS}${path}`, {
    method,
    headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(body && { 'Content-Type': 'application/json' }) },
    ...(body && { body: JSON.stringify(body) }),
  });
  const texto = await res.text();
  return { status: res.status, headers: res.headers, body: texto ? JSON.parse(texto) : null };
}

async function login(email) {
  const res = await fetch(`${MOCKS}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'padel1234' }),
  });
  return (await res.json()).token;
}

// Una hora en punto de dentro de `dias` días, en horario del club (las 9:00–19:00 UTC caen
// siempre entre las 8:00 y las 23:00 de España).
function hueco(dias) {
  const inicio = new Date(Date.now() + dias * MS_DIA);
  inicio.setUTCHours(9 + Math.floor(Math.random() * 11), 0, 0, 0);
  return { inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 3_600_000).toISOString() };
}

// Los datos del compose se guardan entre ejecuciones: si la hora elegida ya está ocupada (409),
// se prueba con otra.
async function crearReserva(token) {
  for (let intento = 0; intento < 10; intento++) {
    const res = await llamar('POST', '/api/v1/reservas', {
      token,
      body: { clubId: NERVION, pistaId: PISTA_NERVION, ...hueco(2 + (intento % 10)) },
    });
    if (res.status !== 409) return res;
  }
  throw new Error('No se ha encontrado una hora libre');
}

let token;
beforeAll(async () => {
  token = await login('lucia@padelcloud.test');
});

describe('Reservas en contenedor', () => {
  test('GET /health responde ok con Mongo conectado', async () => {
    const res = await llamar('GET', '/health');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok' });
  });

  test('GET /metrics expone las métricas de Prometheus', async () => {
    const res = await fetch(`${RESERVAS}/metrics`);

    expect(res.status).toBe(200);
    expect(await res.text()).toMatch(/http_requests_total/);
  });

  test('sin token responde 401 UNAUTHORIZED', async () => {
    const res = await llamar('GET', '/api/v1/reservas');

    expect(res.status).toBe(401);
    expect(res.body.error).toBe('UNAUTHORIZED');
  });

  test('valida el token que firma Jugadores (el login del mock): 200 en el listado', async () => {
    const res = await llamar('GET', '/api/v1/reservas', { token });

    expect(res.status).toBe(200);
    expect(res.headers.get('x-total-count')).toMatch(/^\d+$/);
  });

  test('crear, leer, cancelar y borrar una reserva (Mongo, Clubes y SPACE de verdad)', async () => {
    const creada = await crearReserva(token);
    expect(creada.status).toBe(201);
    expect(creada.headers.get('location')).toBe(`/api/v1/reservas/${creada.body.id}`);
    // 1 h en la pista de 24 €/h: el precio sale de la pista que devuelve Clubes.
    expect(creada.body).toMatchObject({ estado: 'confirmada', precio: 24, clubId: NERVION });

    const url = `/api/v1/reservas/${creada.body.id}`;
    expect((await llamar('GET', url, { token })).status).toBe(200);

    const { inicio, fin } = creada.body;
    const cancelada = await llamar('PUT', url, { token, body: { inicio, fin, estado: 'cancelada', abierta: false } });
    expect(cancelada.status).toBe(200);
    expect(cancelada.body.estado).toBe('cancelada');

    expect((await llamar('DELETE', url, { token })).status).toBe(204);
    expect((await llamar('GET', url, { token })).status).toBe(404);
  });

  test('una pista que Clubes no conoce da 404 NOT_FOUND', async () => {
    const res = await llamar('POST', '/api/v1/reservas', {
      token,
      body: { clubId: NERVION, pistaId: PISTA_INEXISTENTE, ...hueco(2) },
    });

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('NOT_FOUND');
  });

  test('aplica el plan del club leído de SPACE: condiciones y antelación', async () => {
    const condiciones = await llamar('GET', `/api/v1/reservas/condiciones?clubId=${NERVION}`, { token });
    expect(condiciones.status).toBe(200);
    expect(condiciones.body).toMatchObject({ antelacionDias: 14, cancelacionLluvia: true });

    const lejos = await llamar('POST', '/api/v1/reservas', {
      token,
      body: { clubId: NERVION, pistaId: PISTA_NERVION, ...hueco(20) },
    });
    expect(lejos.status).toBe(403);
    expect(lejos.body.error).toBe('PLAN_LIMIT_EXCEEDED');
  });
});
