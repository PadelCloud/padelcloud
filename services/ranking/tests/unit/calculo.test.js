const { calcularElo, esperado, ELO_INICIAL } = require('../../src/elo/calculo');

const suma = (parejas) => parejas.flat().reduce((total, elo) => total + elo, 0);

describe('Cálculo del ELO de un partido de parejas', () => {
  test('el ejemplo de comunicacion.md §7.4 da 1526, 1496, 1509 y 1444', () => {
    expect(calcularElo([[1510, 1480], [1525, 1460]], 0)).toEqual([[1526, 1496], [1509, 1444]]);
  });

  test('con ELOs iguales, la ganadora suma 16 y la perdedora resta 16 (K = 32)', () => {
    const iguales = [[ELO_INICIAL, ELO_INICIAL], [ELO_INICIAL, ELO_INICIAL]];
    expect(calcularElo(iguales, 0)).toEqual([[1516, 1516], [1484, 1484]]);
  });

  test('ganadora 1 es simétrico a ganadora 0', () => {
    expect(calcularElo([[1525, 1460], [1510, 1480]], 1)).toEqual([[1509, 1444], [1526, 1496]]);
  });

  test('si gana la favorita sube poco; si gana la débil sube mucho', () => {
    const parejas = [[1800, 1800], [1400, 1400]];
    const ganaFavorita = calcularElo(parejas, 0)[0][0] - 1800;
    const ganaDebil = calcularElo(parejas, 1)[1][0] - 1400;
    expect(ganaFavorita).toBeGreaterThanOrEqual(0);
    expect(ganaFavorita).toBeLessThan(5);
    expect(ganaDebil).toBeGreaterThan(27);
  });

  test('es de suma cero y devuelve enteros, también con ELOs con decimales', () => {
    const parejas = [[1503.4, 1497.6], [1612, 1388]];
    const nuevos = calcularElo(parejas, 1);
    expect(nuevos.flat().every(Number.isInteger)).toBe(true);
    expect(suma(nuevos)).toBe(suma(parejas.map((p) => p.map(Math.round))));
  });

  test('el factor K es configurable', () => {
    const iguales = [[1500, 1500], [1500, 1500]];
    expect(calcularElo(iguales, 0, 16)).toEqual([[1508, 1508], [1492, 1492]]);
  });

  test('la probabilidad esperada es 0,5 con ELOs iguales y las dos suman 1', () => {
    expect(esperado(1500, 1500)).toBe(0.5);
    expect(esperado(1600, 1400) + esperado(1400, 1600)).toBeCloseTo(1);
  });
});
