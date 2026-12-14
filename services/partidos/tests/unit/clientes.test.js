const reservas = require('../../src/clients/reservas');
const ranking = require('../../src/clients/ranking');

// Se espía fetch para comprobar qué se manda a cada servicio (URL, método, cabeceras y cuerpo).
const respond = (status, body) =>
  jest.spyOn(global, 'fetch').mockResolvedValue(new Response(body === undefined ? null : JSON.stringify(body), { status }));
const lastCall = () => {
  const [url, options] = fetch.mock.calls.at(-1);
  return { url, ...options, body: options.body && JSON.parse(options.body) };
};

const ctx = { authorization: 'Bearer jwt-del-usuario', requestId: 'req-1' };
const RESERVAS = 'http://reservas.test/api/v1/reservas';

afterEach(() => jest.restoreAllMocks());

describe('Cliente de Reservas', () => {
  test('obtener → GET /reservas/{id} con el JWT del usuario', async () => {
    respond(200, { id: 'r1', clubId: 'c1' });

    await expect(reservas.obtener('r1', ctx)).resolves.toEqual({ id: 'r1', clubId: 'c1' });
    expect(lastCall()).toMatchObject({ url: `${RESERVAS}/r1`, method: 'GET' });
    expect(lastCall().headers).toMatchObject({ Authorization: 'Bearer jwt-del-usuario', 'X-Request-Id': 'req-1' });
  });

  test('actualizar → PUT /reservas/{id} con la reserva completa', async () => {
    const reserva = { pistaId: 'p1', inicio: '2026-12-20T10:00:00Z', abierta: true };
    respond(200, reserva);

    await reservas.actualizar('r1', reserva, ctx);
    expect(lastCall()).toMatchObject({ url: `${RESERVAS}/r1`, method: 'PUT', body: reserva });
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

    await expect(reservas.borrar('r1', ctx)).resolves.toBeUndefined();
    expect(lastCall()).toMatchObject({ url: `${RESERVAS}/r1`, method: 'DELETE' });
  });

  test('borrar una reserva que ya no existe (404) cuenta como hecho', async () => {
    respond(404, { error: 'NOT_FOUND' });

    await expect(reservas.borrar('r1', ctx)).resolves.toBeUndefined();
  });

  test('unirJugador → POST /reservas/{id}/jugadores con el JWT y x-internal-key', async () => {
    respond(201, { id: 'r1', jugadores: ['j1', 'j2'] });

    await reservas.unirJugador('r1', 'j2', ctx);
    expect(lastCall()).toMatchObject({ url: `${RESERVAS}/r1/jugadores`, method: 'POST', body: { jugadorId: 'j2' } });
    expect(lastCall().headers).toMatchObject({ Authorization: 'Bearer jwt-del-usuario', 'x-internal-key': 'test-internal-key' });
  });

  test('unirJugador a una reserva llena → 409 CONFLICT', async () => {
    respond(409, { error: 'CONFLICT', message: 'La reserva está completa' });

    await expect(reservas.unirJugador('r1', 'j2', ctx)).rejects.toMatchObject({ status: 409, code: 'CONFLICT' });
  });

  test('quitarJugador → DELETE /reservas/{id}/jugadores/{jugadorId}, sin la clave interna', async () => {
    respond(204);

    await expect(reservas.quitarJugador('r1', 'j2', ctx)).resolves.toBeUndefined();
    expect(lastCall()).toMatchObject({ url: `${RESERVAS}/r1/jugadores/j2`, method: 'DELETE' });
    expect(lastCall().headers).not.toHaveProperty('x-internal-key');
  });

  test('quitarJugador que ya no estaba (404) cuenta como hecho', async () => {
    respond(404);

    await expect(reservas.quitarJugador('r1', 'j2', ctx)).resolves.toBeUndefined();
  });

  test('los demás errores de un borrado se propagan', async () => {
    respond(403, { error: 'FORBIDDEN' });

    await expect(reservas.borrar('r1', ctx)).rejects.toMatchObject({ status: 403 });
  });
});

describe('Cliente de Ranking', () => {
  const datos = { partidoId: 'p1', clubId: 'c1', parejas: [[], []], ganadora: 0 };

  test('calcularElo → POST /elo con x-api-key y sin el JWT', async () => {
    respond(200, [{ jugadorId: 'j1', elo: 1516 }]);

    await expect(ranking.calcularElo(datos, ctx)).resolves.toEqual([{ jugadorId: 'j1', elo: 1516 }]);
    expect(lastCall()).toMatchObject({ url: 'http://ranking.test/elo', method: 'POST', body: datos });
    expect(lastCall().headers).toMatchObject({ 'x-api-key': 'test-ranking-key', 'X-Request-Id': 'req-1' });
    expect(lastCall().headers).not.toHaveProperty('Authorization');
  });

  test('Lambda caída → 503 con dependency ranking', async () => {
    respond(502);

    await expect(ranking.calcularElo(datos, ctx)).rejects.toMatchObject({
      status: 503,
      details: [{ field: 'dependency', message: 'ranking' }],
    });
  });
});
