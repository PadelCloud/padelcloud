// Siguiente renovación del contrato: cada mes desde el alta, como SPACE (addMonths de date-fns).
const { nextRenewal } = require('../../src/pricing/renewal');

const at = (iso) => new Date(iso);

describe('nextRenewal', () => {
  test('si el resetTimeStamp de SPACE es futuro, es esa fecha', () => {
    expect(nextRenewal('2027-01-14T10:00:00.000Z', at('2026-12-20T00:00:00Z'))).toEqual(at('2027-01-14T10:00:00.000Z'));
  });

  test('si ya ha pasado (nadie ha usado el club desde entonces), avanza mes a mes hasta la siguiente', () => {
    expect(nextRenewal('2026-12-14T10:00:00.000Z', at('2027-02-20T00:00:00Z'))).toEqual(at('2027-03-14T10:00:00.000Z'));
  });

  test('justo en el momento de la renovación ya cuenta la del mes siguiente', () => {
    expect(nextRenewal('2027-01-14T10:00:00.000Z', at('2027-01-14T10:00:00.000Z'))).toEqual(at('2027-02-14T10:00:00.000Z'));
  });

  test('un alta el 31 pasa al último día del mes y se queda en ese día', () => {
    expect(nextRenewal('2027-01-31T08:00:00.000Z', at('2027-02-01T00:00:00Z'))).toEqual(at('2027-02-28T08:00:00.000Z'));
    expect(nextRenewal('2027-01-31T08:00:00.000Z', at('2027-03-01T00:00:00Z'))).toEqual(at('2027-03-28T08:00:00.000Z'));
  });
});
