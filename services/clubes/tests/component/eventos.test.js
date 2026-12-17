jest.mock('../../src/events/broker', () => ({ getChannel: jest.fn() }));

const broker = require('../../src/events/broker');
const { publish } = require('../../src/events/publisher');
const relay = require('../../src/events/relay');
const OutboxEvent = require('../../src/models/OutboxEvent');
const { connectDb, disconnectDb, DB_TIMEOUT } = require('../helpers/db');
const { metricValue } = require('../helpers/metrics');

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SEVEN_DAYS_S = 7 * 24 * 60 * 60;
const CLUB_ID = '6751a0c2e4b0a1b2c3d4e5f6';
const PISTA = { pistaId: '6751a0c2e4b0a1b2c3d4e5f7', clubId: CLUB_ID };

// Canal de confirmación falso: guarda lo que el broker acepta y rechaza lo que diga `fails`.
function fakeChannel(fails = () => false) {
  const sent = [];
  const publishMock = jest.fn((exchange, routingKey, content, options, callback) => {
    const event = JSON.parse(content.toString());
    const error = fails(event) ? new Error('NACK del broker') : null;
    if (!error) sent.push({ exchange, routingKey, event, options });
    setImmediate(() => callback(error));
    return true;
  });
  return { sent, publish: publishMock };
}

function failsOnce(type) {
  let failed = false;
  return (event) => {
    if (failed || event.type !== type) return false;
    failed = true;
    return true;
  };
}

async function waitFor(condition, timeoutMs = 2000) {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor: la condición no se cumplió a tiempo');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const pending = () => OutboxEvent.find({ publishedAt: null }).lean();

beforeAll(connectDb, DB_TIMEOUT);
afterAll(disconnectDb);

beforeEach(async () => {
  await OutboxEvent.deleteMany({});
  broker.getChannel.mockReturnValue(null);
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => relay.stop());

describe('publish', () => {
  test('guarda en el outbox el sobre común y lo devuelve', async () => {
    const event = await publish('pista.creada', PISTA);

    expect(event).toEqual({
      id: expect.stringMatching(UUID_V4),
      type: 'pista.creada',
      version: 1,
      occurredAt: expect.any(String),
      source: 'clubes',
      data: PISTA,
    });
    expect(new Date(event.occurredAt).toISOString()).toBe(event.occurredAt);
    const [stored] = await pending();
    expect(stored).toMatchObject({ eventId: event.id, type: 'pista.creada', data: PISTA, attempts: 0 });
  });

  test('guarda también un data vacío', async () => {
    await publish('club.eliminado', {});

    const [stored] = await pending();
    expect(stored.data).toEqual({});
  });

  test('lo envía en cuanto se guarda, sin esperar al envío periódico', async () => {
    const channel = fakeChannel();
    broker.getChannel.mockReturnValue(channel);

    const event = await publish('pista.creada', PISTA);

    await waitFor(() => channel.sent.length === 1);
    expect(channel.sent[0].event.id).toBe(event.id);
  });

  test('no lanza si el broker falla y el evento queda pendiente', async () => {
    const channel = fakeChannel(() => true);
    broker.getChannel.mockReturnValue(channel);

    await expect(publish('pista.eliminada', PISTA)).resolves.toBeDefined();

    await waitFor(() => channel.publish.mock.calls.length === 1);
    await relay.flush();
    expect(await pending()).toHaveLength(1);
  });
});

describe('relay.flush', () => {
  test('publica en padelcloud.events con routing key = type, persistente, JSON y message_id = id', async () => {
    const event = await publish('pista.creada', PISTA);
    const channel = fakeChannel();
    broker.getChannel.mockReturnValue(channel);

    await relay.flush();

    expect(channel.sent).toEqual([
      {
        exchange: 'padelcloud.events',
        routingKey: 'pista.creada',
        event,
        options: expect.objectContaining({ persistent: true, contentType: 'application/json', messageId: event.id }),
      },
    ]);
    const stored = await OutboxEvent.findOne({ eventId: event.id }).lean();
    expect(stored.publishedAt).toBeInstanceOf(Date);
  });

  test('no vuelve a publicar un evento ya enviado', async () => {
    await publish('pista.creada', PISTA);
    const channel = fakeChannel();
    broker.getChannel.mockReturnValue(channel);

    await relay.flush();
    await relay.flush();

    expect(channel.sent).toHaveLength(1);
  });

  test('si el broker rechaza el evento, no lanza, lo registra y lo reintenta en la siguiente pasada', async () => {
    const event = await publish('pista.eliminada', PISTA);
    const channel = fakeChannel(failsOnce('pista.eliminada'));
    broker.getChannel.mockReturnValue(channel);

    await expect(relay.flush()).resolves.toBeUndefined();

    const [stored] = await pending();
    expect(stored.attempts).toBe(1);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining(event.id));

    await relay.flush();
    expect(channel.sent.map((sent) => sent.event.id)).toEqual([event.id]);
    expect(await pending()).toHaveLength(0);
  });

  test('respeta el orden y se para en el primero que falla: pista.eliminada sale antes que club.eliminado', async () => {
    await publish('pista.eliminada', PISTA);
    await publish('club.eliminado', { clubId: CLUB_ID });
    const channel = fakeChannel(failsOnce('pista.eliminada'));
    broker.getChannel.mockReturnValue(channel);

    await relay.flush();
    expect(channel.sent).toHaveLength(0);

    await relay.flush();
    expect(channel.sent.map((sent) => sent.routingKey)).toEqual(['pista.eliminada', 'club.eliminado']);
  });

  test('si el canal ya está cerrado y publish lanza, cuenta el intento y se para', async () => {
    await publish('pista.eliminada', PISTA);
    await publish('club.eliminado', { clubId: CLUB_ID });
    const channel = {
      publish: jest.fn(() => {
        throw new Error('Channel closed');
      }),
    };
    broker.getChannel.mockReturnValue(channel);

    await expect(relay.flush()).resolves.toBeUndefined();

    expect(channel.publish).toHaveBeenCalledTimes(1);
    const stored = await OutboxEvent.find({ publishedAt: null }).sort({ _id: 1 }).lean();
    expect(stored.map((doc) => doc.attempts)).toEqual([1, 0]);
  });

  test('sin conexión con RabbitMQ no intenta nada y el evento sigue pendiente', async () => {
    await publish('pista.creada', PISTA);

    await relay.flush();

    const [stored] = await pending();
    expect(stored.attempts).toBe(0);
  });
});

describe('relay.start y relay.stop', () => {
  test('start() envía los pendientes periódicamente', async () => {
    await publish('pista.creada', PISTA);
    const channel = fakeChannel();
    broker.getChannel.mockReturnValue(channel);

    relay.start(20);

    await waitFor(() => channel.sent.length === 1);
  });

  test('stop() detiene el envío periódico', async () => {
    await publish('pista.creada', PISTA);
    relay.start(20);
    relay.stop();
    const channel = fakeChannel();
    broker.getChannel.mockReturnValue(channel);

    await sleep(100);

    expect(channel.sent).toHaveLength(0);
  });

  test('stop() espera a que termine la pasada en curso, para apagar sin cortar un envío', async () => {
    await publish('pista.creada', PISTA);
    const channel = fakeChannel();
    channel.publish.mockImplementation((exchange, routingKey, content, options, callback) => {
      setTimeout(() => callback(null), 50);
      return true;
    });
    broker.getChannel.mockReturnValue(channel);
    void relay.flush();

    await relay.stop();

    expect(await pending()).toHaveLength(0);
  });
});

describe('OutboxEvent', () => {
  test('los eventos enviados caducan a los 7 días', () => {
    expect(OutboxEvent.schema.indexes()).toContainEqual([{ publishedAt: 1 }, expect.objectContaining({ expireAfterSeconds: SEVEN_DAYS_S })]);
  });
});

// A8: lo que pinta la fila de eventos del panel de Grafana de clubes.
describe('métricas', () => {
  const publicados = (type, resultado) => metricValue('eventos_publicados_total', { type, resultado });
  const pendientes = () => metricValue('outbox_eventos_pendientes');

  test('cuenta cada evento enviado y cada rechazo del broker, por tipo', async () => {
    const antes = { ok: await publicados('pista.eliminada', 'ok'), error: await publicados('pista.eliminada', 'error') };
    await publish('pista.eliminada', PISTA);
    broker.getChannel.mockReturnValue(fakeChannel(failsOnce('pista.eliminada')));

    await relay.flush();
    await relay.flush();

    expect(await publicados('pista.eliminada', 'error')).toBe(antes.error + 1);
    expect(await publicados('pista.eliminada', 'ok')).toBe(antes.ok + 1);
  });

  test('outbox_eventos_pendientes cuenta los eventos que esperan al broker y baja al enviarlos', async () => {
    await publish('pista.creada', PISTA);
    await publish('club.eliminado', { clubId: CLUB_ID });
    await relay.flush();
    expect(await pendientes()).toBe(2);

    broker.getChannel.mockReturnValue(fakeChannel());
    await relay.flush();

    expect(await pendientes()).toBe(0);
  });

  test('si no puede contar los pendientes, no lanza, lo registra y deja el último valor', async () => {
    await publish('pista.creada', PISTA);
    await relay.flush();
    const count = jest.spyOn(OutboxEvent, 'countDocuments').mockRejectedValue(new Error('Mongo no responde'));

    await expect(relay.flush()).resolves.toBeUndefined();
    count.mockRestore();

    expect(await pendientes()).toBe(1);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('Mongo no responde'));
  });
});
