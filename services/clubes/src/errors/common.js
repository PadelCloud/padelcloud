// Errores del catálogo (comunicacion.md §4) que se lanzan desde varios sitios: el texto vive solo aquí.
const AppError = require('./AppError');

const validationError = (details) => new AppError(400, 'VALIDATION_ERROR', 'Los datos no son válidos', details);

const invalidId = (field) =>
  new AppError(400, 'INVALID_ID', 'El identificador no tiene un formato válido', [
    { field, message: 'Debe ser un ObjectId de 24 caracteres hexadecimales' },
  ]);

module.exports = { validationError, invalidId };
