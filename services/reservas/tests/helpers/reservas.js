// Datos y peticiones comunes a los tests de componente de /api/v1/reservas.
const request = require('supertest');
const { Reserva } = require('../../src/models/Reserva');
const pistasMV = require('../../src/services/pistasMV');
const { tokenFor, USERS } = require('./auth');

const IDS = {
  CLUB: USERS.admin_club.clubId,
  OTRO_CLUB: '6751a0c2e4b0a1b2c3d4e5f8',
  PISTA: '6751a0c2e4b0a1b2c3d4e5f7',
  OTRA_PISTA: '6751a0c2e4b0a1b2c3d4e5fa',
  PISTA_OTRO_CLUB: '6751a0c2e4b0a1b2c3d4e5fb',
  LUCIA: USERS.jugador.sub,
  PABLO: '6751a0c2e4b0a1b2c3d4e602',
  ANA: '6751a0c2e4b0a1b2c3d4e603',
};

// Fecha ISO de dentro de `dias` días a la hora UTC indicada ("18:30").
function enDias(dias, hora) {
  const fecha = new Date();
  fecha.setUTCDate(fecha.getUTCDate() + dias);
  const [h, m] = hora.split(':').map(Number);
  fecha.setUTCHours(h, m, 0, 0);
  return fecha.toISOString();
}

// Cuerpo válido de POST /reservas (Lucía crea y juega con Pablo).
const cuerpo = (cambios = {}) => ({
  clubId: IDS.CLUB,
  pistaId: IDS.PISTA,
  inicio: enDias(2, '18:00'),
  fin: enDias(2, '19:30'),
  jugadores: [IDS.PABLO],
  ...cambios,
});

// Abierto todos los días a todas horas, para que el horario no interfiera en los tests.
const TODO_EL_DIA = [{ dias: [1, 2, 3, 4, 5, 6, 7], apertura: '00:00', cierre: '24:00' }];
const PRECIO_HORA = 20;
const pistaDeTest = (cambios = {}) => ({
  pistaId: IDS.PISTA, clubId: IDS.CLUB, nombre: 'Pista 1', exterior: false, precioHora: PRECIO_HORA,
  geo: { lat: 37.39, lng: -5.98 }, horario: TODO_EL_DIA, ...cambios,
});

// Las pistas de los tests en PistaMV, como si hubieran llegado con pista.creada.
const guardarPistas = () => Promise.all([
  pistasMV.guardar(pistaDeTest(), '2026-01-01T00:00:00Z'),
  pistasMV.guardar(pistaDeTest({ pistaId: IDS.OTRA_PISTA, nombre: 'Pista 2' }), '2026-01-01T00:00:00Z'),
  pistasMV.guardar(pistaDeTest({ pistaId: IDS.PISTA_OTRO_CLUB, clubId: IDS.OTRO_CLUB }), '2026-01-01T00:00:00Z'),
]);

// Inserta directamente en la BD (p. ej. reservas pasadas, que la API no deja crear).
const insertar = (cambios = {}) =>
  Reserva.create({ ...cuerpo(), jugadorId: IDS.LUCIA, jugadores: [IDS.LUCIA, IDS.PABLO], ...cambios });

// Peticiones con el token de Lucía por defecto.
function cliente(app) {
  const auth = (req, token = tokenFor('jugador')) => req.set('Authorization', `Bearer ${token}`);
  const url = (id = '') => `/api/v1/reservas${id && `/${id}`}`;
  return {
    crear: (body, token) => auth(request(app).post(url()).send(body), token),
    listar: (query, token) => auth(request(app).get(url()).query(query || {}), token),
    obtener: (id, token) => auth(request(app).get(url(id)), token),
    ocupacion: (query, token) => auth(request(app).get(url('ocupacion')).query(query), token),
    actualizar: (id, body, token) => auth(request(app).put(url(id)).send(body), token),
    eliminar: (id, token) => auth(request(app).delete(url(id)), token),
    // headers: p. ej. { 'x-internal-key': … }, la que manda Partidos al unir a un jugador.
    anadirJugador: (id, body, token, headers = {}) =>
      auth(request(app).post(`${url(id)}/jugadores`).set(headers).send(body), token),
    quitarJugador: (id, jugadorId, token) => auth(request(app).delete(`${url(id)}/jugadores/${jugadorId}`), token),
  };
}

const fieldsOf = (res) => res.body.details.map((d) => d.field).sort();

module.exports = { IDS, PRECIO_HORA, enDias, cuerpo, insertar, cliente, fieldsOf, pistaDeTest, guardarPistas };
