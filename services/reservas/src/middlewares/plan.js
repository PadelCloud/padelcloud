// Límites del plan que solo se leen (no se consumen), en las rutas:
//   limiteDelPlan(regla, { club, aplica }) → 403 PLAN_LIMIT_EXCEEDED si no se cumple;
//                                            503 (dependency: space) si SPACE no responde
// `club(req)`: el club cuyo plan se aplica (el de la pista, nunca el del jugador);
// `aplica(req)`: si hay que comprobarlo en esta petición.
const space = require('../clients/space');
const { AppError } = require('../errors/AppError');
const { llamarA, noDisponible } = require('../errors/dependencias');
const { limites, cambiaLaHora } = require('../policies/plan');
const { ESTADOS } = require('../models/Reserva');

const siempre = () => true;

const limiteDelPlan = (regla, { club, aplica = siempre }) => async (req, res, next) => {
  if (!aplica(req)) return next();
  const valor = await llamarA('space', () => space.limite(String(club(req)), regla.limite));
  if (typeof valor !== 'number') throw noDisponible('space'); // contrato sin ese límite
  if (!regla.cumple(req.datos, valor)) {
    throw new AppError(403, 'PLAN_LIMIT_EXCEEDED', regla.mensaje(valor), [{ field: regla.limite, message: String(valor) }]);
  }
  return next();
};

// POST /reservas, después de cargarPista.
const antelacionAlCrear = limiteDelPlan(limites.antelacion, { club: (req) => req.pista.clubId });

// PUT /reservas/:id: solo si sigue confirmada y cambia la hora.
const antelacionAlCambiarHora = limiteDelPlan(limites.antelacion, {
  club: (req) => req.reserva.clubId,
  aplica: (req) => req.datos.estado === ESTADOS.CONFIRMADA && cambiaLaHora(req.reserva, req.datos),
});

module.exports = { limiteDelPlan, antelacionAlCrear, antelacionAlCambiarHora };
