const { openWeather, OpenWeatherError } = require('../../src/clients/openWeather');
const { vaALlover } = require('../../src/services/lluvia');

const hora = (h) => new Date(Date.UTC(2027, 0, 10, h));
const RESERVA = { geo: { lat: 37.38, lng: -5.97 }, inicio: hora(16), fin: hora(17) };

let prevision;
beforeEach(() => {
  prevision = jest.spyOn(openWeather, 'prevision');
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

// Previsión: { hora en que acaba el tramo: probabilidad }.
const conPrevision = (tramos) =>
  prevision.mockResolvedValue(Object.entries(tramos).map(([h, probabilidad]) => ({ hora: hora(Number(h)), probabilidad })));

describe('vaALlover', () => {
  it.each([[0.69, false], [0.7, true], [1, true]])('con probabilidad %d devuelve %s', async (probabilidad, esperado) => {
    conPrevision({ 18: probabilidad });

    await expect(vaALlover(RESERVA)).resolves.toBe(esperado);
    expect(prevision).toHaveBeenCalledWith(RESERVA.geo);
  });

  it('no cuenta la lluvia de antes ni de después de la reserva', async () => {
    conPrevision({ 15: 1, 18: 0.1, 21: 1 });

    await expect(vaALlover(RESERVA)).resolves.toBe(false);
  });

  it('no cuenta el tramo que acaba justo al empezar ni el que empieza justo al acabar', async () => {
    conPrevision({ 15: 1, 18: 0, 21: 1 });

    await expect(vaALlover({ ...RESERVA, inicio: hora(15), fin: hora(18) })).resolves.toBe(false);
  });

  it('si la reserva toca dos tramos, cuenta el peor', async () => {
    conPrevision({ 18: 0.1, 21: 0.9 });

    await expect(vaALlover({ ...RESERVA, inicio: hora(17), fin: hora(19) })).resolves.toBe(true);
  });

  it('devuelve false si la reserva queda fuera de la previsión', async () => {
    conPrevision({ 3: 1 });

    await expect(vaALlover(RESERVA)).resolves.toBe(false);
  });

  it('devuelve false si OpenWeather no responde: sin datos no se cancela', async () => {
    prevision.mockRejectedValue(new OpenWeatherError('caído'));

    await expect(vaALlover(RESERVA)).resolves.toBe(false);
  });

  it('no esconde un error de programación', async () => {
    prevision.mockRejectedValue(new TypeError('bug'));

    await expect(vaALlover(RESERVA)).rejects.toThrow('bug');
  });
});
