// Middlewares de las rutas de reservas que van después de la autenticación:
//   validar(reglas)  → 400 si la entrada no cumple las reglas de express-validator;
//                      deja en req.datos SOLO los campos validados (matchedData)
//   cargarReserva    → 400 si el id está mal formado, 404 si no existe; la deja en req.reserva
//   autorizar(regla) → 403 si la regla de src/policies no se cumple
// Ejemplo: router.put('/:id', cargarReserva, validar(reglas.actualizar), autorizar(puede.modificar), …)
const { matchedData, validationResult } = require('express-validator');
const { Reserva } = require('../models/Reserva');
const { AppError } = require('../errors/AppError');
const { reglas: reglasReservas } = require('../validators/reservas');

// Errores de express-validator → formato común { error, message, details: [{ field, message }] }.
function comprobarResultado({ code, message }) {
  return (req, res, next) => {
    const errores = validationResult(req).array({ onlyFirstError: true });
    if (errores.length > 0) {
      throw new AppError(400, code, message, errores.map((e) => ({ field: e.path, message: e.msg })));
    }
    req.datos = matchedData(req);
    next();
  };
}

const validar = (reglas, { code = 'VALIDATION_ERROR', message = 'Datos no válidos' } = {}) => [
  ...reglas,
  comprobarResultado({ code, message }),
];

async function buscarReserva(req, res, next) {
  const reserva = await Reserva.findById(req.params.id);
  if (!reserva) throw new AppError(404, 'NOT_FOUND', 'La reserva no existe');
  req.reserva = reserva;
  next();
}

const cargarReserva = [
  ...validar(reglasReservas.id, { code: 'INVALID_ID', message: 'El id de la reserva no es válido' }),
  buscarReserva,
];

const autorizar = ({ permite, mensaje }) => (req, res, next) => {
  if (!permite(req.user, { reserva: req.reserva, datos: req.datos, claveInterna: req.claveInterna })) {
    throw new AppError(403, 'FORBIDDEN', mensaje);
  }
  next();
};

module.exports = { validar, cargarReserva, autorizar };
