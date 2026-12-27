const reservas = require('../../src/clients/reservas');
const ranking = require('../../src/clients/ranking');

// Se espía fetch para comprobar qué se manda a cada servicio (URL, método, cabeceras y cuerpo).
const respond = (status, body) =>
  jest.spyOn(global, 'fetch').mockResolvedValue(new Response(body === undefined ? null : JSON.stringify(body), { status }));
const lastCall = () => {
  const [url, options] = fetch.mock.calls.at(-1);
  return { url, ...options, body: options.body && JSON.parse(options.body) };
};

const R = '6751a0c2e4b0a1b2c3d4e5f1'; // reservaId
const J = '6751a0c2e4b0a1b2c3d4e5f2'; // jugadorId
const ctx = { authorization: 'Bearer jwt-del-usuario', requestId: 'req-1' };
const RESERVAS = 'http://reservas.test/api/v1/reservas';

beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

describe('Cliente de Reservas', () => {
  test('obtener → GET /reservas/{id} con el JWT del usuario', async () => {
    respond(200, { id: 'r1', clubId: 'c1' });

    await expect(reservas.obtener(R, ctx)).resolves.toEqual({ id: 'r1', clubId: 'c1' });
    expect(lastCall()).toMatchObject({ url: `${RESERVAS}/${R}`, method: 'GET' });
    expect(lastCall().headers).toMatchObject({ Authorization: 'Bearer jwt-del-usuario', 'X-Request-Id': 'req-1' });
  });

  test('actualizar → PUT /reservas/{id} con la reserva completa', async () => {
    const reserva = { pistaId: 'p1', inicio: '2026-12-20T10:00:00Z', abierta: true };
    respond(200, reserva);

    await reservas.actualizar(R, reserva, ctx);
    expect(lastCall()).toMatchObject({ url: `${RESERVAS}/${R}`, method: 'PUT', body: reserva });
  });

  test('crear → POST /reservas y devuelve la reserva creada', async () => {
    respond(201, { id: 'r9', clubId: 'c1' });

    await expect(reservas.crear({ clubId: 'c1', pistaId: 'p1' }, ctx)).resolves.toEqual({ id: 'r9', clubId: 'c1' });
    expect(lastCall()).toMatchObject({ url: RESERVAS, method: 'POST', body: { clubId: 'c1', pistaId: 'p1' } });
  });

  test('crear con la pista ocupada → 409 PISTA_OCUPADA', async () => {
    respond(409, { error: 'PISTA_OCUPADA', message: 'La pista está ocupada' });

    await expect(reservas.crear({}, ctx)).rejects.toMatchObject({ status: 409, code: 'PISTA_OCUPADA' });
  });

  test('borrar → DELETE /reservas/{id}', async () => {
    respond(204);

    await expect(reservas.borrar(R, ctx)).resolves.toBeUndefined();
    expect(lastCall()).toMatchObject({ url: `${RESERVAS}/${R}`, method: 'DELETE' });
  });

  test('borrar una reserva que ya no existe (404) cuenta como hecho', async () => {
    respond(404, { error: 'NOT_FOUND' });

    await expect(reservas.borrar(R, ctx)).resolves.toBeUndefined();
  });

  test('unirJugador → POST /reservas/{id}/jugadores con el JWT y x-internal-key', async () => {
    respond(201, { id: 'r1', jugadores: ['j1', 'j2'] });

    await reservas.unirJugador(R, J, ctx);
    expect(lastCall()).toMatchObject({ url: `${RESERVAS}/${R}/jugadores`, method: 'POST', body: { jugadorId: J } });
    expect(lastCall().headers).toMatchObject({ Authorization: 'Bearer jwt-del-usuario', 'x-internal-key': 'test-internal-key' });
  });

  test('unirJugador a una reserva llena → 409 CONFLICT', async () => {
    respond(409, { error: 'CONFLICT', message: 'La reserva está completa' });

    await expect(reservas.unirJugador(R, J, ctx)).rejects.toMatchObject({ status: 409, code: 'CONFLICT' });
  });

  test('anadirJugador (el creador añade a otro) → POST con su JWT y sin la clave interna', async () => {
    respond(201, { id: 'r1', jugadores: ['j1', 'j2'] });

    await reservas.anadirJugador(R, J, ctx);
    expect(lastCall()).toMatchObject({ url: `${RESERVAS}/${R}/jugadores`, method: 'POST', body: { jugadorId: J } });
    expect(lastCall().headers).toMatchObject({ Authorization: 'Bearer jwt-del-usuario' });
    expect(lastCall().headers).not.toHaveProperty('x-internal-key');
  });

  test('quitarJugador → DELETE /reservas/{id}/jugadores/{jugadorId}, sin la clave interna', async () => {
    respond(204);

    await expect(reservas.quitarJugador(R, J, ctx)).resolves.toBeUndefined();
    expect(lastCall()).toMatchObject({ url: `${RESERVAS}/${R}/jugadores/${J}`, method: 'DELETE' });
    expect(lastCall().headers).not.toHaveProperty('x-internal-key');
  });

  test('quitarJugador que ya no estaba (404) cuenta como hecho', async () => {
    respond(404);

    await expect(reservas.quitarJugador(R, J, ctx)).resolves.toBeUndefined();
  });

  test.each([
    ['obtener', () => reservas.obtener('..', ctx)],
    ['actualizar', () => reservas.actualizar('r1', {}, ctx)],
    ['borrar', () => reservas.borrar('', ctx)],
    ['unirJugador', () => reservas.unirJugador('../x', J, ctx)],
    ['quitarJugador con jugadorId ..', () => reservas.quitarJugador(R, '..', ctx)],
  ])('%s con un id que no es ObjectId → 400 INVALID_ID sin llamar a Reservas', async (_caso, llamar) => {
    const spy = respond(204);

    await expect(llamar()).rejects.toMatchObject({ status: 400, code: 'INVALID_ID' });
    expect(spy).not.toHaveBeenCalled();
  });

  test('los demás errores de un borrado se propagan', async () => {
    respond(403, { error: 'FORBIDDEN' });

    await expect(reservas.borrar(R, ctx)).rejects.toMatchObject({ status: 403 });
  });
});

describe('Cliente de Ranking', () => {
  const datos = { partidoId: 'p1', clubId: 'c1', parejas: [[], []], ganadora: 0 };

  test('calcularElo → POST /elo con x-api-key y sin el JWT', async () => {
    const calculado = { partidoId: 'p1', calculadoEn: '2026-12-16T18:00:00.000Z', elos: [{ jugadorId: 'j1', elo: 1516 }] };
    respond(200, calculado);

    await expect(ranking.calcularElo(datos, ctx)).resolves.toEqual(calculado);
    expect(lastCall()).toMatchObject({ url: 'http://ranking.test/elo', method: 'POST', body: datos });
    expect(lastCall().headers).toMatchObject({ 'x-api-key': 'test-ranking-key', 'X-Request-Id': 'req-1' });
    expect(lastCall().headers).not.toHaveProperty('Authorization');
  });

  test.each([400, 401, 404])('%i de la Lambda es un fallo de integración → 500, no del usuario', async (status) => {
    respond(status, { error: 'UNAUTHORIZED' });

    await expect(ranking.calcularElo(datos, ctx)).rejects.toMatchObject({ status: 500, code: 'INTERNAL_ERROR' });
  });

  test('Lambda caída → 503 con dependency ranking', async () => {
    respond(502);

    await expect(ranking.calcularElo(datos, ctx)).rejects.toMatchObject({
      status: 503,
      details: [{ field: 'dependency', message: 'ranking' }],
    });
  });
});
