// Escenarios de clubes con otros servicios, siempre a través del gateway. Cómo levantarlos:
// tests/integration/docker-compose.yml. Pensados para el integration.yml de P1 (#118).
const { randomUUID } = require('node:crypto');
const jwt = require('jsonwebtoken');
const { client } = require('../helpers/http');
const { waitFor } = require('../helpers/waitFor');
const { datosClub } = require('../helpers/clubes');
const { sevilla } = require('../geocoding-stub/direcciones.json');

const api = client(process.env.GATEWAY_URL || 'http://localhost:8080');

// Cuenta nueva en Jugadores, con el token de su primer login.
async function registrarAdmin() {
  const cuenta = { nombre: 'Ana López', email: `${randomUUID()}@example.com`, password: 'padelcloud-2026' };
  const registro = await api.post('/api/v1/jugadores', { body: { ...cuenta, rol: 'admin_club' } });
  expect(registro.status).toBe(201);
  const login = await api.post('/api/v1/auth/login', { body: cuenta });
  expect(login.status).toBe(200);
  return login.body.token;
}

const clubIdDe = (token) => jwt.decode(token).clubId ?? null;

async function renovar(token) {
  const { status, body } = await api.post('/api/v1/auth/refresh', { token });
  expect(status).toBe(200);
  return body.token;
}

// Renueva el token hasta que lleva ese clubId: Jugadores lo asigna al recibir el evento.
const tokenConClub = (token, clubId) => waitFor(() => renovar(token), (nuevo) => clubIdDe(nuevo) === clubId);

describe('alta y baja de un club → Jugadores', () => {
  test('club.creado asigna el clubId a su admin y club.eliminado se lo quita', async () => {
    const token = await registrarAdmin();
    expect(clubIdDe(token)).toBeNull();

    const alta = await api.post('/api/v1/clubes', { token, body: datosClub({ direccion: sevilla.direccion }) });
    expect(alta.status).toBe(201);
    const tokenDelClub = await tokenConClub(token, alta.body.id);
    expect(clubIdDe(tokenDelClub)).toBe(alta.body.id);

    const baja = await api.delete(`/api/v1/clubes/${alta.body.id}`, { token: tokenDelClub });
    expect(baja.status).toBe(204);
    expect(clubIdDe(await tokenConClub(tokenDelClub, null))).toBeNull();
  });
});

describe('baja de un club → Reservas', () => {
  // Pendiente de P3: Reservas aún no tiene POST /reservas, no consume pista.* y no está en el compose global.
  test.todo('pista.eliminada cancela las reservas futuras de cada pista (motivo pista_eliminada)');
});
