// Suscripción del club (B7): GET/PUT /clubes/{id}/suscripcion y el job de cambios pendientes.
// Reglas: pricing.md §5 y la fila del 2026-12-14 de docs/clubes/README.md (la bajada espera a la renovación).
jest.mock('../../src/clients/space');
jest.mock('../../src/events/broker', () => ({ getChannel: jest.fn(() => null) }));

const request = require('supertest');
const app = require('../../src/app');
const space = require('../../src/clients/space');
const Club = require('../../src/models/Club');
const Pista = require('../../src/models/Pista');
const suscripcionService = require('../../src/services/suscripcion');
const cambiosPendientes = require('../../src/jobs/cambiosPendientes');
const { tokenAdmin, tokenJugador, bearer } = require('../helpers/auth');
const { crearClub } = require('../helpers/clubes');
const { connectDb, disconnectDb, DB_TIMEOUT } = require('../helpers/db');
const { expectError, spaceDown } = require('../helpers/errors');

const REQUEST_ID = 'req-suscripcion';
const OTRO_ADMIN_ID = '6751a0c2e4b0a1b2c3d4e6ff';
const NO_EXISTE = '6751a0c2e4b0a1b2c3d4e5aa';
const DAY_MS = 24 * 60 * 60 * 1000;
// Renovación futura del contrato en SPACE (resetTimeStamp de usageLevels).
const RENOVACION = new Date(Date.now() + 10 * DAY_MS).toISOString();

const sin = { packPistas: 0, packReservas: 0 };
const packs = (packPistas = 0, packReservas = 0) => ({ packPistas, packReservas });

const withAuth = (req, token) => (token ? req.set('Authorization', bearer(token)) : req);
const path = (clubId) => `/api/v1/clubes/${clubId}/suscripcion`;
const api = {
  get: (clubId, token = tokenAdmin()) => withAuth(request(app).get(path(clubId)).set('X-Request-Id', REQUEST_ID), token),
  put: (clubId, body, token = tokenAdmin()) => withAuth(request(app).put(path(clubId)).set('X-Request-Id', REQUEST_ID), token).send(body),
};

// Lo que tiene el club en SPACE. updateContract devuelve lo que se le manda, como SPACE.
function contrato(plan, addOns = sin, renovacion = RENOVACION) {
  space.getContract.mockResolvedValue({ plan, addOns, renovacion });
  space.updateContract.mockImplementation(async (_id, sub) => ({ plan: sub.plan, addOns: sub.addOns }));
}

const pistas = (club, n) =>
  Pista.collection.insertMany(Array.from({ length: n }, (_, i) => ({ clubId: club._id, nombre: `Pista ${i + 1}`, tipo: 'cristal', exterior: false, precioHora: 12 })));
const fotos = (n) => Array.from({ length: n }, (_, i) => ({ url: `https://fotos.example/${i}.jpg` }));

const pendienteGuardado = async (club) => (await Club.findById(club._id).lean()).cambioPendiente;
const ponerPendiente = (club, cambio) => Club.updateOne({ _id: club._id }, { $set: { cambioPendiente: cambio } });

beforeAll(connectDb, DB_TIMEOUT);
afterAll(disconnectDb);
beforeEach(async () => {
  jest.resetAllMocks();
  await Promise.all([Club.deleteMany({}), Pista.deleteMany({})]);
});

describe('GET /clubes/{id}/suscripcion', () => {
  test('el dueño ve el plan y los add-ons de SPACE, con 0 en los que no tiene', async () => {
    const club = await crearClub();
    contrato('pro', packs(0, 1));

    const res = await api.get(club.id);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ clubId: club.id, plan: 'pro', addOns: packs(0, 1), cambioPendiente: null });
    expect(space.getContract).toHaveBeenCalledWith(club.id, { requestId: REQUEST_ID });
  });

  test('incluye la bajada pendiente con su fecha', async () => {
    const club = await crearClub();
    contrato('pro');
    await ponerPendiente(club, { plan: 'basico', addOns: packs(1, 0), efectivoEn: new Date(RENOVACION) });

    const res = await api.get(club.id);

    expect(res.body.cambioPendiente).toEqual({ plan: 'basico', addOns: packs(1, 0), efectivoEn: RENOVACION });
  });

  test.each([
    ['otro admin_club', () => tokenAdmin({ sub: OTRO_ADMIN_ID }), 403, 'FORBIDDEN'],
    ['un jugador', () => tokenJugador(), 403, 'FORBIDDEN'],
    ['sin token', () => null, 401, 'UNAUTHORIZED'],
  ])('%s no la puede ver: %d', async (_quien, token, status, error) => {
    const club = await crearClub();

    expectError(await api.get(club.id, token()), status, error);
    expect(space.getContract).not.toHaveBeenCalled();
  });

  test('404 si el club no existe', async () => {
    expectError(await api.get(NO_EXISTE), 404, 'NOT_FOUND');
  });

  test('503 si SPACE no responde', async () => {
    const club = await crearClub();
    space.getContract.mockRejectedValue(spaceDown());

    expectError(await api.get(club.id), 503, 'SERVICE_UNAVAILABLE');
  });
});

describe('PUT /clubes/{id}/suscripcion · subidas (inmediatas)', () => {
  test('subir de Básico a Pro se aplica ya en SPACE', async () => {
    const club = await crearClub();
    contrato('basico');

    const res = await api.put(club.id, { plan: 'pro' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ clubId: club.id, plan: 'pro', addOns: sin, cambioPendiente: null });
    expect(space.updateContract).toHaveBeenCalledWith(club.id, { plan: 'pro', addOns: sin }, { requestId: REQUEST_ID });
  });

  test('añadir un pack se aplica ya', async () => {
    const club = await crearClub();
    contrato('basico');

    const res = await api.put(club.id, { plan: 'basico', addOns: { packPistas: 1 } });

    expect(res.body).toMatchObject({ plan: 'basico', addOns: packs(1, 0), cambioPendiente: null });
    expect(space.updateContract).toHaveBeenCalledWith(club.id, { plan: 'basico', addOns: packs(1, 0) }, expect.anything());
  });

  test('cambiar de plan y de packs a la vez cuenta por el precio: Pro → Básico + 3 packs de reservas (45 €) es una subida', async () => {
    const club = await crearClub();
    contrato('pro');

    const res = await api.put(club.id, { plan: 'basico', addOns: { packReservas: 3 } });

    expect(res.body).toMatchObject({ plan: 'basico', addOns: packs(0, 3), cambioPendiente: null });
    expect(space.updateContract).toHaveBeenCalled();
  });

  test('una subida anula la bajada pendiente', async () => {
    const club = await crearClub();
    contrato('pro');
    await ponerPendiente(club, { plan: 'basico', addOns: sin, efectivoEn: new Date(RENOVACION) });

    const res = await api.put(club.id, { plan: 'premium' });

    expect(res.body).toMatchObject({ plan: 'premium', cambioPendiente: null });
    expect(await pendienteGuardado(club)).toBeNull();
  });

  test('si SPACE falla al subir, la bajada pendiente ya está anulada y el plan no cambia', async () => {
    const club = await crearClub();
    contrato('pro');
    space.updateContract.mockRejectedValue(spaceDown());
    await ponerPendiente(club, { plan: 'basico', addOns: sin, efectivoEn: new Date(RENOVACION) });

    expectError(await api.put(club.id, { plan: 'premium' }), 503, 'SERVICE_UNAVAILABLE');
    expect(await pendienteGuardado(club)).toBeNull();
  });
});

describe('PUT /clubes/{id}/suscripcion · bajadas (en la renovación)', () => {
  test('bajar de Pro a Básico no toca SPACE: queda pendiente para la renovación del contrato', async () => {
    const club = await crearClub();
    contrato('pro');

    const res = await api.put(club.id, { plan: 'basico' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ clubId: club.id, plan: 'pro', addOns: sin, cambioPendiente: { plan: 'basico', addOns: sin, efectivoEn: RENOVACION } });
    expect(space.updateContract).not.toHaveBeenCalled();
    expect(await pendienteGuardado(club)).toMatchObject({ plan: 'basico', efectivoEn: new Date(RENOVACION) });
  });

  test('quitar un pack también espera a la renovación', async () => {
    const club = await crearClub();
    contrato('pro', packs(0, 1));

    const res = await api.put(club.id, { plan: 'pro', addOns: { packReservas: 0 } });

    expect(res.body).toMatchObject({ plan: 'pro', addOns: packs(0, 1), cambioPendiente: { plan: 'pro', addOns: sin } });
    expect(space.updateContract).not.toHaveBeenCalled();
  });

  test('si la renovación de SPACE ya ha pasado, la bajada cuenta para la siguiente', async () => {
    const club = await crearClub();
    contrato('pro', sin, '2020-01-15T09:00:00.000Z');

    const { body } = await api.put(club.id, { plan: 'basico' });

    const efectivoEn = new Date(body.cambioPendiente.efectivoEn);
    expect(efectivoEn.getTime()).toBeGreaterThan(Date.now());
    expect(efectivoEn.getTime()).toBeLessThanOrEqual(Date.now() + 32 * DAY_MS);
    expect(efectivoEn.toISOString()).toMatch(/-15T09:00:00\.000Z$/);
  });

  test('un PUT nuevo sustituye la bajada pendiente', async () => {
    const club = await crearClub();
    contrato('pro');
    await api.put(club.id, { plan: 'basico' });

    const res = await api.put(club.id, { plan: 'basico', addOns: { packPistas: 2 } });

    expect(res.body.cambioPendiente).toMatchObject({ plan: 'basico', addOns: packs(2, 0) });
    expect(await pendienteGuardado(club)).toMatchObject({ plan: 'basico', addOns: packs(2, 0) });
  });

  test('volver a pedir el plan actual cancela la bajada sin llamar a SPACE para cambiar nada', async () => {
    const club = await crearClub();
    contrato('pro');
    await api.put(club.id, { plan: 'basico' });

    const res = await api.put(club.id, { plan: 'pro' });

    expect(res.body).toMatchObject({ plan: 'pro', cambioPendiente: null });
    expect(space.updateContract).not.toHaveBeenCalled();
    expect(await pendienteGuardado(club)).toBeNull();
  });

  test('409 PLAN_DOWNGRADE_CONFLICT si el club tiene más pistas de las que permite el plan nuevo', async () => {
    const club = await crearClub();
    await pistas(club, 5);
    contrato('pro');

    const res = await api.put(club.id, { plan: 'basico' });

    expectError(res, 409, 'PLAN_DOWNGRADE_CONFLICT', [
      { field: 'maxPistas', message: 'Tienes 5 pistas y el plan nuevo permite 2: elimina 3 antes de cambiar' },
    ]);
    expect(await pendienteGuardado(club)).toBeNull();
  });

  test('los packs del plan nuevo cuentan: Básico + 2 packs de pistas admite 6 pistas', async () => {
    const club = await crearClub();
    await pistas(club, 5);
    contrato('pro');

    const res = await api.put(club.id, { plan: 'basico', addOns: { packPistas: 2 } });

    expect(res.status).toBe(200);
    expect(res.body.cambioPendiente).toMatchObject({ plan: 'basico', addOns: packs(2, 0) });
  });

  test('409 con un detalle por cada límite superado (pistas y fotos)', async () => {
    const club = await crearClub({ fotos: fotos(4) });
    await pistas(club, 3);
    contrato('pro');

    const res = await api.put(club.id, { plan: 'basico' });

    expectError(res, 409, 'PLAN_DOWNGRADE_CONFLICT');
    expect(res.body.details.map((d) => d.field)).toEqual(['maxPistas', 'maxFotos']);
  });
});

describe('PUT /clubes/{id}/suscripcion · validación y permisos', () => {
  test.each([
    ['un plan que no existe', { plan: 'oro' }, 'plan'],
    ['sin plan', { addOns: { packPistas: 1 } }, 'plan'],
    ['un pack en Premium', { plan: 'premium', addOns: { packPistas: 1 } }, 'addOns.packPistas'],
    ['una cantidad negativa', { plan: 'pro', addOns: { packReservas: -1 } }, 'addOns.packReservas'],
    ['una cantidad con decimales', { plan: 'pro', addOns: { packReservas: 1.5 } }, 'addOns.packReservas'],
    ['más de 10 packs', { plan: 'pro', addOns: { packPistas: 11 } }, 'addOns.packPistas'],
    ['una cantidad como texto', { plan: 'pro', addOns: { packPistas: '1' } }, 'addOns.packPistas'],
    ['un add-on que no existe', { plan: 'pro', addOns: { packTorneos: 1 } }, 'addOns.packTorneos'],
    ['addOns que no es un objeto', { plan: 'pro', addOns: [1] }, 'addOns'],
  ])('400 con %s, sin llamar a SPACE', async (_caso, body, field) => {
    const club = await crearClub();

    const res = await api.put(club.id, body);

    expectError(res, 400, 'VALIDATION_ERROR');
    expect(res.body.details).toEqual([{ field, message: expect.any(String) }]);
    expect(space.getContract).not.toHaveBeenCalled();
  });

  test('400 si el cuerpo no es un objeto', async () => {
    const club = await crearClub();

    expectError(await api.put(club.id, [{ plan: 'pro' }]), 400, 'VALIDATION_ERROR', [{ field: 'body', message: expect.any(String) }]);
  });

  test('otro admin_club no la puede cambiar: 403', async () => {
    const club = await crearClub();

    expectError(await api.put(club.id, { plan: 'pro' }, tokenAdmin({ sub: OTRO_ADMIN_ID })), 403, 'FORBIDDEN');
    expect(space.getContract).not.toHaveBeenCalled();
  });

  test('404 si el club no existe', async () => {
    expectError(await api.put(NO_EXISTE, { plan: 'pro' }), 404, 'NOT_FOUND');
  });

  test('503 si SPACE no responde, y no se guarda nada', async () => {
    const club = await crearClub();
    space.getContract.mockRejectedValue(spaceDown());

    expectError(await api.put(club.id, { plan: 'basico' }), 503, 'SERVICE_UNAVAILABLE');
    expect(await pendienteGuardado(club)).toBeNull();
  });

  test('la ficha pública del club no enseña el cambio pendiente', async () => {
    const club = await crearClub();
    contrato('pro');
    space.evaluateFeature.mockResolvedValue({ allowed: false });
    await ponerPendiente(club, { plan: 'basico', addOns: sin, efectivoEn: new Date(RENOVACION) });

    const res = await request(app).get(`/api/v1/clubes/${club.id}`);

    expect(res.status).toBe(200);
    expect(res.body).not.toHaveProperty('cambioPendiente');
  });
});

describe('job de cambios pendientes', () => {
  const AYER = new Date(Date.now() - DAY_MS);
  const MANANA = new Date(Date.now() + DAY_MS);

  beforeEach(() => {
    contrato('pro');
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  test('aplica en SPACE la bajada cuya renovación ya ha llegado y la quita de pendientes', async () => {
    const club = await crearClub();
    await ponerPendiente(club, { plan: 'basico', addOns: packs(1, 0), efectivoEn: AYER });

    await expect(suscripcionService.applyDuePending()).resolves.toBe(1);

    expect(space.updateContract).toHaveBeenCalledWith(club.id, { plan: 'basico', addOns: packs(1, 0) });
    expect(await pendienteGuardado(club)).toBeNull();
  });

  test('no toca las que aún no han llegado', async () => {
    const club = await crearClub();
    await ponerPendiente(club, { plan: 'basico', addOns: sin, efectivoEn: MANANA });

    await expect(suscripcionService.applyDuePending()).resolves.toBe(0);

    expect(space.updateContract).not.toHaveBeenCalled();
    expect(await pendienteGuardado(club)).not.toBeNull();
  });

  test('si el club ha superado entre medias los límites del plan nuevo, no la aplica y la deja pendiente', async () => {
    const club = await crearClub();
    await pistas(club, 4);
    await ponerPendiente(club, { plan: 'basico', addOns: sin, efectivoEn: AYER });

    await expect(suscripcionService.applyDuePending()).resolves.toBe(0);

    expect(space.updateContract).not.toHaveBeenCalled();
    expect(await pendienteGuardado(club)).not.toBeNull();
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('Tienes 4 pistas'));
  });

  test('un club con SPACE caído no impide aplicar los demás, y se reintenta en la siguiente pasada', async () => {
    const falla = await crearClub();
    const bien = await crearClub({ adminId: OTRO_ADMIN_ID });
    await ponerPendiente(falla, { plan: 'basico', addOns: sin, efectivoEn: AYER });
    await ponerPendiente(bien, { plan: 'basico', addOns: sin, efectivoEn: AYER });
    space.updateContract.mockImplementation(async (id, sub) => {
      if (id === falla.id) throw spaceDown();
      return sub;
    });

    await expect(suscripcionService.applyDuePending()).resolves.toBe(1);

    expect(await pendienteGuardado(falla)).not.toBeNull();
    expect(await pendienteGuardado(bien)).toBeNull();
  });

  test('si un PUT cambia la bajada mientras se aplica, se queda la nueva', async () => {
    const club = await crearClub();
    await ponerPendiente(club, { plan: 'basico', addOns: sin, efectivoEn: AYER });
    const nueva = { plan: 'basico', addOns: packs(2, 0), efectivoEn: MANANA };
    space.updateContract.mockImplementation(async (_id, sub) => {
      await ponerPendiente(club, nueva);
      return sub;
    });

    await suscripcionService.applyDuePending();

    expect(await pendienteGuardado(club)).toMatchObject({ plan: 'basico', addOns: packs(2, 0) });
  });

  test('runOnce no lanza aunque falle la pasada entera', async () => {
    jest.spyOn(suscripcionService, 'applyDuePending').mockRejectedValueOnce(new Error('Mongo caído'));

    await expect(cambiosPendientes.runOnce()).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('Mongo caído'));
  });
});
