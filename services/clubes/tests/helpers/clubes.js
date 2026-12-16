const Club = require('../../src/models/Club');
const { ADMIN_ID } = require('./auth');

const SEVILLA = { lat: 37.3891, lng: -5.9845 };

// Lo que envía el frontend al dar de alta o editar un club (todos los campos editables).
const datosClub = (overrides = {}) => ({
  nombre: 'Club Pádel Nervión',
  direccion: 'Avenida de Eduardo Dato 22, Sevilla',
  horario: [{ dias: [1, 2, 3, 4, 5], apertura: '08:00', cierre: '23:00' }],
  ...overrides,
});

// Club ya guardado, sin pasar por la API (no llama al geocoding).
const crearClub = (overrides = {}) => Club.create({ ...datosClub(), adminId: ADMIN_ID, geo: SEVILLA, ...overrides });

module.exports = { datosClub, crearClub, SEVILLA };
