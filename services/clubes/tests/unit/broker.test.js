const { EventEmitter } = require('node:events');

const URL = 'amqp://guest:guest@localhost:5672';
const RETRY_DELAY_MS = 5000;

function fakeConnection() {
  const channel = new EventEmitter();
  channel.assertExchange = jest.fn().mockResolvedValue({});
  const connection = new EventEmitter();
  connection.channel = channel;
  connection.createConfirmChannel = jest.fn().mockResolvedValue(channel);
  connection.close = jest.fn(async () => {
    connection.emit('close');
  });
  return connection;
}

let amqp;
let broker;

beforeEach(() => {
  jest.useFakeTimers();
  jest.resetModules();
  jest.doMock('amqplib', () => ({ connect: jest.fn() }));
  amqp = require('amqplib');
  broker = require('../../src/events/broker');
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(async () => {
  await broker.close();
  jest.useRealTimers();
});

describe('broker', () => {
  test('pasa de desconectado a conectado y expone el canal', async () => {
    const connection = fakeConnection();
    amqp.connect.mockResolvedValue(connection);

    expect(broker.isConnected()).toBe(false);
    await broker.connect(URL);

    expect(amqp.connect).toHaveBeenCalledWith(URL);
    expect(broker.isConnected()).toBe(true);
    expect(broker.getChannel()).toBe(connection.channel);
  });

  test('al conectar declara el exchange padelcloud.events (topic, durable) como en infra/rabbitmq', async () => {
    const connection = fakeConnection();
    amqp.connect.mockResolvedValue(connection);

    await broker.connect(URL);

    expect(connection.channel.assertExchange).toHaveBeenCalledWith('padelcloud.events', 'topic', { durable: true });
  });

  test('si RabbitMQ rechaza el exchange, el error del canal no tumba el proceso: cierra la conexión y reintenta', async () => {
    const first = fakeConnection();
    const error = new Error('PRECONDITION_FAILED');
    let emitThrew = false;
    // Como amqplib: el canal emite 'error' y 'close' y la declaración se rechaza. Sin listener de
    // 'error', emit() lanza y, fuera de este doble, el proceso caería.
    first.channel.assertExchange.mockImplementation(() => {
      try {
        first.channel.emit('error', error);
      } catch {
        emitThrew = true;
      }
      first.channel.emit('close');
      return Promise.reject(error);
    });
    amqp.connect.mockResolvedValueOnce(first).mockResolvedValueOnce(fakeConnection());

    await broker.connect(URL);

    expect(emitThrew).toBe(false);
    expect(first.close).toHaveBeenCalled();
    expect(broker.isConnected()).toBe(false);
    await jest.advanceTimersByTimeAsync(RETRY_DELAY_MS);
    expect(broker.isConnected()).toBe(true);
  });

  test('si RabbitMQ no responde al arrancar, no lanza y reintenta hasta conectar', async () => {
    amqp.connect.mockRejectedValueOnce(new Error('ECONNREFUSED')).mockResolvedValueOnce(fakeConnection());

    await expect(broker.connect(URL)).resolves.toBeUndefined();
    expect(broker.isConnected()).toBe(false);

    await jest.advanceTimersByTimeAsync(RETRY_DELAY_MS);

    expect(amqp.connect).toHaveBeenCalledTimes(2);
    expect(broker.isConnected()).toBe(true);
  });

  test('si se cierra la conexión, queda desconectado y vuelve a conectar', async () => {
    const first = fakeConnection();
    amqp.connect.mockResolvedValueOnce(first).mockResolvedValueOnce(fakeConnection());
    await broker.connect(URL);

    first.emit('close');

    expect(broker.isConnected()).toBe(false);
    expect(broker.getChannel()).toBeNull();
    await jest.advanceTimersByTimeAsync(RETRY_DELAY_MS);
    expect(broker.isConnected()).toBe(true);
  });

  test('si se cierra el canal, cierra la conexión para abrir otra con un canal nuevo', async () => {
    const first = fakeConnection();
    amqp.connect.mockResolvedValueOnce(first).mockResolvedValueOnce(fakeConnection());
    await broker.connect(URL);

    first.channel.emit('close');
    await jest.advanceTimersByTimeAsync(RETRY_DELAY_MS);

    expect(first.close).toHaveBeenCalled();
    expect(amqp.connect).toHaveBeenCalledTimes(2);
    expect(broker.isConnected()).toBe(true);
  });

  test('un error del canal no tumba el proceso y se reconecta', async () => {
    const first = fakeConnection();
    amqp.connect.mockResolvedValueOnce(first).mockResolvedValueOnce(fakeConnection());
    await broker.connect(URL);

    expect(() => first.channel.emit('error', new Error('NOT_FOUND - no exchange'))).not.toThrow();
    first.channel.emit('close');
    await jest.advanceTimersByTimeAsync(RETRY_DELAY_MS);

    expect(broker.isConnected()).toBe(true);
  });

  test('close() cierra la conexión y no vuelve a conectar', async () => {
    const connection = fakeConnection();
    amqp.connect.mockResolvedValue(connection);
    await broker.connect(URL);

    await broker.close();
    await jest.advanceTimersByTimeAsync(RETRY_DELAY_MS);

    expect(connection.close).toHaveBeenCalled();
    expect(amqp.connect).toHaveBeenCalledTimes(1);
    expect(broker.isConnected()).toBe(false);
  });
});
