const { limites, cambiaLaHora } = require('../../src/policies/plan');

describe('limites.antelacion', () => {
  const ahora = new Date('2027-01-04T10:00:00Z');
  const enHoras = (h) => ({ inicio: new Date(ahora.getTime() + h * 3_600_000) });

  it.each([[71, true], [72, true], [73, false]])('a %i horas con 3 días de antelación → %s', (horas, esperado) => {
    expect(limites.antelacion.cumple(enHoras(horas), 3, ahora)).toBe(esperado);
  });
});

describe('cambiaLaHora', () => {
  const reserva = { inicio: new Date('2027-01-04T10:00:00Z'), fin: new Date('2027-01-04T11:00:00Z') };

  it('compara inicio y fin', () => {
    expect(cambiaLaHora(reserva, { ...reserva })).toBe(false);
    expect(cambiaLaHora(reserva, { ...reserva, fin: new Date('2027-01-04T12:00:00Z') })).toBe(true);
  });
});
