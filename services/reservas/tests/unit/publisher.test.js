const { createPublisher } = require('../../src/events/publisher');

const canalCon = (publish) => ({ publish: jest.fn(publish) });
const confirma = (_exchange, _clave, _contenido, _opciones, cb) => cb(null);
const crear = (getCanal) => createPublisher({ getCanal, esperaMs: 0, confirmTimeoutMs: 20 });

beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

describe('publicar', () => {
  it('manda el sobre común, persistente y con el type como routing key', async () => {
    const canal = canalCon(confirma);

    await expect(crear(() => canal).publicar('reserva.cancelada', { reservaId: '1' })).resolves.toBe(true);

    const [exchange, clave, contenido, opciones] = canal.publish.mock.calls[0];
    const evento = JSON.parse(contenido.toString());
    expect([exchange, clave]).toEqual(['padelcloud.events', 'reserva.cancelada']);
    expect(evento).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      type: 'reserva.cancelada',
      version: 1,
      occurredAt: expect.any(String),
      source: 'reservas',
      data: { reservaId: '1' },
    });
    expect(opciones).toMatchObject({ persistent: true, contentType: 'application/json', messageId: evento.id });
  });

  it('reintenta con el mismo id si el broker lo rechaza', async () => {
    const canal = canalCon(confirma);
    canal.publish.mockImplementationOnce((_e, _c, _b, _o, cb) => cb(new Error('nack')));

    await expect(crear(() => canal).publicar('reserva.cancelada', {})).resolves.toBe(true);

    const ids = canal.publish.mock.calls.map(([, , , { messageId }]) => messageId);
    expect(ids).toEqual([ids[0], ids[0]]);
  });

  it.each([
    ['sin conexión', () => null],
    ['si el broker no confirma', () => canalCon(() => {})],
  ])('devuelve false %s, sin lanzar', async (_caso, getCanal) => {
    await expect(crear(getCanal).publicar('reserva.cancelada', {})).resolves.toBe(false);
  });
});
