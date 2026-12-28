// Cancelaciones que decide el sistema (lluvia o pista eliminada), con su aviso a los demás
// servicios. El aviso pendiente se guarda en la misma escritura que cancela: si el broker no
// responde o el servicio se cae antes de publicar, el job lo reintenta y nadie se queda sin él.
const client = require('prom-client');
const { register } = require('../middlewares/metrics');
const { Reserva, ESTADOS } = require('../models/Reserva');
const { publicar } = require('../events/publisher');

const MOTIVOS = Object.freeze({ LLUVIA: 'lluvia', PISTA_ELIMINADA: 'pista_eliminada' });
const ESTADO_POR_MOTIVO = {
  [MOTIVOS.LLUVIA]: ESTADOS.CANCELADA_LLUVIA,
  [MOTIVOS.PISTA_ELIMINADA]: ESTADOS.CANCELADA,
};
// Margen para no repetir un aviso que se está publicando ahora mismo.
const MARGEN_REINTENTO_MS = 60_000;

const canceladas = new client.Counter({
  name: 'reservas_canceladas_total',
  help: 'Reservas canceladas por el sistema, por motivo (lluvia, pista_eliminada)',
  labelNames: ['motivo'],
  registers: [register],
});
for (const motivo of Object.values(MOTIVOS)) canceladas.inc({ motivo }, 0);

const datosDelEvento = (reserva, motivo) => ({
  reservaId: String(reserva._id),
  pistaId: String(reserva.pistaId),
  clubId: String(reserva.clubId),
  jugadores: reserva.jugadores.map(String),
  inicio: reserva.inicio.toISOString(),
  motivo,
});

async function avisar(reserva) {
  const publicado = await publicar('reserva.cancelada', datosDelEvento(reserva, reserva.avisoPendiente));
  if (publicado) await Reserva.updateOne({ _id: reserva._id }, { $unset: { avisoPendiente: 1 } });
}

// Cancela solo si sigue confirmada, sin empezar y a la misma hora: el usuario ha podido
// cambiarla mientras se consultaba el tiempo. Devuelve si la ha cancelado.
async function cancelar({ _id, inicio, fin }, motivo) {
  const reserva = await Reserva.findOneAndUpdate(
    { _id, inicio: { $eq: inicio, $gt: new Date() }, fin, estado: ESTADOS.CONFIRMADA },
    { $set: { estado: ESTADO_POR_MOTIVO[motivo], avisoPendiente: motivo } },
    { returnDocument: 'after' },
  );
  if (!reserva) return false;
  canceladas.inc({ motivo });
  await avisar(reserva);
  return true;
}

async function cancelarFuturasDePista({ pistaId }) {
  const reservas = await Reserva.find({ pistaId, estado: ESTADOS.CONFIRMADA, inicio: { $gt: new Date() } });
  for (const reserva of reservas) await cancelar(reserva, MOTIVOS.PISTA_ELIMINADA);
}

async function reintentarAvisos() {
  const antesDe = new Date(Date.now() - MARGEN_REINTENTO_MS);
  const pendientes = await Reserva.find({ avisoPendiente: { $exists: true }, actualizadoEn: { $lt: antesDe } });
  for (const reserva of pendientes) await avisar(reserva);
}

module.exports = { cancelar, cancelarFuturasDePista, reintentarAvisos, MOTIVOS };
