const { EventEmitter } = require('node:events');
const amqplib = require('amqplib');
const broker = require('../../src/events/broker');

jest.mock('amqplib');

/** Conexión de amqplib con recovery: un EventEmitter que devuelve `connect` en el acto (waitForConnect: false). */
function conexionFalsa() {
  const conexion = Object.assign(new EventEmitter(), { close: jest.fn().mockResolvedValue() });
  amqplib.connect.mockResolvedValue(conexion);
  return conexion;
}

/** El `setup` que amqplib llama en cada (re)conexión, con un modelo falso. */
async function conectarYPreparar(opciones) {
  const conexion = conexionFalsa();
  await broker.conectar('amqp://rabbit.test', opciones);
  const { setup } = amqplib.connect.mock.calls.at(-1)[1].recovery;
  const canal = Object.assign(new EventEmitter(), { checkExchange: jest.fn().mockResolvedValue({}) });
  const canalConsumo = Object.assign(new EventEmitter(), {
    prefetch: jest.fn().mockResolvedValue(),
    checkQueue: jest.fn().mockResolvedValue({}),
    consume: jest.fn().mockResolvedValue({ consumerTag: 'partidos' }),
  });
  const modelo = { createConfirmChannel: jest.fn().mockResolvedValue(canal), createChannel: jest.fn().mockResolvedValue(canalConsumo) };
  await setup(modelo);
  return { conexion, canal, canalConsumo, modelo };
}

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => {
  await broker.cerrar();
  jest.resetAllMocks();
  jest.restoreAllMocks();
});

describe('Conexión con RabbitMQ', () => {
  test('conecta sin esperar al broker y con reconexión automática', async () => {
    conexionFalsa();

    await broker.conectar('amqp://rabbit.test');

    expect(amqplib.connect).toHaveBeenCalledWith(
      'amqp://rabbit.test',
      expect.objectContaining({ recovery: expect.objectContaining({ waitForConnect: false, setup: expect.any(Function) }) }),
    );
  });

  test('al conectar abre un canal de confirmación y comprueba el exchange sin declararlo (infra/rabbitmq)', async () => {
    const { canal, modelo } = await conectarYPreparar();

    expect(modelo.createConfirmChannel).toHaveBeenCalled();
    expect(canal.checkExchange).toHaveBeenCalledWith('padelcloud.events');
    expect(broker.canalDePublicacion()).toBe(canal);
  });

  test('con un consumidor, abre otro canal y consume partidos.events sin declararla, de 10 en 10', async () => {
    const onMessage = jest.fn();
    const { canalConsumo } = await conectarYPreparar({ onMessage });

    expect(canalConsumo.prefetch).toHaveBeenCalledWith(10);
    expect(canalConsumo.checkQueue).toHaveBeenCalledWith('partidos.events');
    expect(canalConsumo.consume).toHaveBeenCalledWith('partidos.events', expect.any(Function));
    const msg = { content: Buffer.from('{}') };
    await canalConsumo.consume.mock.calls[0][1](msg);
    expect(onMessage).toHaveBeenCalledWith(canalConsumo, msg);
  });

  test('si el canal se cierra mientras se procesa un mensaje, lo registra y Partidos sigue vivo', async () => {
    const onMessage = jest.fn().mockRejectedValue(new Error('Channel closed'));
    const { canalConsumo } = await conectarYPreparar({ onMessage });

    await expect(canalConsumo.consume.mock.calls[0][1]({ content: Buffer.from('{}') })).resolves.toBeUndefined();

    expect(console.error).toHaveBeenCalledWith('[rabbitmq] mensaje sin confirmar: Channel closed');
  });

  test('sin consumidor solo publica: no abre el canal de consumo', async () => {
    const { modelo } = await conectarYPreparar();

    expect(modelo.createChannel).not.toHaveBeenCalled();
  });

  test('los errores del canal de consumo tampoco tiran el proceso', async () => {
    const { canalConsumo } = await conectarYPreparar({ onMessage: jest.fn() });

    expect(() => canalConsumo.emit('error', new Error('PRECONDITION_FAILED'))).not.toThrow();
  });

  test('sin conexión no hay canal: el publicador lo trata como broker caído', async () => {
    const { conexion } = await conectarYPreparar();

    conexion.emit('disconnect', new Error('se ha ido'));

    expect(broker.canalDePublicacion()).toBeNull();
  });

  test('escucha los errores de la conexión y del canal para que no tiren el proceso', async () => {
    const { conexion, canal } = await conectarYPreparar();

    expect(() => conexion.emit('error', new Error('ECONNRESET'))).not.toThrow();
    expect(() => canal.emit('error', new Error('canal cerrado'))).not.toThrow();
    expect(console.error).toHaveBeenCalledTimes(2);
  });

  test('un fallo de conexión sin mensaje (ECONNREFUSED) se registra con su código', async () => {
    const { conexion } = await conectarYPreparar();

    conexion.emit('connect-failed', Object.assign(new AggregateError([], ''), { code: 'ECONNREFUSED' }));

    expect(console.error).toHaveBeenCalledWith('[rabbitmq] no se ha podido conectar: ECONNREFUSED');
  });

  test('cerrar cierra la conexión y deja de haber canal', async () => {
    const { conexion } = await conectarYPreparar();

    await broker.cerrar();

    expect(conexion.close).toHaveBeenCalled();
    expect(broker.canalDePublicacion()).toBeNull();
  });
});
