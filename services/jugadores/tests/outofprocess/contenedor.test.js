// Contra el contenedor: docker compose up --build --wait (desde services/jugadores).
const { randomUUID } = require('node:crypto');

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const JUGADORES = '/api/v1/jugadores';
const ID_INEXISTENTE = '65a0000000000000000000ff';

const cuenta = {
  nombre: 'Ana López',
  email: `ana-${randomUUID()}@example.com`,
  password: 'padel-1234',
  nivel: 3.5,
  ciudad: 'Sevilla',
};

async function api(method, path, { body, token } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      ...(body && { 'Content-Type': 'application/json' }),
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: text && JSON.parse(text) };
}

const login = (password = cuenta.password) => api('POST', '/api/v1/auth/login', { body: { email: cuenta.email, password } });

let alta, id, token;
beforeAll(async () => {
  alta = await api('POST', JUGADORES, { body: cuenta });
  id = alta.body.id;
  token = (await login()).body.token;
});

describe('jugadores en contenedor', () => {
  test('GET /health responde ok con Mongo conectado', async () => {
    const res = await api('GET', '/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', service: 'jugadores', checks: { mongo: 'ok' } });
  });

  test('la imagen incluye openapi.yaml', async () => {
    const res = await api('GET', '/api/v1/docs/openapi.json');
    expect(res.status).toBe(200);
    expect(res.body.openapi).toMatch(/^3\./);
  });

  test('el alta da 201 con Location y sin la contraseña', () => {
    expect(alta.status).toBe(201);
    expect(alta.headers.get('location')).toBe(`${JUGADORES}/${id}`);
    expect(alta.body).toMatchObject({ nombre: cuenta.nombre, email: cuenta.email, rol: 'jugador' });
    expect(alta.body).not.toHaveProperty('passwordHash');
  });

  test('alta con datos no válidos: 400 VALIDATION_ERROR', async () => {
    const res = await api('POST', JUGADORES, { body: { ...cuenta, email: 'no-es-un-email' } });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: 'VALIDATION_ERROR', requestId: res.headers.get('x-request-id') });
  });

  test('alta con un email repetido: 409', async () => {
    expect((await api('POST', JUGADORES, { body: cuenta })).status).toBe(409);
  });

  test('login con la contraseña mal: 401 INVALID_CREDENTIALS', async () => {
    const res = await login('otra-clave');
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('INVALID_CREDENTIALS');
  });

  test('sin token: 401 UNAUTHORIZED', async () => {
    const res = await api('GET', `${JUGADORES}/${id}`);
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('UNAUTHORIZED');
  });

  test('un jugador que no existe: 404 NOT_FOUND', async () => {
    const res = await api('GET', `${JUGADORES}/${ID_INEXISTENTE}`, { token });
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('NOT_FOUND');
  });

  test('modificar o borrar el perfil de otra persona: 403', async () => {
    const path = `${JUGADORES}/${ID_INEXISTENTE}`;
    expect((await api('PUT', path, { token, body: cuenta })).status).toBe(403);
    expect((await api('DELETE', path, { token })).status).toBe(403);
  });

  test('el PUT se guarda y lo devuelve el GET', async () => {
    const path = `${JUGADORES}/${id}`;
    const { password: _password, ...perfil } = { ...cuenta, nombre: 'Ana Ruiz', ciudad: 'Cádiz' };
    expect((await api('PUT', path, { token, body: perfil })).status).toBe(200);

    const res = await api('GET', path, { token });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id, nombre: 'Ana Ruiz', ciudad: 'Cádiz' });
  });

  // El último: borra la cuenta que usan los demás.
  test('el DELETE da 204 y después el jugador no existe', async () => {
    const path = `${JUGADORES}/${id}`;
    expect((await api('DELETE', path, { token })).status).toBe(204);
    expect((await api('GET', path, { token })).status).toBe(404);
  });
});
