// Registro de métricas de clubes (A8). trackBreaker se prueba con un breaker real de opossum: así
// los eventos (open, halfOpen, close) son los que emite la librería y no los que supone el código.
const CircuitBreaker = require('opossum');
const { trackBreaker } = require('../../src/metrics');
const { metricValue } = require('../helpers/metrics');

const estado = (dependencia) => metricValue('circuito_estado', { dependencia });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

describe('trackBreaker', () => {
  let breaker;

  beforeEach(() => {
    breaker = new CircuitBreaker(async () => 'ok', { resetTimeout: 20 });
    trackBreaker('prueba', breaker);
  });

  afterEach(() => breaker.shutdown());

  test('empieza en 0 (cerrado)', async () => {
    expect(await estado('prueba')).toBe(0);
  });

  test('pasa a 2 al abrirse, a 1 al quedar semiabierto y vuelve a 0 al cerrarse', async () => {
    breaker.open();
    expect(await estado('prueba')).toBe(2);

    await sleep(40);
    expect(breaker.halfOpen).toBe(true);
    expect(await estado('prueba')).toBe(1);

    await breaker.fire();
    expect(await estado('prueba')).toBe(0);
  });

  test('cada dependencia lleva su propia serie', async () => {
    const otro = new CircuitBreaker(async () => 'ok');
    trackBreaker('otra', otro);

    otro.open();

    expect(await estado('otra')).toBe(2);
    expect(await estado('prueba')).toBe(0);
    otro.shutdown();
  });
});
