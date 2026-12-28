// Escenarios de clubes con otros servicios, siempre a través del gateway. Cómo levantarlos:
// tests/integration/docker-compose.yml. Pensados para el integration.yml de P1 (#118).
const { randomUUID } = require('node:crypto');
const jwt = require('jsonwebtoken');
const broker = require('../helpers/broker');
const { client } = require('../helpers/http');
const { waitFor } = require('../helpers/waitFor');
const { datosClub } = require('../helpers/clubes');
const { sevilla } = require('../geocoding-stub/direcciones.json');

const api = client(process.env.GATEWAY_URL || 'http://localhost:8080');

// Cuenta nueva en Jugadores, con el token de su primer login.
async function registrar(rol, perfil = {}) {
  const cuenta = { nombre: 'Ana López', email: `${randomUUID()}@example.com`, password: 'padelcloud-2026' };
  const registro = await api.post('/api/v1/jugadores', { body: { ...cuenta, ...perfil, rol } });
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
    const token = await registrar('admin_club');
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
  // Dentro de la antelación del plan Básico (3 días) y del horario del club, que abre todos los días.
  const HORARIO = [{ dias: [1, 2, 3, 4, 5, 6, 7], apertura: '08:00', cierre: '23:00' }];
  const manana = (hora) => {
    const fecha = new Date(Date.now() + 24 * 60 * 60 * 1000);
    fecha.setUTCHours(hora, 0, 0, 0);
    return fecha.toISOString();
  };

  let eventos;
  beforeAll(async () => {
    eventos = await broker.connect();
  });
  afterAll(() => eventos.close());

  async function crear(path, token, body) {
    const res = await api.post(path, { token, body });
    expect(res).toMatchObject({ status: 201 });
    return res.body;
  }

  // Club de un admin nuevo con tantas pistas como se pidan (Básico permite 2).
  async function clubConPistas(numPistas) {
    const token = await registrar('admin_club');
    const club = await crear('/api/v1/clubes', token, datosClub({ direccion: sevilla.direccion, horario: HORARIO }));
    const tokenDelClub = await tokenConClub(token, club.id);
    const pistas = [];
    for (let i = 1; i <= numPistas; i += 1) {
      pistas.push(await crear(`/api/v1/clubes/${club.id}/pistas`, tokenDelClub, { nombre: `Pista ${i}`, tipo: 'cristal', exterior: true, precioHora: 16 }));
    }
    return { id: club.id, token: tokenDelClub, pistas };
  }

  const reservar = (token, club, pista, hora) =>
    crear('/api/v1/reservas', token, { clubId: club.id, pistaId: pista.id, inicio: manana(hora), fin: manana(hora + 1), jugadores: [] });

  test('pista.eliminada cancela las reservas futuras de cada pista (motivo pista_eliminada), sin tocar las de otros clubes', async () => {
    const [club, otroClub, jugador] = await Promise.all([clubConPistas(2), clubConPistas(1), registrar('jugador', { ciudad: 'Sevilla', nivel: 3 })]);
    const reservas = [await reservar(jugador, club, club.pistas[0], 10), await reservar(jugador, club, club.pistas[1], 12)];
    const ajena = await reservar(jugador, otroClub, otroClub.pistas[0], 14);
    const canceladas = await eventos.listen('reserva.cancelada');
    const estadoDe = async ({ id }) => (await api.get(`/api/v1/reservas/${id}`, { token: jugador })).body.estado;

    expect((await api.delete(`/api/v1/clubes/${club.id}`, { token: club.token })).status).toBe(204);

    const estadosDeLasReservas = () => Promise.all(reservas.map(estadoDe));
    const todasCanceladas = (estados) => estados.every((estado) => estado === 'cancelada');
    // Cada 250 ms: más seguido, el gateway acaba respondiendo 429 y no se ve el estado.
    const estados = await waitFor(estadosDeLasReservas, todasCanceladas, { pollMs: 250 });
    expect(estados).toEqual(['cancelada', 'cancelada']);
    const avisos = await waitFor(() => canceladas.filter(({ event }) => event.data.clubId === club.id), (recibidos) => recibidos.length >= 2);
    expect(avisos.map(({ event }) => [event.data.reservaId, event.data.motivo]).sort()).toEqual(
      reservas.map(({ id }) => [id, 'pista_eliminada']).sort(),
    );
    expect(await estadoDe(ajena)).toBe('confirmada');
  }, 20_000);
});
