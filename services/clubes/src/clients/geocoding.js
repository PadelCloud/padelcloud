// Dirección → coordenadas. De momento es un stub que devuelve el centro de Sevilla: el cliente
// real de Google Maps Geocoding (caché, rate limit y circuit breaker) llega con A5 (#22) y
// mantiene esta firma.
const CENTRO_SEVILLA = { lat: 37.3891, lng: -5.9845 };

async function geocode(_direccion, _options = {}) {
  return { ...CENTRO_SEVILLA };
}

module.exports = { geocode };
