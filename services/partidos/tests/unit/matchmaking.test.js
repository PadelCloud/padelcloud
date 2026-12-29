const space = require('../../src/clients/space');
const { conMatchmaking, exigirMatchmaking } = require('../../src/services/matchmaking');
const { newId } = require('../helpers/tokens');
const { spaceCaido } = require('../helpers/partidos');

jest.mock('../../src/clients/space');

const ctx = { requestId: 'req-1' };
const SEGUNDO = 1000;
/** Adelanta el reloj sin tocar los temporizadores. */
const pasan = (ms) => {
  const ahora = Date.now() + ms;
  jest.spyOn(Date, 'now').mockReturnValue(ahora);
};

beforeEach(() => space.tieneFuncionalidad.mockResolvedValue(true));
afterEach(() => {
  jest.resetAllMocks();
  jest.restoreAllMocks();
});

describe('conMatchmaking · el plan de cada club se guarda 60 s (infra/pricing §3.2)', () => {
  test('dentro de los 60 s no se vuelve a preguntar', async () => {
    const club = newId();
    await conMatchmaking([club], ctx);
    pasan(59 * SEGUNDO);

    await expect(conMatchmaking([club], ctx)).resolves.toEqual([club]);
    expect(space.tieneFuncionalidad).toHaveBeenCalledTimes(1);
  });

  test('pasados 60 s se nota que el club ha bajado a Básico', async () => {
    const club = newId();
    await conMatchmaking([club], ctx);
    space.tieneFuncionalidad.mockResolvedValue(false);
    pasan(60 * SEGUNDO);

    await expect(conMatchmaking([club], ctx)).resolves.toEqual([]);
  });

  test('dos listados a la vez comparten la consulta', async () => {
    const club = newId();

    await Promise.all([conMatchmaking([club], ctx), conMatchmaking([club], ctx)]);

    expect(space.tieneFuncionalidad).toHaveBeenCalledTimes(1);
  });

  test('un fallo de SPACE no se guarda: en cuanto vuelve, funciona', async () => {
    const club = newId();
    space.tieneFuncionalidad.mockRejectedValueOnce(spaceCaido());

    await expect(conMatchmaking([club], ctx)).rejects.toMatchObject({ status: 503 });
    await expect(conMatchmaking([club], ctx)).resolves.toEqual([club]);
  });
});

test('exigirMatchmaking no usa lo guardado: una subida de plan vale al momento', async () => {
  const clubId = newId();
  space.tieneFuncionalidad.mockResolvedValueOnce(false);
  await conMatchmaking([clubId], ctx);

  await expect(exigirMatchmaking({ clubId, nivelObjetivo: 3 }, ctx)).resolves.toBeUndefined();
});
