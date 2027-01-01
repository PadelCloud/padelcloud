const space = require('../../src/clients/space');
const { exigirRankingClub } = require('../../src/services/planClub');

// Lo guardado vive en el módulo: cada test usa un club distinto.
const CON = { contrato: true, incluida: true };
const SIN = { contrato: true, incluida: false };
const SIN_CONTRATO = { contrato: false, incluida: false };

let ahora;
let consulta;

beforeEach(() => {
  ahora = 1_000_000;
  jest.spyOn(Date, 'now').mockImplementation(() => ahora);
  consulta = jest.spyOn(space, 'consultarFuncionalidad');
});
afterEach(() => jest.restoreAllMocks());

describe('Plan del club guardado 60 s', () => {
  test('dentro de los 60 s no vuelve a preguntar; después, sí', async () => {
    consulta.mockResolvedValue(CON);
    await exigirRankingClub('club-a', 'r');
    ahora += 59_999;
    await exigirRankingClub('club-a', 'r');
    expect(consulta).toHaveBeenCalledTimes(1);
    ahora += 1;
    await exigirRankingClub('club-a', 'r');
    expect(consulta).toHaveBeenCalledTimes(2);
  });

  test('un cambio de plan se nota al caducar, en los dos sentidos', async () => {
    consulta.mockResolvedValueOnce(SIN).mockResolvedValueOnce(CON).mockResolvedValueOnce(SIN);
    await expect(exigirRankingClub('club-b', 'r')).rejects.toMatchObject({ status: 403 });
    await expect(exigirRankingClub('club-b', 'r')).rejects.toMatchObject({ status: 403 });
    ahora += 60_000;
    await expect(exigirRankingClub('club-b', 'r')).resolves.toBeUndefined();
    ahora += 60_000;
    await expect(exigirRankingClub('club-b', 'r')).rejects.toMatchObject({ status: 403 });
  });

  test('cada club tiene lo suyo', async () => {
    consulta.mockImplementation(async (clubId) => (clubId === 'club-c' ? CON : SIN));
    await expect(exigirRankingClub('club-c', 'r')).resolves.toBeUndefined();
    await expect(exigirRankingClub('club-d', 'r')).rejects.toMatchObject({ status: 403, code: 'FEATURE_NOT_IN_PLAN' });
  });

  test('un fallo de SPACE no se guarda', async () => {
    consulta.mockRejectedValueOnce(new Error('caído')).mockResolvedValueOnce(CON);
    await expect(exigirRankingClub('club-e', 'r')).rejects.toThrow('caído');
    await expect(exigirRankingClub('club-e', 'r')).resolves.toBeUndefined();
  });

  test('un club sin contrato → 404 y no se guarda: al darlo de alta funciona al momento', async () => {
    consulta.mockResolvedValueOnce(SIN_CONTRATO).mockResolvedValueOnce(CON);
    await expect(exigirRankingClub('club-f', 'r')).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
    await expect(exigirRankingClub('club-f', 'r')).resolves.toBeUndefined();
  });
});
