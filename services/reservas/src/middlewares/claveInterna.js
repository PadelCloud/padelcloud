// Comprueba la cabecera x-internal-key que manda Partidos cuando un jugador se une a una
// reserva abierta (Partidos ya ha mirado su nivel). Deja el resultado en req.claveInterna
// para que lo use la política; no corta la petición, porque el creador no la necesita.
// La clave nunca se escribe en los logs.
const { createHash, timingSafeEqual } = require('node:crypto');
const config = require('../config');

const CABECERA = 'x-internal-key';
const resumen = (texto) => createHash('sha256').update(texto).digest();

// Se comparan los resúmenes (misma longitud) en tiempo constante.
function esClaveValida(recibida, esperada = config.internalKey) {
  if (!esperada || typeof recibida !== 'string') return false;
  return timingSafeEqual(resumen(recibida), resumen(esperada));
}

function comprobarClaveInterna(req, res, next) {
  req.claveInterna = esClaveValida(req.get(CABECERA));
  next();
}

module.exports = { comprobarClaveInterna, esClaveValida };
