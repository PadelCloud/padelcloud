const Jugador = require('../../src/models/jugador');
const { sendgrid, EmailError } = require('../../src/clients/sendgrid');
const { avisarCancelacion } = require('../../src/services/notificaciones');
const { reservaCancelada } = require('../../src/services/emails');
const { connectDb, disconnectDb, DB_TIMEOUT } = require('../helpers/db');

const INICIO = '2026-12-12T17:00:00Z';

beforeAll(connectDb, DB_TIMEOUT);
afterAll(disconnectDb);

let ana, luis, admin;
beforeEach(async () => {
  await Jugador.deleteMany({});
  [ana, luis, admin] = await Jugador.create([
    { nombre: 'Ana', email: 'ana@example.com', nivel: 3, ciudad: 'Sevilla' },
    { nombre: 'Luis', email: 'luis@example.com', nivel: 4, ciudad: 'Sevilla' },
    { nombre: 'Marta', email: 'marta@example.com', rol: 'admin_club' },
  ]);
  jest.spyOn(sendgrid, 'send').mockResolvedValue({ sent: true });
});
afterEach(() => jest.restoreAllMocks());

describe('avisarCancelacion', () => {
  test('envía un email a cada jugador de la reserva', async () => {
    const res = await avisarCancelacion({ jugadores: [ana.id, luis.id], inicio: INICIO, motivo: 'lluvia' });

    expect(res).toEqual({ enviados: 2, fallidos: 0 });
    const destinatarios = sendgrid.send.mock.calls.map(([email]) => email.to).sort();
    expect(destinatarios).toEqual(['ana@example.com', 'luis@example.com']);
    expect(sendgrid.send.mock.calls[0][0].subject).toMatch(/lluvia/);
  });

  test('no avisa a quien canceló la reserva, sí a los demás', async () => {
    const res = await avisarCancelacion({ jugadores: [ana.id, luis.id], inicio: INICIO, motivo: 'usuario', canceladaPor: ana.id });

    expect(res).toEqual({ enviados: 1, fallidos: 0 });
    expect(sendgrid.send.mock.calls.map(([email]) => email.to)).toEqual(['luis@example.com']);
  });

  test('si cancela el admin del club, avisa a todos los jugadores', async () => {
    const res = await avisarCancelacion({ jugadores: [ana.id, luis.id], inicio: INICIO, motivo: 'usuario', canceladaPor: admin.id });
    expect(res).toEqual({ enviados: 2, fallidos: 0 });
  });

  test('ignora ids que no existen, no válidos o de administradores', async () => {
    const res = await avisarCancelacion({
      jugadores: [ana.id, admin.id, '6751a0c2e4b0a1b2c3d4e600', 'no-es-un-id'],
      inicio: INICIO,
      motivo: 'usuario',
    });

    expect(res).toEqual({ enviados: 1, fallidos: 0 });
    expect(sendgrid.send).toHaveBeenCalledTimes(1);
  });

  test('un fallo de SendGrid no impide avisar al resto', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    sendgrid.send.mockRejectedValueOnce(new EmailError('SendGrid respondió 503'));

    const res = await avisarCancelacion({ jugadores: [ana.id, luis.id], inicio: INICIO, motivo: 'lluvia' });

    expect(res).toEqual({ enviados: 1, fallidos: 1 });
  });

  test('sin API key no cuenta los emails como enviados', async () => {
    sendgrid.send.mockResolvedValue({ sent: false, reason: 'disabled' });
    const res = await avisarCancelacion({ jugadores: [ana.id], inicio: INICIO, motivo: 'lluvia' });
    expect(res).toEqual({ enviados: 0, fallidos: 0 });
  });
});

describe('plantilla reservaCancelada', () => {
  test('pone la fecha en hora de Madrid y el motivo', () => {
    const email = reservaCancelada({ nombre: 'Ana', inicio: INICIO, motivo: 'lluvia' });
    expect(email.subject).toBe('Reserva cancelada por lluvia · sábado, 12 de diciembre, 18:00');
    expect(email.text).toContain('Hola, Ana');
    expect(email.text).toContain('Se espera lluvia');
  });

  test('escapa el nombre en el HTML', () => {
    const email = reservaCancelada({ nombre: '<b>Ana</b>', inicio: INICIO, motivo: 'usuario' });
    expect(email.html).toContain('&lt;b&gt;Ana&lt;/b&gt;');
    expect(email.subject).toMatch(/^Reserva cancelada · /);
  });

  test('con un motivo desconocido usa un texto genérico', () => {
    expect(reservaCancelada({ nombre: 'Ana', inicio: INICIO, motivo: 'otro' }).text).toContain('La reserva se ha cancelado.');
  });
});
