// Aplica en SPACE las bajadas de plan cuya renovación ya ha llegado (B7). Cada club renueva el día
// de su alta, así que no basta con pasar el día 1: se mira cada 15 minutos y al arrancar.
const suscripcionService = require('../services/suscripcion');

const DEFAULT_INTERVAL_MS = 15 * 60 * 1000;

let timer = null;
let inFlight = null;

// Nunca lanza ni se solapa con la pasada anterior: un fallo queda en el log y se reintenta en la siguiente.
function runOnce() {
  inFlight ??= suscripcionService
    .applyDuePending()
    .catch((err) => console.error(`[suscripcion] Error al aplicar los cambios pendientes: ${err.message}`))
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}

function start(intervalMs = DEFAULT_INTERVAL_MS) {
  if (timer) return;
  void runOnce();
  timer = setInterval(runOnce, intervalMs);
  timer.unref();
}

// Espera a la pasada en curso para no cortar una llamada a SPACE a medias.
async function stop() {
  clearInterval(timer);
  timer = null;
  await inFlight;
}

module.exports = { start, stop, runOnce };
