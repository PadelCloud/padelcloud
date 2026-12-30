const mongoose = require('mongoose');
const Jugador = require('../models/jugador');
const { sendgrid } = require('../clients/sendgrid');
const { reservaCancelada } = require('./emails');

async function avisarCancelacion({ jugadores = [], inicio, motivo, canceladaPor }) {
  const ids = jugadores.filter((id) => id !== canceladaPor && mongoose.isValidObjectId(id));
  const destinatarios = await Jugador.find({ _id: { $in: ids }, rol: 'jugador' }).select('nombre email');

  const resultados = await Promise.allSettled(
    destinatarios.map((j) => sendgrid.send({ to: j.email, ...reservaCancelada({ nombre: j.nombre, inicio, motivo }) }))
  );

  const fallidos = resultados.filter((r) => r.status === 'rejected');
  fallidos.forEach((r) => console.error('[sendgrid]', r.reason.message));
  return {
    enviados: resultados.filter((r) => r.status === 'fulfilled' && r.value.sent).length,
    fallidos: fallidos.length,
  };
}

module.exports = { avisarCancelacion };
