jest.mock('../../src/events/publisher', () => ({ publicar: jest.fn().mockResolvedValue(true) }));

const { publicar } = require('../../src/events/publisher');
const { createConsumer } = require('../../src/events/consumer');
const { PistaMV } = require('../../src/models/PistaMV');
const { ProcessedEvent } = require('../../src/models/ProcessedEvent');
const { Reserva } = require('../../src/models/Reserva');
const db = require('../helpers/db');
const { IDS, enDias, insertar } = require('../helpers/reservas');
const { evento, mensaje, canalDeConsumo } = require('../helpers/eventos');

const { onMessage } = createConsumer({ esperaMs: 0 });
const PISTA = { pistaId: IDS.PISTA, clubId: IDS.CLUB, nombre: 'Pista 1', exterior: true, precioHora: 16, geo: { lat: 37.38, lng: -5.97 } };
const AYER = '2026-12-19T10:00:00.000Z';
const MANANA = '2026-12-21T10:00:00.000Z';

let canal;
const recibir = (ev, headers) => onMessage(canal, mensaje(ev, headers));
const pistaGuardada = () => PistaMV.findOne({ pistaId: IDS.PISTA }).lean();

beforeAll(async () => {
  await db.connect();
  await PistaMV.init(); // el orden de los eventos depende del índice único
});
afterAll(db.disconnect);
beforeEach(async () => {
  await db.clear();
  canal = canalDeConsumo();
  publicar.mockClear();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe('pista.creada y pista.actualizada', () => {
  it('guarda la pista y confirma el mensaje', async () => {
    await recibir(evento('pista.creada', PISTA));

    expect(await pistaGuardada()).toMatchObject({ nombre: 'Pista 1', exterior: true, precioHora: 16, geo: PISTA.geo, eliminada: false });
    expect(canal.ack).toHaveBeenCalledTimes(1);
  });

  it('aplica un cambio posterior e ignora uno anterior que llega tarde', async () => {
    await recibir(evento('pista.creada', PISTA));
    await recibir(evento('pista.actualizada', { ...PISTA, exterior: false }, { occurredAt: MANANA }));
    await recibir(evento('pista.actualizada', { ...PISTA, nombre: 'Vieja' }, { occurredAt: AYER }));

    expect(await pistaGuardada()).toMatchObject({ nombre: 'Pista 1', exterior: false });
    expect(canal.ack).toHaveBeenCalledTimes(3);
  });

  it('un evento repetido no se procesa dos veces', async () => {
    const ev = evento('pista.creada', PISTA);
    await recibir(ev);
    await PistaMV.deleteMany({});

    await recibir(ev);

    expect(await pistaGuardada()).toBeNull();
    expect(canal.ack).toHaveBeenCalledTimes(2);
  });
});

describe('pista.eliminada', () => {
  const eliminar = (cambios) => recibir(evento('pista.eliminada', { pistaId: IDS.PISTA, clubId: IDS.CLUB }, { occurredAt: MANANA, ...cambios }));

  it('cancela y avisa solo de las reservas futuras de esa pista', async () => {
    await recibir(evento('pista.creada', PISTA));
    const futura = await insertar();
    const pasada = await insertar({ inicio: enDias(-2, '18:00'), fin: enDias(-2, '19:00') });
    const deOtra = await insertar({ pistaId: IDS.OTRA_PISTA });

    await eliminar();

    const estados = await Promise.all([futura, pasada, deOtra].map(async ({ id }) => (await Reserva.findById(id)).estado));
    expect(estados).toEqual(['cancelada', 'confirmada', 'confirmada']);
    expect(publicar).toHaveBeenCalledTimes(1);
    expect(publicar).toHaveBeenCalledWith('reserva.cancelada', expect.objectContaining({ reservaId: futura.id, motivo: 'pista_eliminada' }));
    expect(await pistaGuardada()).toMatchObject({ eliminada: true });
  });

  it('repetida con otro id no avisa otra vez', async () => {
    await insertar();
    await eliminar();
    await eliminar();

    expect(publicar).toHaveBeenCalledTimes(1);
  });

  it('un cambio anterior que llega después no recupera la pista', async () => {
    await eliminar();
    await recibir(evento('pista.actualizada', PISTA));

    expect(await pistaGuardada()).toMatchObject({ eliminada: true });
  });
});

describe('mensajes que no se pueden procesar', () => {
  it.each([
    ['un tipo desconocido', evento('pista.pintada', PISTA)],
    ['una versión desconocida', evento('pista.creada', PISTA, { version: 2 })],
  ])('confirma sin aplicar %s', async (_caso, ev) => {
    await recibir(ev);

    expect(canal.ack).toHaveBeenCalledTimes(1);
    expect(await pistaGuardada()).toBeNull();
  });

  it.each([
    ['no es JSON', '{ roto'],
    ['no tiene los datos obligatorios', evento('pista.creada', { pistaId: IDS.PISTA })],
  ])('va directo a la cola de fallidos si %s', async (_caso, cuerpo) => {
    await recibir(cuerpo);

    expect(canal.nack).toHaveBeenCalledWith(expect.anything(), false, false);
    expect(canal.sendToQueue).not.toHaveBeenCalled();
  });

  describe('si falla la base de datos', () => {
    beforeEach(() => jest.spyOn(PistaMV, 'updateOne').mockRejectedValue(new Error('Mongo caído')));

    it('lo reenvía con un reintento más y no lo da por procesado', async () => {
      const ev = evento('pista.creada', PISTA);

      await recibir(ev, { 'x-retries': 1 });

      expect(canal.sendToQueue).toHaveBeenCalledWith('reservas.events', expect.any(Buffer), expect.objectContaining({ headers: { 'x-retries': 2 } }));
      expect(canal.ack).toHaveBeenCalledTimes(1);
      expect(await ProcessedEvent.exists({ _id: ev.id })).toBeNull();
    });

    it('tras 3 reintentos va a la cola de fallidos', async () => {
      await recibir(evento('pista.creada', PISTA), { 'x-retries': 3 });

      expect(canal.nack).toHaveBeenCalledWith(expect.anything(), false, false);
      expect(canal.ack).not.toHaveBeenCalled();
    });
  });
});
