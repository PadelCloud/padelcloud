// Datos y peticiones comunes a los tests de componente de /api/v1/reservas.
const request = require('supertest');
const { Reserva } = require('../../src/models/Reserva');
const { tokenFor, USERS } = require('./auth');

const IDS = {
  CLUB: USERS.admin_club.clubId,
  OTRO_CLUB: '6751a0c2e4b0a1b2c3d4e5f8',
  PISTA: '6751a0c2e4b0a1b2c3d4e5f7',
  OTRA_PISTA: '6751a0c2e4b0a1b2c3d4e5fa',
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

module.exports = { IDS, enDias, cuerpo, insertar, cliente, fieldsOf };
