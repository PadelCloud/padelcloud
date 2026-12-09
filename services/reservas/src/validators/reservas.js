// Reglas de validación de la ENTRADA HTTP de reservas, con express-validator. Las aplica el
// middleware validar() de las rutas. Las reglas de la entidad (fin > inicio, 1–4 jugadores…)
// están en el modelo y las de negocio (solapes, inicio futuro…) en el servicio.
const { body, param } = require('express-validator');

const ZONA_HORARIA = /(Z|[+-]\d{2}:\d{2})$/;

const MSG = {
  id: 'Debe ser un id válido',
  fecha: 'Debe ser una fecha ISO 8601 con zona horaria',
};

const id = (campo, origen = body) => origen(campo).isMongoId().withMessage(MSG.id);

// Fecha y hora ISO 8601 con zona horaria (comunicacion.md §2); se convierte a Date.
const fechaHora = (campo, origen = body) =>
  origen(campo).isISO8601().withMessage(MSG.fecha).bail().matches(ZONA_HORARIA).withMessage(MSG.fecha).toDate();

const reglas = {
  // Id de la ruta /reservas/:id (mal formado → 400 INVALID_ID).
  id: [id('id', param)],

  // POST /reservas. Solo se toman estos campos: lo que calcula el servidor
  // (jugadorId, estado, precio…) se ignora aunque venga en el cuerpo.
  crear: [
    id('clubId'),
    id('pistaId'),
    fechaHora('inicio'),
    fechaHora('fin'),
    body('jugadores').default([]).isArray().withMessage('Debe ser una lista de ids'),
    id('jugadores.*'),
  ],
};

module.exports = { reglas };
