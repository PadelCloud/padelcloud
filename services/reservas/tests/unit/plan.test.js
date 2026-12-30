const { limites, cambiaLaHora } = require('../../src/policies/plan');

describe('limites.antelacion (días de calendario en hora de España)', () => {
  // Lunes 4 de enero de 2027 a las 10:00 en España (09:00 UTC).
  const ahora = new Date('2027-01-04T09:00:00Z');
  const cumple = (iso, dias = 3) => limites.antelacion.cumple({ inicio: new Date(iso) }, dias, ahora);

  it('deja reservar el último día a cualquier hora, aunque pasen más de 3 × 24 h', () => {
    expect(cumple('2027-01-07T21:00:00Z')).toBe(true); // jueves 22:00
  });

  it('no deja reservar el día siguiente al último', () => {
    expect(cumple('2027-01-08T08:00:00Z')).toBe(false); // viernes 09:00
  });

  it('cuenta el día en hora de España, no en UTC', () => {
    // 23:30 UTC del jueves ya es viernes en España.
    expect(cumple('2027-01-07T23:30:00Z')).toBe(false);
  });

  it('hoy siempre está dentro', () => {
    expect(cumple('2027-01-04T20:00:00Z', 0)).toBe(true);
  });
});

describe('cambiaLaHora', () => {
  const reserva = { inicio: new Date('2027-01-04T10:00:00Z'), fin: new Date('2027-01-04T11:00:00Z') };

  it('compara inicio y fin', () => {
    expect(cambiaLaHora(reserva, { ...reserva })).toBe(false);
    expect(cambiaLaHora(reserva, { ...reserva, fin: new Date('2027-01-04T12:00:00Z') })).toBe(true);
  });
});
