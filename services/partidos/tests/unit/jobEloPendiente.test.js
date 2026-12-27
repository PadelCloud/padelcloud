const jobElo = require('../../src/jobs/eloPendiente');
const { reintentarPendientes } = require('../../src/services/partidoElo');

jest.mock('../../src/services/partidoElo');

describe('Job de ELO pendientes', () => {
  let parar;
  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    parar = jobElo.iniciar(1000);
  });
  afterEach(() => {
    parar();
    jest.useRealTimers();
    jest.resetAllMocks();
    jest.restoreAllMocks();
  });

  test('reintenta en cada intervalo, aunque una pasada falle', async () => {
    reintentarPendientes.mockRejectedValueOnce(new Error('Mongo caído')).mockResolvedValue(undefined);

    await jest.advanceTimersByTimeAsync(2000);

    expect(reintentarPendientes).toHaveBeenCalledTimes(2);
  });

  test('no solapa dos pasadas', async () => {
    reintentarPendientes.mockReturnValue(new Promise(() => {}));

    await jest.advanceTimersByTimeAsync(3000);

    expect(reintentarPendientes).toHaveBeenCalledTimes(1);
  });

  test('al pararlo deja de reintentar', async () => {
    parar();

    await jest.advanceTimersByTimeAsync(3000);

    expect(reintentarPendientes).not.toHaveBeenCalled();
  });
});
