// Reglas de validación de la ENTRADA HTTP de reservas, con express-validator. Las aplica el
// middleware validar() de las rutas. Las reglas de la entidad (fin > inicio, 0–4 jugadores…)
// están en el modelo y las de negocio (solapes, inicio futuro…) en el servicio.
const { body, param, query } = require('express-validator');

const ESTADOS_PUT = ['confirmada', 'cancelada']; // cancelada_lluvia solo la pone el job de lluvia
const ZONA_HORARIA = /(Z|[+-]\d{2}:\d{2})$/;
const MAX_DIAS_OCUPACION = 31;
const MS_DIA = 86_400_000;

const MSG = {
  id: 'Debe ser un id válido',
  fecha: 'Debe ser una fecha ISO 8601 con zona horaria',
};

const id = (campo, origen = body) => origen(campo).isMongoId().withMessage(MSG.id);

// Fecha y hora ISO 8601 con zona horaria (comunicacion.md §2); se convierte a Date.
const fechaHora = (campo, origen = body) =>
  origen(campo).isISO8601().withMessage(MSG.fecha).bail().matches(ZONA_HORARIA).withMessage(MSG.fecha).toDate();

function intervaloDeOcupacion(hasta, { req }) {
  const dias = (hasta - new Date(req.query.desde)) / MS_DIA;
  if (dias <= 0 || dias > MAX_DIAS_OCUPACION) {
    throw new Error(`Debe ser posterior a desde y como mucho ${MAX_DIAS_OCUPACION} días después`);
  }
  return true;
}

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

  // PUT /reservas/:id. Reemplaza los campos editables; cancelar es estado "cancelada".
  // Los jugadores se gestionan en /reservas/:id/jugadores. `abierta` es obligatorio (acordado
  // con P4): si falta, 400, para que nadie cierre un partido sin querer.
  actualizar: [
    fechaHora('inicio'),
    fechaHora('fin'),
    body('estado').isIn(ESTADOS_PUT).withMessage(`Debe ser uno de: ${ESTADOS_PUT.join(', ')}`),
    body('abierta').isBoolean({ strict: true }).withMessage('Es obligatorio y debe ser true o false').toBoolean(true),
  ],

  // POST /reservas/:id/jugadores
  jugador: [id('jugadorId')],

  // DELETE /reservas/:id/jugadores/:jugadorId (mal formado → 400 INVALID_ID)
  jugadorDeLaRuta: [id('jugadorId', param)],

  // GET /reservas?jugador=&pistaId=&fecha=AAAA-MM-DD&limit=&offset=
  listado: [
    id('jugador', query).optional(),
    id('pistaId', query).optional(),
    query('fecha').optional().isDate({ format: 'YYYY-MM-DD', strictMode: true }).withMessage('Debe ser una fecha AAAA-MM-DD'),
    query('limit').default(20).isInt({ min: 1, max: 100 }).withMessage('Debe ser un entero entre 1 y 100').toInt(),
    query('offset').default(0).isInt({ min: 0 }).withMessage('Debe ser un entero mayor o igual que 0').toInt(),
  ],

  // GET /reservas/ocupacion?clubId=&desde=&hasta= (como mucho 31 días)
  ocupacion: [
    id('clubId', query),
    fechaHora('desde', query),
    fechaHora('hasta', query).bail().custom(intervaloDeOcupacion),
  ],

  // GET /reservas/condiciones?clubId=
  condiciones: [id('clubId', query)],
};

module.exports = { reglas };
