const { reintentarPendientes } = require('../services/partidoElo');

/** Reintenta cada `intervaloMs` los ELO pendientes, sin solapar dos pasadas. Devuelve la función que lo para. */
function iniciar(intervaloMs) {
  let enCurso = false;
  const timer = setInterval(async () => {
    if (enCurso) return;
    enCurso = true;
    try {
      await reintentarPendientes();
    } catch (err) {
      console.error('[job-elo] No se han podido reintentar los ELO pendientes:', err.message);
    } finally {
      enCurso = false;
    }
  }, intervaloMs);
  return () => clearInterval(timer);
}

module.exports = { iniciar };
