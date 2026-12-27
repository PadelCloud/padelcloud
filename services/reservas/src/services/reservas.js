// Lógica de negocio de reservas, sin Express (no recibe req ni res): la usan los
// controladores y también el job de lluvia y los consumidores de eventos.
// Los errores esperados se lanzan como AppError (src/errors/AppError.js).

// EJEMPLO del patrón, borrar al implementar la primera función real.
async function ejemplo(nombre) {
  return { mensaje: `Hola, ${nombre}` };
}

module.exports = { ejemplo };
