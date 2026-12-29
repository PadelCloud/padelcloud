const { Error: MongooseError } = require('mongoose');

/**
 * Ejecuta `accion` (leer, comprobar y guardar) y la repite si otra petición cambia el documento entre medias
 * (VersionError, por `optimisticConcurrency`): cada intento decide con los datos nuevos y nadie pisa a nadie.
 */
async function repetirSiCambia(accion, intentos) {
  for (let intento = 1; ; intento += 1) {
    try {
      return await accion();
    } catch (err) {
      if (!(err instanceof MongooseError.VersionError) || intento >= intentos) throw err;
    }
  }
}

module.exports = { repetirSiCambia };
