// Job de lluvia: cancela las reservas de las próximas 24 h en pistas exteriores si el plan del
// club lo incluye y la probabilidad de lluvia llega al 70 % (customer agreement §7).
const cron = require('node-cron');
const client = require('prom-client');
const { register, iniciarSeries } = require('../middlewares/metrics');
const { Reserva, ESTADOS } = require('../models/Reserva');
const pistasMV = require('../services/pistasMV');
const space = require('../clients/space');
const { vaALlover } = require('../services/lluvia');
const { cancelar, reintentarAvisos, MOTIVOS } = require('../services/cancelaciones');

const VENTANA_MS = 24 * 60 * 60 * 1000;
const RESULTADOS = Object.freeze({ CANCELADA: 'cancelada', MANTENIDA: 'mantenida', ERROR: 'error' });

const revisadas = new client.Counter({
  name: 'lluvia_reservas_revisadas_total',
  help: 'Reservas revisadas por el job de lluvia, por resultado (cancelada, mantenida, error)',
  labelNames: ['resultado'],
  registers: [register],
});
iniciarSeries(revisadas, { resultado: Object.values(RESULTADOS) });
const ultimaPasada = new client.Gauge({
  name: 'lluvia_job_ultima_pasada_timestamp_seconds',
  help: 'Cuándo terminó la última pasada del job de lluvia (0: ninguna desde el arranque)',
  registers: [register],
});

// Cada pista y cada plan se consultan una sola vez por pasada, también si la consulta falla.
function unaVez(consultar) {
  const respuestas = new Map();
  return (...args) => {
    const clave = args.join('/');
    if (!respuestas.has(clave)) respuestas.set(clave, consultar(...args));
    return respuestas.get(clave);
  };
}

function crearRevision() {
  const pistaDe = unaVez(pistasMV.obtener);
  const planConLluvia = unaVez(space.tieneCancelacionLluvia);

  // De lo más barato a lo más caro: OpenWeather solo se consulta si hace falta.
  return async function hayQueCancelar({ clubId, pistaId, inicio, fin }) {
    const pista = await pistaDe(String(clubId), String(pistaId));
    if (!pista?.exterior || pista.geo?.lat == null || pista.geo?.lng == null) return false;
    if (!(await planConLluvia(String(clubId)))) return false;
    return vaALlover({ geo: pista.geo, inicio, fin });
  };
}

// Si falla (Clubes o SPACE caídos), la reserva no se cancela: la próxima pasada la vuelve a mirar.
async function revisar(reserva, hayQueCancelar) {
  try {
    const cancelada = (await hayQueCancelar(reserva)) && (await cancelar(reserva, MOTIVOS.LLUVIA));
    return cancelada ? RESULTADOS.CANCELADA : RESULTADOS.MANTENIDA;
  } catch (err) {
    console.error(`[lluvia] reserva ${reserva.id} sin revisar: ${err.message}`);
    return RESULTADOS.ERROR;
  }
}

// Devuelve cuántas ha cancelado.
async function revisarReservas() {
  await reintentarAvisos();
  const ahora = new Date();
  const reservas = await Reserva.find({
    estado: ESTADOS.CONFIRMADA,
    inicio: { $gt: ahora, $lte: new Date(ahora.getTime() + VENTANA_MS) },
  }).sort({ inicio: 1 });

  const hayQueCancelar = crearRevision();
  let canceladas = 0;
  for (const reserva of reservas) {
    const resultado = await revisar(reserva, hayQueCancelar);
    revisadas.inc({ resultado });
    if (resultado === RESULTADOS.CANCELADA) canceladas++;
  }
  ultimaPasada.setToCurrentTime();
  console.log(`[lluvia] ${reservas.length} reservas revisadas, ${canceladas} canceladas`);
  return canceladas;
}

// noOverlap: si una pasada tarda más que el intervalo, la siguiente se salta.
function iniciar(expresion) {
  const pasada = () => revisarReservas().catch((err) => console.error(`[lluvia] ha fallado: ${err.message}`));
  return cron.schedule(expresion, pasada, { noOverlap: true, timezone: 'Etc/UTC' });
}

module.exports = { iniciar, revisarReservas };
