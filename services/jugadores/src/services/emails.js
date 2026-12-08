const fecha = new Intl.DateTimeFormat('es-ES', {
  timeZone: 'Europe/Madrid',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
});

const MOTIVOS = {
  lluvia: 'Se espera lluvia en la pista, así que la hemos cancelado y la pista queda libre.',
  usuario: 'La ha cancelado uno de los jugadores.',
  eliminada: 'La reserva se ha eliminado.',
  pista_eliminada: 'El club ha retirado la pista.',
};

const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);

function reservaCancelada({ nombre, inicio, motivo }) {
  const cuando = fecha.format(new Date(inicio));
  const porque = MOTIVOS[motivo] ?? 'La reserva se ha cancelado.';
  return {
    subject: motivo === 'lluvia' ? `Reserva cancelada por lluvia · ${cuando}` : `Reserva cancelada · ${cuando}`,
    text: `Hola, ${nombre}:\n\nTu reserva del ${cuando} se ha cancelado. ${porque}\n\nPuedes reservar otra pista en PadelCloud.`,
    html: `<p>Hola, ${escapeHtml(nombre)}:</p><p>Tu reserva del <b>${cuando}</b> se ha cancelado. ${porque}</p><p>Puedes reservar otra pista en PadelCloud.</p>`,
  };
}

module.exports = { reservaCancelada };
