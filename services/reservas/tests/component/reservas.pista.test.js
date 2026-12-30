// La pista de la reserva: de PistaMV o, si falta, de Clubes. De ella salen el club, el
// horario y el precio.
jest.mock('../../src/events/publisher', () => ({ publicar: jest.fn().mockResolvedValue(true) }));
jest.mock('../../src/clients/space', () => require('../helpers/space').planHolgado());
jest.mock('../../src/clients/clubes', () => ({ obtenerPista: jest.fn() }));

const { createApp } = require('../../src/app');
const clubes = require('../../src/clients/clubes');
const { PistaMV } = require('../../src/models/PistaMV');
const pistasMV = require('../../src/services/pistasMV');
const { IDS, enDias, cuerpo, insertar, cliente, fieldsOf, pistaDeTest, guardarPistas } = require('../helpers/reservas');
const db = require('../helpers/db');

const { crear, actualizar } = cliente(createApp());
const { CLUB, PISTA, PISTA_OTRO_CLUB } = IDS;

// Solo de 9:00 a 14:00 (hora de España) todos los días.
const DE_MAÑANA = [{ dias: [1, 2, 3, 4, 5, 6, 7], apertura: '09:00', cierre: '14:00' }];
const conHorario = (horario) => pistasMV.guardar(pistaDeTest({ horario }), '2026-06-01T00:00:00Z');

beforeAll(db.connect);
beforeEach(async () => {
  clubes.obtenerPista.mockReset();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  await guardarPistas();
});
afterEach(async () => {
  jest.restoreAllMocks();
  await db.clear();
});
afterAll(db.disconnect);

describe('POST /api/v1/reservas · pista', () => {
  it('guarda el precio de la pista por las horas reservadas', async () => {
    const res = await crear(cuerpo({ inicio: enDias(2, '10:00'), fin: enDias(2, '12:00') }));

    expect(res.status).toBe(201);
    expect(res.body.precio).toBe(40);
    expect(clubes.obtenerPista).not.toHaveBeenCalled();
  });

  it('si la pista no está en PistaMV la pide a Clubes y la guarda', async () => {
    await PistaMV.deleteMany({});
    clubes.obtenerPista.mockResolvedValue({ ...pistaDeTest(), id: PISTA, precioHora: 12 });

    const res = await crear(cuerpo({ inicio: enDias(2, '10:00'), fin: enDias(2, '11:00') }));

    expect(res.status).toBe(201);
    expect(res.body.precio).toBe(12);
    expect(clubes.obtenerPista).toHaveBeenCalledWith(CLUB, PISTA);
    expect(await PistaMV.exists({ pistaId: PISTA })).toBeTruthy();
  });

  it.each([
    ['no existe ni en PistaMV ni en Clubes', async () => { await PistaMV.deleteMany({}); clubes.obtenerPista.mockResolvedValue(null); }, {}],
    ['es de otro club', async () => {}, { pistaId: PISTA_OTRO_CLUB }],
    ['está eliminada', () => pistasMV.marcarEliminada({ pistaId: PISTA, clubId: CLUB }, '2026-06-01T00:00:00Z'), {}],
  ])('devuelve 404 si la pista %s', async (_, preparar, cambios) => {
    await preparar();

    const res = await crear(cuerpo(cambios));

    expect(res.status).toBe(404);
    expect(res.body.error).toBe('NOT_FOUND');
  });

  it('devuelve 503 si hay que pedir la pista a Clubes y no responde', async () => {
    await PistaMV.deleteMany({});
    clubes.obtenerPista.mockRejectedValue(new Error('Breaker is open'));

    const res = await crear(cuerpo());

    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ error: 'SERVICE_UNAVAILABLE', details: [{ field: 'dependency', message: 'clubes' }] });
  });

  it('devuelve 400 si el club está cerrado a esa hora', async () => {
    await conHorario(DE_MAÑANA);

    // Las 18:00 UTC son las 19:00 o las 20:00 en España: cerrado.
    const res = await crear(cuerpo({ inicio: enDias(2, '18:00'), fin: enDias(2, '19:00') }));

    expect(res.status).toBe(400);
    expect(fieldsOf(res)).toEqual(['inicio']);
    expect(res.body.details[0].message).toBe('El club está cerrado a esa hora');
  });
});

describe('PUT /api/v1/reservas/:id · pista', () => {
  const put = (reserva, cambios = {}) => ({
    inicio: reserva.inicio.toISOString(), fin: reserva.fin.toISOString(), estado: 'confirmada', abierta: false, ...cambios,
  });

  it('al cambiar la hora recalcula el precio', async () => {
    const reserva = await insertar({ precio: 30 });

    const res = await actualizar(reserva.id, put(reserva, { inicio: enDias(3, '10:00'), fin: enDias(3, '11:00') }));

    expect(res.status).toBe(200);
    expect(res.body.precio).toBe(20);
  });

  it('devuelve 400 si la nueva hora cae con el club cerrado', async () => {
    const reserva = await insertar({ inicio: enDias(2, '10:00'), fin: enDias(2, '11:00') });
    await conHorario(DE_MAÑANA);

    const res = await actualizar(reserva.id, put(reserva, { inicio: enDias(2, '18:00'), fin: enDias(2, '19:00') }));

    expect(res.status).toBe(400);
    expect(fieldsOf(res)).toEqual(['inicio']);
  });

  it('devuelve 409 si se cambia la hora y la pista ya no existe', async () => {
    const reserva = await insertar();
    await pistasMV.marcarEliminada({ pistaId: PISTA, clubId: CLUB }, '2026-06-01T00:00:00Z');

    const res = await actualizar(reserva.id, put(reserva, { inicio: enDias(3, '10:00'), fin: enDias(3, '11:00') }));

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('INVALID_STATE');
  });

  it('sin cambiar la hora no necesita la pista (abrir o cancelar funcionan con Clubes caído)', async () => {
    const reserva = await insertar();
    await PistaMV.deleteMany({});
    clubes.obtenerPista.mockRejectedValue(new Error('Breaker is open'));

    expect((await actualizar(reserva.id, put(reserva, { abierta: true }))).status).toBe(200);
    expect((await actualizar(reserva.id, put(reserva, { estado: 'cancelada' }))).status).toBe(200);
    expect(clubes.obtenerPista).not.toHaveBeenCalled();
  });
});
