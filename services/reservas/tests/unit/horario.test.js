const { estaAbierto, precioDe } = require('../../src/services/horario');

// 4 de enero de 2027 es lunes. En invierno España va a UTC+1 y en verano a UTC+2.
const utc = (iso) => new Date(iso);
const LUNES_9_A_14 = [{ dias: [1], apertura: '09:00', cierre: '14:00' }];

describe('estaAbierto', () => {
  it.each([
    ['empieza a la apertura', '2027-01-04T08:00:00Z', '2027-01-04T09:00:00Z', true],
    ['acaba al cierre', '2027-01-04T12:00:00Z', '2027-01-04T13:00:00Z', true],
    ['empieza antes de abrir', '2027-01-04T07:30:00Z', '2027-01-04T08:30:00Z', false],
    ['acaba después de cerrar', '2027-01-04T12:30:00Z', '2027-01-04T13:30:00Z', false],
    ['otro día de la semana', '2027-01-05T09:00:00Z', '2027-01-05T10:00:00Z', false],
  ])('%s → %s', (_, inicio, fin, esperado) => {
    expect(estaAbierto(LUNES_9_A_14, utc(inicio), utc(fin))).toBe(esperado);
  });

  it('usa la hora de España también en verano (UTC+2)', () => {
    // 5 de julio de 2027, lunes: las 07:00 UTC son las 09:00 en España.
    expect(estaAbierto(LUNES_9_A_14, utc('2027-07-05T07:00:00Z'), utc('2027-07-05T08:00:00Z'))).toBe(true);
    expect(estaAbierto(LUNES_9_A_14, utc('2027-07-05T12:00:00Z'), utc('2027-07-05T13:00:00Z'))).toBe(false);
  });

  it('busca en todas las franjas del día', () => {
    const partido = [...LUNES_9_A_14, { dias: [1, 2], apertura: '17:00', cierre: '24:00' }];
    expect(estaAbierto(partido, utc('2027-01-04T22:00:00Z'), utc('2027-01-04T23:00:00Z'))).toBe(true);
    expect(estaAbierto(partido, utc('2027-01-04T14:00:00Z'), utc('2027-01-04T15:00:00Z'))).toBe(false);
  });

  it('sin horario no limita', () => {
    expect(estaAbierto(undefined, utc('2027-01-04T03:00:00Z'), utc('2027-01-04T04:00:00Z'))).toBe(true);
    expect(estaAbierto([], utc('2027-01-04T03:00:00Z'), utc('2027-01-04T04:00:00Z'))).toBe(true);
  });
});

describe('precioDe', () => {
  const inicio = utc('2027-01-04T10:00:00Z');
  const tras = (min) => new Date(inicio.getTime() + min * 60_000);

  it('es el precio por hora por las horas, redondeado a céntimos', () => {
    expect(precioDe(20, inicio, tras(90))).toBe(30);
    expect(precioDe(20, inicio, tras(40))).toBe(13.33);
  });

  it('sin precio por hora o con fin antes que inicio no hay precio', () => {
    expect(precioDe(undefined, inicio, tras(60))).toBeUndefined();
    expect(precioDe(20, inicio, tras(-60))).toBeUndefined();
  });
});
