const JugadorMV = require('../../src/models/jugadorMV');
const Partido = require('../../src/models/partido');
const ProcessedEvent = require('../../src/models/processedEvent');
const { createConsumer, QUEUE } = require('../../src/events/consumer');
const { register } = require('../../src/middlewares/metrics');
const { connectDb, disconnectDb, DB_TIMEOUT } = require('../helpers/db');
const { newId } = require('../helpers/tokens');
const { guardarPartido } = require('../helpers/partidos');
const { evento, mensaje, canalFalso } = require('../helpers/eventos');

// Consumidor de partidos.events (T41, comunicacion.md §8): JugadorMV y partidos aplazados, con Mongo en memoria.

const { onMessage } = createConsumer({ retryDelayMs: 0 });

const ANTES = '2026-12-19T10:00:00.000Z';
const DESPUES = '2026-12-21T10:00:00.000Z';

const jugadorId = newId();
const datosJugador = (cambios = {}) => ({ jugadorId, nombre: 'Ana López', nivel: 3.5, elo: 1510, ciudad: 'Sevilla', ...cambios });
const ficha = () => JugadorMV.findOne({ jugadorId }).lean();

/** Entrega el evento al consumidor como lo haría RabbitMQ y devuelve el canal para ver qué ha hecho. */
async function entregar(ev, opciones) {
  const canal = canalFalso();
  const msg = mensaje(ev, opciones);
  await onMessage(canal, msg);
  return { canal, msg };
}

async function contador(type, resultado) {
  const { values } = await register.getSingleMetric('eventos_consumidos_total').get();
  return values.find((v) => v.labels.type === type && v.labels.resultado === resultado)?.value ?? 0;
}

beforeAll(async () => {
  await connectDb();
  await Promise.all([JugadorMV.init(), Partido.init(), ProcessedEvent.init()]);
}, DB_TIMEOUT);
afterAll(disconnectDb);

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => {
  jest.restoreAllMocks();
  await Promise.all([JugadorMV.deleteMany({}), Partido.deleteMany({}), ProcessedEvent.deleteMany({})]);
});

describe('Consumidor · entrega, idempotencia y errores', () => {
  test('procesa el evento, hace ack y guarda su id en processed_events', async () => {
    const ev = evento('jugador.creado', datosJugador());

    const { canal, msg } = await entregar(ev);

    expect(canal.ack).toHaveBeenCalledWith(msg);
    expect(canal.nack).not.toHaveBeenCalled();
    expect(await ProcessedEvent.exists({ _id: ev.id })).toBeTruthy();
  });

  test('processed_events caduca a los 7 días (TTL)', async () => {
    const indices = await ProcessedEvent.collection.indexes();

    expect(indices).toContainEqual(expect.objectContaining({ key: { procesadoEn: 1 }, expireAfterSeconds: 7 * 24 * 3600 }));
  });

  test('un evento repetido (mismo id) hace ack sin volver a procesarlo', async () => {
    const ev = evento('jugador.creado', datosJugador());
    await entregar(ev);
    const antes = await contador('jugador.creado', 'repetido');

    const { canal } = await entregar({ ...ev, data: datosJugador({ nombre: 'Otro nombre' }) });

    expect(canal.ack).toHaveBeenCalled();
    expect((await ficha()).nombre).toBe('Ana López');
    expect(await contador('jugador.creado', 'repetido')).toBe(antes + 1);
  });

  test('una version que no conoce la ignora con ack y log, sin procesarla', async () => {
    const { canal } = await entregar(evento('jugador.creado', datosJugador(), { version: 2 }));

    expect(canal.ack).toHaveBeenCalled();
    expect(await ficha()).toBeNull();
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('jugador.creado v2'));
  });

  test('un tipo que no consume lo ignora con ack', async () => {
    const { canal } = await entregar(evento('reserva.creada', { reservaId: newId() }));

    expect(canal.ack).toHaveBeenCalled();
    expect(canal.nack).not.toHaveBeenCalled();
  });

  test('un mensaje que no es un evento va directo a la DLQ', async () => {
    const { canal, msg } = await entregar('{esto no es json');

    expect(canal.nack).toHaveBeenCalledWith(msg, false, false);
    expect(canal.ack).not.toHaveBeenCalled();
  });

  test('si falla al procesar, lo reenvía a su cola con x-retries + 1 y hace ack del original', async () => {
    jest.spyOn(JugadorMV, 'updateOne').mockRejectedValueOnce(new Error('Mongo no responde'));
    const ev = evento('jugador.creado', datosJugador());

    const { canal, msg } = await entregar(ev, { retries: 1 });

    expect(canal.sendToQueue).toHaveBeenCalledWith(
      QUEUE,
      msg.content,
      expect.objectContaining({ persistent: true, messageId: ev.id, headers: { 'x-retries': 2 } }),
    );
    expect(canal.ack).toHaveBeenCalledWith(msg);
    expect(await ProcessedEvent.exists({ _id: ev.id })).toBeNull();
  });

  test('tras 3 reintentos fallidos va a la DLQ (nack sin reencolar) y lo registra con su id', async () => {
    jest.spyOn(JugadorMV, 'updateOne').mockRejectedValue(new Error('Mongo no responde'));
    const ev = evento('jugador.creado', datosJugador());

    const { canal, msg } = await entregar(ev, { retries: 3 });

    expect(canal.nack).toHaveBeenCalledWith(msg, false, false);
    expect(canal.sendToQueue).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining(ev.id));
  });

  test.each([
    ['sin nombre ni ciudad', { jugadorId, nivel: 3.5, elo: 1500 }],
    ['sin nivel', { jugadorId, nombre: 'Ana', ciudad: 'Sevilla' }],
    ['sin jugadorId', { nombre: 'Ana', nivel: 3.5, ciudad: 'Sevilla' }],
  ])('un jugador.creado %s va a la DLQ sin crear una ficha a medias', async (_caso, data) => {
    const { canal, msg } = await entregar(evento('jugador.creado', data));

    expect(canal.nack).toHaveBeenCalledWith(msg, false, false);
    expect(await JugadorMV.countDocuments()).toBe(0);
  });

  test.each([
    ['sin elos', { partidoId: newId() }],
    ['con un elo que no es un número', { partidoId: newId(), elos: [{ jugadorId, elo: 'mucho' }] }],
    ['con un jugador sin elo', { partidoId: newId(), elos: [{ jugadorId }] }],
    ['con un null en la lista', { partidoId: newId(), elos: [null] }],
  ])('un elo.actualizado %s va a la DLQ sin reintentar', async (_caso, data) => {
    const { canal, msg } = await entregar(evento('elo.actualizado', data, { source: 'partidos' }));

    expect(canal.nack).toHaveBeenCalledWith(msg, false, false);
    expect(canal.sendToQueue).not.toHaveBeenCalled();
  });

  test('un reserva.cancelada sin reservaId va a la DLQ sin reintentar', async () => {
    const { canal, msg } = await entregar(evento('reserva.cancelada', { motivo: 'lluvia' }));

    expect(canal.nack).toHaveBeenCalledWith(msg, false, false);
  });

  test('con datos inválidos va a la DLQ sin reintentar: reintentar no los arregla', async () => {
    const { canal, msg } = await entregar(evento('jugador.creado', { jugadorId: 'no-es-un-id', nombre: 'Ana' }));

    expect(canal.nack).toHaveBeenCalledWith(msg, false, false);
    expect(canal.sendToQueue).not.toHaveBeenCalled();
  });
});

describe('Consumidor · JugadorMV (jugador.*)', () => {
  test('jugador.creado crea la ficha con su ELO inicial', async () => {
    await entregar(evento('jugador.creado', datosJugador()));

    expect(await ficha()).toMatchObject({ nombre: 'Ana López', nivel: 3.5, elo: 1510, ciudad: 'Sevilla' });
  });

  test('jugador.actualizado cambia nombre, nivel y ciudad, pero no el ELO (docs/ranking §4)', async () => {
    await entregar(evento('jugador.creado', datosJugador(), { occurredAt: ANTES }));

    await entregar(evento('jugador.actualizado', datosJugador({ nombre: 'Ana L.', nivel: 4, ciudad: 'Cádiz', elo: 1400 }), { occurredAt: DESPUES }));

    expect(await ficha()).toMatchObject({ nombre: 'Ana L.', nivel: 4, ciudad: 'Cádiz', elo: 1510 });
  });

  test('un jugador.actualizado atrasado (occurredAt anterior al último aplicado) se ignora', async () => {
    await entregar(evento('jugador.actualizado', datosJugador({ nombre: 'Nuevo' }), { occurredAt: DESPUES }));

    const { canal } = await entregar(evento('jugador.actualizado', datosJugador({ nombre: 'Viejo' }), { occurredAt: ANTES }));

    expect(canal.ack).toHaveBeenCalled();
    expect((await ficha()).nombre).toBe('Nuevo');
  });

  test('si otro evento crea la ficha a la vez (E11000), repite el guardado y no pierde el más nuevo', async () => {
    const updateOne = JugadorMV.updateOne.bind(JugadorMV);
    jest.spyOn(JugadorMV, 'updateOne').mockImplementationOnce(async () => {
      // Mientras tanto, un jugador.creado más antiguo, procesado a la vez (prefetch 10), crea la ficha.
      await updateOne({ jugadorId }, { $set: { nombre: 'Antiguo', nivel: 3, ciudad: 'Sevilla', datosActualizadosEn: new Date(ANTES) } }, { upsert: true });
      throw Object.assign(new Error('E11000 duplicate key error'), { code: 11000 });
    });

    const { canal } = await entregar(evento('jugador.actualizado', datosJugador({ nombre: 'Nuevo' }), { occurredAt: DESPUES }));

    expect(canal.ack).toHaveBeenCalled();
    expect((await ficha()).nombre).toBe('Nuevo');
  });

  test('jugador.actualizado sin ficha (se perdió el creado) la crea con el ELO del evento', async () => {
    await entregar(evento('jugador.actualizado', datosJugador({ elo: 1490 })));

    expect(await ficha()).toMatchObject({ nombre: 'Ana López', elo: 1490 });
  });

  test('jugador.eliminado la marca como eliminada y borra sus datos', async () => {
    await entregar(evento('jugador.creado', datosJugador(), { occurredAt: ANTES }));

    await entregar(evento('jugador.eliminado', { jugadorId }, { occurredAt: DESPUES }));

    const eliminada = await ficha();
    expect(eliminada).toMatchObject({ eliminado: true, datosActualizadosEn: new Date(DESPUES) });
    expect(eliminada).not.toHaveProperty('nombre');
    expect(eliminada).not.toHaveProperty('elo');
  });

  test('un jugador.actualizado atrasado que llega después de jugador.eliminado no la recupera', async () => {
    await entregar(evento('jugador.eliminado', { jugadorId }, { occurredAt: DESPUES }));

    const { canal } = await entregar(evento('jugador.actualizado', datosJugador(), { occurredAt: ANTES }));

    expect(canal.ack).toHaveBeenCalled();
    expect(await ficha()).toMatchObject({ eliminado: true });
    expect(await ficha()).not.toHaveProperty('nombre');
  });

  test('un elo.actualizado no toca a un jugador eliminado', async () => {
    await entregar(evento('jugador.eliminado', { jugadorId }));

    await entregar(evento('elo.actualizado', { partidoId: newId(), elos: [{ jugadorId, elo: 1600 }] }, { occurredAt: DESPUES, source: 'partidos' }));

    expect(await ficha()).not.toHaveProperty('elo');
  });
});

describe('Consumidor · ELO (elo.actualizado)', () => {
  const otroId = newId();
  const elo = (occurredAt, valor = 1526) =>
    evento('elo.actualizado', { partidoId: newId(), elos: [{ jugadorId, elo: valor }, { jugadorId: otroId, elo: 1480 }] }, { occurredAt, source: 'partidos' });

  test('cambia el ELO de la ficha y guarda cuándo se calculó', async () => {
    await entregar(evento('jugador.creado', datosJugador()));

    await entregar(elo(DESPUES));

    expect(await ficha()).toMatchObject({ elo: 1526, eloActualizadoEn: new Date(DESPUES) });
  });

  test('un elo.actualizado atrasado no pisa uno más nuevo', async () => {
    await entregar(evento('jugador.creado', datosJugador()));
    await entregar(elo(DESPUES, 1540));

    await entregar(elo(ANTES, 1520));

    expect((await ficha()).elo).toBe(1540);
  });

  test('se salta a los jugadores que aún no están en la vista, sin error', async () => {
    await entregar(evento('jugador.creado', datosJugador()));

    const { canal } = await entregar(elo(DESPUES));

    expect(canal.ack).toHaveBeenCalled();
    expect(await JugadorMV.exists({ jugadorId: otroId })).toBeNull();
  });
});

describe('Consumidor · partidos aplazados (reserva.cancelada)', () => {
  const cancelada = (reservaId, motivo = 'lluvia') =>
    evento('reserva.cancelada', { reservaId: String(reservaId), pistaId: newId(), clubId: newId(), jugadores: [], inicio: DESPUES, motivo });

  test.each(['abierto', 'completo'])('un partido %s pasa a aplazado', async (estado) => {
    const cuatro = [newId(), newId(), newId(), newId()];
    const partido = await guardarPartido(estado === 'completo' ? { jugadores: cuatro, jugadoresReserva: cuatro, organizadorId: cuatro[0], estado } : {});

    await entregar(cancelada(partido.reservaId));

    const guardado = await Partido.findById(partido.id);
    expect(guardado.estado).toBe('aplazado');
    expect(guardado.__v).toBe(partido.__v + 1); // un PUT a la vez choca con VersionError en vez de pisarlo
  });

  test.each(['cancelado', 'jugado'])('un partido %s no cambia', async (estado) => {
    const cuatro = [newId(), newId(), newId(), newId()];
    const resultado = estado === 'jugado' ? [{ pareja1: 6, pareja2: 2 }, { pareja1: 6, pareja2: 3 }] : [];
    const partido = await guardarPartido({ jugadores: cuatro, jugadoresReserva: cuatro, organizadorId: cuatro[0], estado, resultado });

    const { canal } = await entregar(cancelada(partido.reservaId, 'usuario'));

    expect(canal.ack).toHaveBeenCalled();
    expect((await Partido.findById(partido.id)).estado).toBe(estado);
  });

  test('una reserva sin partido no hace nada', async () => {
    const { canal } = await entregar(cancelada(newId()));

    expect(canal.ack).toHaveBeenCalled();
    expect(await Partido.countDocuments()).toBe(0);
  });
});
