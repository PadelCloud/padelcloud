const request = require('supertest');
const app = require('../../src/app');
const Jugador = require('../../src/models/jugador');
const ProcessedEvent = require('../../src/models/processedEvent');
const { createPublisher, publisher } = require('../../src/events/publisher');
const { createConsumer, processEvent } = require('../../src/events/consumer');
const notificaciones = require('../../src/services/notificaciones');
const { signToken } = require('../../src/services/token');
const { connectDb, disconnectDb, DB_TIMEOUT } = require('../helpers/db');
const { metricValue } = require('../helpers/metrics');

const ID_A = '6751a0c2e4b0a1b2c3d4e5f6';
const CLUB = '6751a0c2e4b0a1b2c3d4e600';

const evento = (type, data, overrides = {}) => ({
  id: crypto.randomUUID(),
  type,
  version: 1,
  occurredAt: '2026-12-16T10:00:00.000Z',
  source: 'test',
  data,
  ...overrides,
});

const crearJugador = (overrides = {}) =>
  Jugador.create({ nombre: 'Ana', email: `${crypto.randomUUID()}@example.com`, nivel: 3, ciudad: 'Sevilla', ...overrides });

const crearAdmin = (overrides = {}) =>
  Jugador.create({ nombre: 'Admin', email: `${crypto.randomUUID()}@example.com`, rol: 'admin_club', ...overrides });

beforeAll(connectDb, DB_TIMEOUT);
afterAll(disconnectDb);
afterEach(async () => {
  jest.restoreAllMocks();
  await Promise.all([Jugador.deleteMany({}), ProcessedEvent.deleteMany({})]);
});

describe('publicador de eventos', () => {
  const okChannel = () => ({ publish: jest.fn((_ex, _key, _body, _opts, cb) => cb(null)) });

  test('publica el sobre común en padelcloud.events con el type como routing key', async () => {
    const channel = okChannel();
    const ok = await createPublisher({ enabled: true, getChannel: () => channel }).publish('jugador.creado', { jugadorId: ID_A });

    expect(ok).toBe(true);
    const [exchange, key, body, options] = channel.publish.mock.calls[0];
    const sent = JSON.parse(body.toString());
    expect(exchange).toBe('padelcloud.events');
    expect(key).toBe('jugador.creado');
    expect(sent).toMatchObject({ type: 'jugador.creado', version: 1, source: 'jugadores', data: { jugadorId: ID_A } });
    expect(sent.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(sent.occurredAt).toMatch(/Z$/);
    expect(options).toEqual({ persistent: true, contentType: 'application/json', messageId: sent.id });
  });

  test('reintenta si el broker no confirma y acaba publicando', async () => {
    const channel = okChannel();
    channel.publish.mockImplementationOnce((_ex, _key, _body, _opts, cb) => cb(new Error('nack')));
    const ok = await createPublisher({ enabled: true, getChannel: () => channel, retryDelayMs: 1 }).publish('jugador.creado', {});

    expect(ok).toBe(true);
    expect(channel.publish).toHaveBeenCalledTimes(2);
  });

  test('sin conexión lo intenta 3 veces, lo registra y no lanza', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    const getChannel = jest.fn(() => null);
    const ok = await createPublisher({ enabled: true, getChannel, retryDelayMs: 1 }).publish('jugador.eliminado', {});

    expect(ok).toBe(false);
    expect(getChannel).toHaveBeenCalledTimes(3);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('jugador.eliminado'), 'sin conexión con RabbitMQ');
  });

  test('cuenta los eventos publicados y fallidos en /metrics', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const labels = (resultado) => ({ type: 'jugador.creado', resultado });
    const [ok, ko] = [await metricValue('eventos_publicados_total', labels('publicado')), await metricValue('eventos_publicados_total', labels('fallido'))];
    await createPublisher({ enabled: true, getChannel: () => okChannel() }).publish('jugador.creado', {});
    await createPublisher({ enabled: true, getChannel: () => null, retryDelayMs: 1 }).publish('jugador.creado', {});

    expect(await metricValue('eventos_publicados_total', labels('publicado'))).toBe(ok + 1);
    expect(await metricValue('eventos_publicados_total', labels('fallido'))).toBe(ko + 1);
  });

  test('sin RABBITMQ_URL no publica nada', async () => {
    const getChannel = jest.fn();
    expect(await createPublisher({ enabled: false, getChannel }).publish('jugador.creado', {})).toBe(false);
    expect(getChannel).not.toHaveBeenCalled();
  });
});

describe('eventos jugador.* desde la API', () => {
  const BASE = '/api/v1/jugadores';
  const alta = { nombre: 'Ana López', email: 'ana@example.com', password: 'secreta123', nivel: 3.5, ciudad: 'Sevilla' };
  let publish;
  beforeEach(() => {
    publish = jest.spyOn(publisher, 'publish').mockResolvedValue(true);
  });

  test('alta, edición y baja de un jugador publican creado, actualizado y eliminado', async () => {
    const { body } = await request(app).post(BASE).send(alta);
    const auth = { Authorization: `Bearer ${signToken(body)}` };
    await request(app).put(`${BASE}/${body.id}`).set(auth).send({ ...alta, nivel: 4 }).expect(200);
    await request(app).delete(`${BASE}/${body.id}`).set(auth).expect(204);

    expect(publish.mock.calls).toEqual([
      ['jugador.creado', { jugadorId: body.id, nombre: 'Ana López', nivel: 3.5, elo: 1500, ciudad: 'Sevilla' }],
      ['jugador.actualizado', { jugadorId: body.id, nombre: 'Ana López', nivel: 4, elo: 1500, ciudad: 'Sevilla' }],
      ['jugador.eliminado', { jugadorId: body.id }],
    ]);
  });

  test('las cuentas admin_club no publican eventos', async () => {
    await request(app).post(BASE).send({ ...alta, rol: 'admin_club' }).expect(201);
    expect(publish).not.toHaveBeenCalled();
  });

  test('un alta inválida no publica nada', async () => {
    await request(app).post(BASE).send({ ...alta, nivel: 9 }).expect(400);
    expect(publish).not.toHaveBeenCalled();
  });
});

describe('consumo de eventos', () => {
  test('reserva.cancelada avisa por email a los jugadores de la reserva', async () => {
    const avisar = jest.spyOn(notificaciones, 'avisarCancelacion').mockResolvedValue({ enviados: 2, fallidos: 0 });
    const data = { reservaId: 'r1', jugadores: [ID_A], inicio: '2026-12-19T17:00:00Z', motivo: 'lluvia' };

    expect(await processEvent(evento('reserva.cancelada', data))).toBe('procesado');
    expect(avisar).toHaveBeenCalledWith(data);
  });

  test('reserva.cancelada por un DELETE (motivo eliminada) no avisa', async () => {
    const avisar = jest.spyOn(notificaciones, 'avisarCancelacion');
    await processEvent(evento('reserva.cancelada', { jugadores: [ID_A], motivo: 'eliminada' }));
    expect(avisar).not.toHaveBeenCalled();
  });

  test('un evento repetido no se procesa dos veces', async () => {
    const avisar = jest.spyOn(notificaciones, 'avisarCancelacion').mockResolvedValue({});
    const event = evento('reserva.cancelada', { jugadores: [ID_A], motivo: 'lluvia' });

    expect(await processEvent(event)).toBe('procesado');
    expect(await processEvent(event)).toBe('repetido');
    expect(avisar).toHaveBeenCalledTimes(1);
  });

  test('si el proceso falla no lo marca como procesado', async () => {
    jest.spyOn(notificaciones, 'avisarCancelacion').mockRejectedValue(new Error('mongo caído'));
    const event = evento('reserva.cancelada', { jugadores: [ID_A], motivo: 'lluvia' });

    await expect(processEvent(event)).rejects.toThrow('mongo caído');
    expect(await ProcessedEvent.exists({ _id: event.id })).toBeNull();
  });

  test('ignora versiones y tipos que no conoce', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await processEvent(evento('elo.actualizado', { elos: [] }, { version: 2 }))).toBe('ignorado');
    expect(await processEvent(evento('pista.creada', {}))).toBe('ignorado');
  });

  test('elo.actualizado actualiza el ELO de los jugadores y no toca a los admin', async () => {
    const [ana, admin] = await Promise.all([crearJugador(), crearAdmin()]);
    await processEvent(evento('elo.actualizado', { elos: [{ jugadorId: ana.id, elo: 1526 }, { jugadorId: admin.id, elo: 1600 }, { jugadorId: 'x', elo: 1 }] }));

    expect((await Jugador.findById(ana.id)).elo).toBe(1526);
    expect((await Jugador.findById(admin.id)).elo).toBeUndefined();
  });

  test('elo.actualizado ignora un evento más antiguo que el último aplicado', async () => {
    const ana = await crearJugador();
    await processEvent(evento('elo.actualizado', { elos: [{ jugadorId: ana.id, elo: 1540 }] }, { occurredAt: '2026-12-16T12:00:00Z' }));
    await processEvent(evento('elo.actualizado', { elos: [{ jugadorId: ana.id, elo: 1510 }] }, { occurredAt: '2026-12-16T11:00:00Z' }));

    expect((await Jugador.findById(ana.id)).elo).toBe(1540);
  });

  test('club.creado asigna el club al admin y club.eliminado se lo quita', async () => {
    const admin = await crearAdmin();
    await processEvent(evento('club.creado', { clubId: CLUB, adminId: admin.id, nombre: 'Club' }));
    expect(String((await Jugador.findById(admin.id)).clubId)).toBe(CLUB);

    await processEvent(evento('club.eliminado', { clubId: CLUB, adminId: admin.id }));
    expect((await Jugador.findById(admin.id)).clubId).toBeNull();
  });

  test('club.eliminado de otro club no quita el club actual', async () => {
    const admin = await crearAdmin({ clubId: CLUB });
    await processEvent(evento('club.eliminado', { clubId: ID_A, adminId: admin.id }));
    expect(String((await Jugador.findById(admin.id)).clubId)).toBe(CLUB);
  });

  test('club.creado no asigna club a una cuenta jugador', async () => {
    const ana = await crearJugador();
    await processEvent(evento('club.creado', { clubId: CLUB, adminId: ana.id }));
    expect((await Jugador.findById(ana.id)).clubId).toBeNull();
  });
});

describe('ack, reintentos y DLQ', () => {
  const { onMessage } = createConsumer({ retryDelayMs: 1 });
  const channel = () => ({ ack: jest.fn(), nack: jest.fn(), sendToQueue: jest.fn() });
  const mensaje = (body, headers = {}) => ({
    content: Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)),
    properties: { contentType: 'application/json', messageId: body.id, headers },
  });
  const fallo = () => evento('club.creado', { clubId: 'no-es-un-id', adminId: ID_A });

  test('confirma (ack) el mensaje cuando lo procesa', async () => {
    const ch = channel();
    const msg = mensaje(evento('club.creado', { clubId: CLUB, adminId: ID_A }));
    await onMessage(ch, msg);
    expect(ch.ack).toHaveBeenCalledWith(msg);
  });

  test('un mensaje que no es JSON va directo a la DLQ', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const ch = channel();
    const msg = mensaje('no es json');
    await onMessage(ch, msg);
    expect(ch.nack).toHaveBeenCalledWith(msg, false, false);
    expect(ch.ack).not.toHaveBeenCalled();
  });

  test('si falla lo vuelve a encolar con x-retries + 1', async () => {
    const ch = channel();
    const event = fallo();
    const msg = mensaje(event, { 'x-retries': 1 });
    await onMessage(ch, msg);

    expect(ch.sendToQueue).toHaveBeenCalledWith('jugadores.events', msg.content, {
      persistent: true,
      contentType: 'application/json',
      messageId: event.id,
      headers: { 'x-retries': 2 },
    });
    expect(ch.ack).toHaveBeenCalledWith(msg);
  });

  test('cuenta los eventos consumidos por tipo y resultado en /metrics', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const value = (type, resultado) => metricValue('eventos_consumidos_total', { type, resultado });
    const before = [await value('club.creado', 'procesado'), await value('club.creado', 'reintento'), await value('otro', 'dlq')];
    const ok = mensaje(evento('club.creado', { clubId: CLUB, adminId: ID_A }));
    await onMessage(channel(), ok);
    await onMessage(channel(), mensaje(fallo()));
    await onMessage(channel(), mensaje('no es json'));

    expect([await value('club.creado', 'procesado'), await value('club.creado', 'reintento'), await value('otro', 'dlq')]).toEqual(before.map((n) => n + 1));
  });

  test('tras 3 reintentos lo manda a la DLQ', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const ch = channel();
    const msg = mensaje(fallo(), { 'x-retries': 3 });
    await onMessage(ch, msg);

    expect(ch.nack).toHaveBeenCalledWith(msg, false, false);
    expect(ch.sendToQueue).not.toHaveBeenCalled();
  });
});
