const space = require('../../src/clients/space');

// Se espía fetch para comprobar qué se manda a SPACE (URL, método, cabeceras y cuerpo), como en clientes.test.js.
const respond = (status, body) =>
  jest.spyOn(global, 'fetch').mockResolvedValue(new Response(body === undefined ? null : JSON.stringify(body), { status }));
const lastCall = () => {
  const [url, options] = fetch.mock.calls.at(-1);
  return { url, ...options, body: options.body && JSON.parse(options.body) };
};

const CLUB = '65a000000000000000000002';
const TORNEOS = `http://space.test/api/v1/features/${CLUB}/padelcloud-torneos`;
const ctx = { authorization: 'Bearer jwt-del-admin', requestId: 'req-1' };

beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

describe('Cliente de SPACE', () => {
  describe('consumir (evalúa y consume en una sola operación, infra/pricing §3.3)', () => {
    test('POST /features/{clubId}/padelcloud-<funcionalidad> con la cantidad del límite y la x-api-key', async () => {
      respond(200, { eval: true, limit: { 'padelcloud-torneosMes': 2 }, used: { 'padelcloud-torneosMes': 1 }, error: null, consumptionId: 'c-1' });

      await expect(space.consumir(CLUB, 'torneos', 'torneosMes', ctx)).resolves.toEqual({
        cabe: true,
        limite: 2,
        consumptionId: 'c-1',
      });
      expect(lastCall()).toMatchObject({ url: TORNEOS, method: 'POST', body: { 'padelcloud-torneosMes': 1 } });
      expect(lastCall().headers).toMatchObject({ 'x-api-key': 'test-space-key', 'X-Request-Id': 'req-1' });
    });

    test('no reenvía el JWT del usuario: SPACE no lo necesita', async () => {
      respond(200, { eval: true, limit: {}, used: {}, error: null, consumptionId: 'c-1' });

      await space.consumir(CLUB, 'torneos', 'torneosMes', ctx);

      expect(lastCall().headers).not.toHaveProperty('Authorization');
    });

    test('si no cabe, no hay consumo', async () => {
      respond(200, { eval: false, limit: { 'padelcloud-torneosMes': 0 }, used: { 'padelcloud-torneosMes': 1 }, error: null });

      await expect(space.consumir(CLUB, 'torneos', 'torneosMes', ctx)).resolves.toEqual({
        cabe: false,
        limite: 0,
        consumptionId: null,
      });
    });

    test('un límite ilimitado (1.000.000 en SPACE) sale como Infinity', async () => {
      respond(200, { eval: true, limit: { 'padelcloud-torneosMes': 1000000 }, used: {}, error: null, consumptionId: 'c-1' });

      expect((await space.consumir(CLUB, 'torneos', 'torneosMes', ctx)).limite).toBe(Infinity);
    });

    test.each([401, 404, 422])('%i de SPACE es un fallo de integración → 500, no del usuario', async (status) => {
      respond(status, { error: 'algo' });

      await expect(space.consumir(CLUB, 'torneos', 'torneosMes', ctx)).rejects.toMatchObject({
        status: 500,
        code: 'INTERNAL_ERROR',
      });
    });

    test('SPACE caído → 503 con dependency space', async () => {
      respond(503, { error: 'down' });

      await expect(space.consumir(CLUB, 'torneos', 'torneosMes', ctx)).rejects.toMatchObject({
        status: 503,
        code: 'SERVICE_UNAVAILABLE',
        details: [{ field: 'dependency', message: 'space' }],
      });
    });
  });

  describe('tieneFuncionalidad (evalúa sin consumir, infra/pricing §3.1)', () => {
    const MATCHMAKING = `http://space.test/api/v1/features/${CLUB}/padelcloud-matchmaking`;

    test.each([true, false])('POST sin cuerpo → el `eval` de SPACE (%s)', async (incluida) => {
      respond(200, { eval: incluida, limit: null, used: null, error: null });

      await expect(space.tieneFuncionalidad(CLUB, 'matchmaking', ctx)).resolves.toBe(incluida);
      expect(lastCall()).toMatchObject({ url: MATCHMAKING, method: 'POST', body: undefined });
      expect(lastCall().headers).toMatchObject({ 'x-api-key': 'test-space-key', 'X-Request-Id': 'req-1' });
      expect(lastCall().headers).not.toHaveProperty('Authorization');
    });

    test('un nombre que SPACE no conoce (200 con FLAG_NOT_FOUND) es un fallo nuestro → 500', async () => {
      respond(200, { eval: false, limit: null, used: null, error: { code: 'FLAG_NOT_FOUND', message: 'not found' } });

      await expect(space.tieneFuncionalidad(CLUB, 'matchmakin', ctx)).rejects.toMatchObject({ status: 500, code: 'INTERNAL_ERROR' });
    });

    test('club sin contrato (404) → 500, con el código original para quien llama', async () => {
      respond(404, { error: `Contract with userId ${CLUB} not found` });

      await expect(space.tieneFuncionalidad(CLUB, 'matchmaking', ctx)).rejects.toMatchObject({ status: 500, upstreamStatus: 404 });
    });

    test('SPACE caído → 503', async () => {
      respond(503);

      await expect(space.tieneFuncionalidad(CLUB, 'matchmaking', ctx)).rejects.toMatchObject({ status: 503 });
    });
  });

  describe('revertir (deshace un consumo, infra/pricing §3.3)', () => {
    test('POST con revert=true y el consumptionId → 204', async () => {
      respond(204);

      await expect(space.revertir(CLUB, 'torneos', 'c-1', ctx)).resolves.toBeUndefined();
      expect(lastCall()).toMatchObject({ url: `${TORNEOS}?revert=true&consumptionId=c-1`, method: 'POST' });
    });

    test('un consumptionId desconocido (404) cuenta como hecho', async () => {
      respond(404, { error: 'not found' });

      await expect(space.revertir(CLUB, 'torneos', 'c-1', ctx)).resolves.toBeUndefined();
    });

    test('SPACE caído → 503', async () => {
      respond(503);

      await expect(space.revertir(CLUB, 'torneos', 'c-1', ctx)).rejects.toMatchObject({ status: 503 });
    });
  });
});
