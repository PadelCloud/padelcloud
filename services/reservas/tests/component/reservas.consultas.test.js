jest.mock('../../src/clients/space', () => require('../helpers/space').planHolgado());
const { createApp } = require('../../src/app');
const { tokenFor } = require('../helpers/auth');
const { IDS, enDias, insertar, cliente, fieldsOf, guardarPistas } = require('../helpers/reservas');
const db = require('../helpers/db');

const { listar, obtener, ocupacion } = cliente(createApp());
const { CLUB, OTRO_CLUB, PISTA, OTRA_PISTA, LUCIA, PABLO, ANA } = IDS;

beforeAll(db.connect);
beforeEach(guardarPistas);
afterEach(db.clear);
afterAll(db.disconnect);

const ids = (res) => res.body.map((r) => r.id);

describe('GET /api/v1/reservas/:id', () => {
  let reserva;
  beforeEach(async () => {
    reserva = await insertar();
  });

  it.each([
    ['al creador', () => tokenFor('jugador')],
    ['a otro jugador de la reserva', () => tokenFor('jugador', { sub: PABLO })],
    ['al admin del club', () => tokenFor('admin_club')],
  ])('la devuelve %s', async (_quien, token) => {
    const res = await obtener(reserva.id, token());

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: reserva.id, clubId: CLUB, estado: 'confirmada' });
  });

  it('devuelve 403 a quien no juega en ella', async () => {
    expect((await obtener(reserva.id, tokenFor('jugador', { sub: ANA }))).status).toBe(403);
  });

  it('devuelve 403 al admin de otro club', async () => {
    expect((await obtener(reserva.id, tokenFor('admin_club', { clubId: OTRO_CLUB }))).status).toBe(403);
  });

  it('devuelve 404 si no existe y 400 si el id está mal formado', async () => {
    expect((await obtener('6751a0c2e4b0a1b2c3d4e6ff')).status).toBe(404);
    expect((await obtener('abc')).body.error).toBe('INVALID_ID');
  });
});

describe('GET /api/v1/reservas', () => {
  it('un jugador ve solo las reservas en las que juega, ordenadas por inicio', async () => {
    const tarde = await insertar({ inicio: enDias(3, '19:00'), fin: enDias(3, '20:00') });
    const pronto = await insertar({ inicio: enDias(1, '10:00'), fin: enDias(1, '11:00') });
    await insertar({ jugadorId: ANA, jugadores: [ANA], pistaId: OTRA_PISTA });

    const res = await listar();

    expect(res.status).toBe(200);
    expect(ids(res)).toEqual([pronto.id, tarde.id]);
    expect(res.headers['x-total-count']).toBe('2');
  });

  it('incluye las reservas en las que otro te ha añadido', async () => {
    await insertar({ jugadorId: PABLO, jugadores: [PABLO, LUCIA] });

    expect((await listar()).body).toHaveLength(1);
  });

  it('a un jugador le ignora ?jugador= de otro: siempre ve las suyas', async () => {
    const mia = await insertar();
    await insertar({ jugadorId: PABLO, jugadores: [PABLO], pistaId: OTRA_PISTA });

    expect(ids(await listar({ jugador: PABLO }))).toEqual([mia.id]);
  });

  it('un admin ve las reservas de su club y puede filtrar por jugador', async () => {
    await insertar();
    await insertar({ jugadorId: ANA, jugadores: [ANA], pistaId: OTRA_PISTA });
    await insertar({ clubId: OTRO_CLUB, pistaId: OTRA_PISTA, inicio: enDias(4, '10:00'), fin: enDias(4, '11:00') });
    const admin = tokenFor('admin_club');

    expect((await listar({}, admin)).body).toHaveLength(2);
    expect((await listar({ jugador: ANA }, admin)).body).toHaveLength(1);
  });

  it('a un admin sin club le devuelve una lista vacía', async () => {
    await insertar();

    const res = await listar({}, tokenFor('admin_club', { clubId: undefined }));

    expect(res.status).toBe(200);
    expect(res.body).toEqual([]);
    expect(res.headers['x-total-count']).toBe('0');
  });

  it('filtra por fecha (día UTC de inicio) y por pista', async () => {
    await insertar({ inicio: enDias(1, '10:00'), fin: enDias(1, '11:00') });
    const buscada = await insertar({ inicio: enDias(2, '10:00'), fin: enDias(2, '11:00'), pistaId: OTRA_PISTA });
    await insertar({ inicio: enDias(2, '12:00'), fin: enDias(2, '13:00') });

    const res = await listar({ fecha: enDias(2, '00:00').slice(0, 10), pistaId: OTRA_PISTA });

    expect(ids(res)).toEqual([buscada.id]);
  });

  it('pagina con limit y offset y da el total en X-Total-Count', async () => {
    for (const dia of [1, 2, 3]) await insertar({ inicio: enDias(dia, '10:00'), fin: enDias(dia, '11:00') });

    const res = await listar({ limit: 1, offset: 1 });

    expect(res.body).toHaveLength(1);
    expect(res.body[0].inicio).toBe(enDias(2, '10:00'));
    expect(res.headers['x-total-count']).toBe('3');
  });

  it('devuelve 400 con los parámetros mal formados', async () => {
    const res = await listar({ pistaId: 'x', fecha: '20-12-2026', limit: 500, offset: -1 });

    expect(res.status).toBe(400);
    expect(fieldsOf(res)).toEqual(['fecha', 'limit', 'offset', 'pistaId']);
  });
});

describe('GET /api/v1/reservas/ocupacion', () => {
  const dia = (n) => ({ clubId: CLUB, desde: enDias(n, '00:00'), hasta: enDias(n + 1, '00:00') });

  it('devuelve las horas ocupadas del club ese día, marcando las tuyas, sin datos de jugadores', async () => {
    await insertar();
    await insertar({ jugadorId: ANA, jugadores: [ANA], pistaId: OTRA_PISTA });

    const res = await ocupacion(dia(2));

    expect(res.status).toBe(200);
    expect(res.body).toEqual(
      expect.arrayContaining([
        { pistaId: PISTA, inicio: enDias(2, '18:00'), fin: enDias(2, '19:30'), tuya: true },
        { pistaId: OTRA_PISTA, inicio: enDias(2, '18:00'), fin: enDias(2, '19:30'), tuya: false },
      ]),
    );
    expect(res.body).toHaveLength(2);
  });

  it('no incluye canceladas, otros días ni otros clubes', async () => {
    await insertar({ estado: 'cancelada' });
    await insertar({ inicio: enDias(3, '18:00'), fin: enDias(3, '19:30') });
    await insertar({ clubId: OTRO_CLUB });

    expect((await ocupacion(dia(2))).body).toEqual([]);
  });

  it('devuelve 400 si falta el club o el intervalo no es válido', async () => {
    expect(fieldsOf(await ocupacion({}))).toEqual(['clubId', 'desde', 'hasta']);
    expect(fieldsOf(await ocupacion({ ...dia(2), hasta: enDias(1, '00:00') }))).toEqual(['hasta']);
    expect(fieldsOf(await ocupacion({ ...dia(2), hasta: enDias(40, '00:00') }))).toEqual(['hasta']);
  });
});
