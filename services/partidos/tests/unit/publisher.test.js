const { createPublisher } = require('../../src/events/publisher');
const { register } = require('../../src/middlewares/metrics');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Canal de confirmación falso: RabbitMQ rechaza (nack) las `fallos` primeras publicaciones. */
function canal({ fallos = 0 } = {}) {
  let llamadas = 0;
  return {
    publish: jest.fn((exchange, routingKey, content, options, confirmado) => {
      llamadas += 1;
      confirmado(llamadas <= fallos ? new Error('nack del broker') : null);
      return true;
    }),
  };
}

/** Lo que se ha mandado a RabbitMQ en la publicación `i`. */
function enviado(ch, i = 0) {
  const [exchange, routingKey, content, options] = ch.publish.mock.calls[i];
  return { exchange, routingKey, evento: JSON.parse(content.toString()), options };
}

async function contador(type, resultado) {
  const { values } = await register.getSingleMetric('eventos_publicados_total').get();
  return values.find((v) => v.labels.type === type && v.labels.resultado === resultado)?.value ?? 0;
}

const nuevoPublicador = (getChannel, opciones = {}) => createPublisher({ enabled: true, getChannel, retryDelayMs: 0, ...opciones });

beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => {}));
afterEach(() => jest.restoreAllMocks());

describe('Publicador de eventos', () => {
  test('publica el sobre común en padelcloud.events con el type como routing key (comunicacion.md §8)', async () => {
    const ch = canal();
    const data = { partidoId: '6751a0c2e4b0a1b2c3d4e5f1', elos: [{ jugadorId: 'j1', elo: 1526 }] };

    await expect(nuevoPublicador(() => ch).publicar('elo.actualizado', data)).resolves.toBeUndefined();

    const { exchange, routingKey, evento, options } = enviado(ch);
    expect(exchange).toBe('padelcloud.events');
    expect(routingKey).toBe('elo.actualizado');
    expect(evento).toEqual({ id: expect.stringMatching(UUID), type: 'elo.actualizado', version: 1, occurredAt: expect.any(String), source: 'partidos', data });
    expect(Math.abs(Date.parse(evento.occurredAt) - Date.now())).toBeLessThan(5000);
    expect(options).toEqual({ persistent: true, contentType: 'application/json', messageId: evento.id });
  });

  test.each([
    ['un texto ISO', '2026-12-16T18:00:00.000Z'],
    ['un Date', new Date('2026-12-16T18:00:00.000Z')],
  ])('respeta el occurredAt que le pasan como %s (el calculadoEn de la Lambda)', async (_caso, occurredAt) => {
    const ch = canal();

    await nuevoPublicador(() => ch).publicar('elo.actualizado', {}, { occurredAt });

    expect(enviado(ch).evento.occurredAt).toBe('2026-12-16T18:00:00.000Z');
  });

  test('si el broker no confirma, reintenta con el mismo evento', async () => {
    const ch = canal({ fallos: 1 });

    await nuevoPublicador(() => ch).publicar('partido.jugado', { partidoId: 'p1' });

    expect(ch.publish).toHaveBeenCalledTimes(2);
    expect(enviado(ch, 1).evento).toEqual(enviado(ch, 0).evento);
  });

  test('si el broker no confirma a tiempo, cuenta el intento como fallido y no se queda colgado', async () => {
    const mudo = { publish: jest.fn(() => true) }; // acepta el mensaje, pero nunca llama al callback (flow control)
    const antes = await contador('partido.jugado', 'fallido');

    await nuevoPublicador(() => mudo, { confirmTimeoutMs: 10 }).publicar('partido.jugado', {});

    expect(mudo.publish).toHaveBeenCalledTimes(3);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('RabbitMQ no ha confirmado el evento en 10 ms'));
    expect(await contador('partido.jugado', 'fallido')).toBe(antes + 1);
  });

  test('cuenta los eventos publicados', async () => {
    const antes = await contador('partido.jugado', 'publicado');

    await nuevoPublicador(() => canal()).publicar('partido.jugado', {});

    expect(await contador('partido.jugado', 'publicado')).toBe(antes + 1);
  });

  test('con RabbitMQ caído no lanza: lo intenta 3 veces, lo registra y lo cuenta como fallido', async () => {
    const getChannel = jest.fn(() => null);
    const antes = await contador('elo.actualizado', 'fallido');

    await expect(nuevoPublicador(getChannel).publicar('elo.actualizado', {})).resolves.toBeUndefined();

    expect(getChannel).toHaveBeenCalledTimes(3);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('elo.actualizado'));
    expect(await contador('elo.actualizado', 'fallido')).toBe(antes + 1);
  });

  test('sin RABBITMQ_URL no publica nada ni falla (tests y desarrollo sin broker)', async () => {
    const getChannel = jest.fn();

    await expect(createPublisher({ enabled: false, getChannel }).publicar('partido.jugado', {})).resolves.toBeUndefined();

    expect(getChannel).not.toHaveBeenCalled();
  });
});
