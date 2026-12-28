// Decide si la previsión obliga a cancelar una reserva al aire libre (customer agreement §7).
const { openWeather, OpenWeatherError } = require('../clients/openWeather');

const UMBRAL_LLUVIA = 0.7;
const TRAMO_MS = 3 * 60 * 60 * 1000;

// OpenWeather da la lluvia «de las últimas 3 horas», así que cada tramo se toma como las
// 3 horas que acaban en `hora`. Cuentan todos los que coinciden con la reserva.
const coincide = (inicio, fin) => ({ hora }) => hora > inicio && hora - TRAMO_MS < fin;

const probabilidadMaxima = (tramos) => Math.max(0, ...tramos.map((t) => t.probabilidad));

// true solo si hay previsión y llega al umbral. Si OpenWeather falla o la reserva queda fuera
// de la previsión, false: sin datos no se cancela nada.
async function vaALlover({ geo, inicio, fin }) {
  try {
    const tramos = await openWeather.prevision(geo);
    return probabilidadMaxima(tramos.filter(coincide(inicio, fin))) >= UMBRAL_LLUVIA;
  } catch (err) {
    if (!(err instanceof OpenWeatherError)) throw err;
    console.error(`Sin previsión de lluvia: ${err.message}`);
    return false;
  }
}

module.exports = { vaALlover, UMBRAL_LLUVIA };
