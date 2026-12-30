jest.mock('../../src/events/publisher', () => ({ publicar: jest.fn().mockResolvedValue(true) }));
jest.mock('../../src/clients/space', () => require('../helpers/space').planHolgado());

const { publicar } = require('../../src/events/publisher');
const { createApp } = require('../../src/app');
const { Reserva } = require('../../src/models/Reserva');
const { reintentarAvisos } = require('../../src/services/cancelaciones');
const { tokenFor, USERS } = require('../helpers/auth');
const { IDS, cuerpo, insertar, cliente, guardarPistas } = require('../helpers/reservas');
const db = require('../helpers/db');

const { crear, actualizar, eliminar } = cliente(createApp());
const { CLUB, PISTA, LUCIA, PABLO } = IDS;
const cancelar = (r, token) =>
  actualizar(r.id, { inicio: r.inicio.toISOString(), fin: r.fin.toISOString(), estado: 'cancelada', abierta: false }, token);
// Espera a que terminen los avisos que la API lanza sin esperar.
const sinPendientes = () => new Promise((resolve) => setImmediate(resolve));
// El aviso de un PUT se lanza sin esperar: publica y después borra avisoPendiente en Mongo, que
// puede tardar más de un ciclo. Se espera a que se cumpla la condición (como mucho 1 s).
async function hastaQue(condicion) {
  for (let intento = 0; intento < 50; intento++) {
    if (await condicion()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('La condición no se ha cumplido a tiempo');
}
const eventos = (type) => publicar.mock.calls.filter(([t]) => t === type).map(([, data]) => data);

beforeAll(db.connect);
afterAll(db.disconnect);
beforeEach(() => publicar.mockReset().mockResolvedValue(true));
beforeEach(guardarPistas);
afterEach(db.clear);

describe('reserva.creada', () => {
  it('se publica al crear, con los datos del contrato', async () => {
    const { body } = await crear(cuerpo());

    expect(eventos('reserva.creada')).toEqual([{
      reservaId: body.id, pistaId: PISTA, clubId: CLUB, jugadores: [LUCIA, PABLO], inicio: body.inicio, fin: body.fin,
    }]);
  });

  it('no se publica si la reserva no se crea', async () => {
    await crear(cuerpo({ inicio: 'mañana' }));

    expect(publicar).not.toHaveBeenCalled();
  });

  it('la reserva se crea aunque RabbitMQ no confirme el evento', async () => {
    publicar.mockResolvedValue(false);

    expect((await crear(cuerpo())).status).toBe(201);
  });
});

describe('reserva.cancelada · motivo usuario (PUT)', () => {
  let reserva;
  beforeEach(async () => {
    reserva = await insertar();
  });

  it('se publica con canceladaPor = quien la cancela y se borra el aviso pendiente', async () => {
    const res = await cancelar(reserva);
    await hastaQue(async () => !(await Reserva.findById(reserva.id)).avisoPendiente);

    expect(eventos('reserva.cancelada')).toEqual([{
      reservaId: reserva.id, pistaId: PISTA, clubId: CLUB, jugadores: [LUCIA, PABLO], inicio: reserva.inicio.toISOString(), motivo: 'usuario', canceladaPor: LUCIA,
    }]);
    expect(res.body).not.toHaveProperty('canceladaPor');
    expect((await Reserva.findById(reserva.id)).avisoPendiente).toBeUndefined();
  });

  it('canceladaPor es el admin si la cancela el admin del club', async () => {
    await cancelar(reserva, tokenFor('admin_club'));
    await sinPendientes();

    expect(eventos('reserva.cancelada')[0].canceladaPor).toBe(USERS.admin_club.sub);
  });

  it('si RabbitMQ no confirma, el aviso queda pendiente y el job lo vuelve a enviar con canceladaPor', async () => {
    publicar.mockResolvedValue(false);
    await cancelar(reserva);
    await sinPendientes();
    expect((await Reserva.findById(reserva.id)).avisoPendiente).toBe('usuario');

    await Reserva.collection.updateOne({ _id: reserva._id }, { $set: { actualizadoEn: new Date(Date.now() - 120_000) } });
    publicar.mockReset().mockResolvedValue(true);
    await reintentarAvisos();

    expect(eventos('reserva.cancelada')).toEqual([expect.objectContaining({ motivo: 'usuario', canceladaPor: LUCIA })]);
    expect((await Reserva.findById(reserva.id)).avisoPendiente).toBeUndefined();
  });

  it('no se publica si el PUT no cancela (cambiar la hora o abrirla)', async () => {
    await actualizar(reserva.id, { inicio: reserva.inicio.toISOString(), fin: reserva.fin.toISOString(), estado: 'confirmada', abierta: true });
    await sinPendientes();

    expect(publicar).not.toHaveBeenCalled();
  });

  it('no se publica dos veces si ya estaba cancelada (409)', async () => {
    await cancelar(reserva);
    const otra = await cancelar(reserva);
    await sinPendientes();

    expect(otra.status).toBe(409);
    expect(eventos('reserva.cancelada')).toHaveLength(1);
  });
});

describe('reserva.cancelada · motivo eliminada (DELETE)', () => {
  it('se publica con los datos que tenía, sin canceladaPor', async () => {
    const reserva = await insertar();

    expect((await eliminar(reserva.id)).status).toBe(204);
    expect(eventos('reserva.cancelada')).toEqual([{
      reservaId: reserva.id, pistaId: PISTA, clubId: CLUB, jugadores: [LUCIA, PABLO], inicio: reserva.inicio.toISOString(), motivo: 'eliminada',
    }]);
  });

  it('no se publica si la reserva no existe (404)', async () => {
    await eliminar('6751a0c2e4b0a1b2c3d4e6ff');

    expect(publicar).not.toHaveBeenCalled();
  });
});
