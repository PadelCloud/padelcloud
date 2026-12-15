// Comprueban el plan del club de la ruta (/clubes/:id/...) con nuestro cliente de SPACE.
// Si SPACE no responde, el cliente lanza 503 y la operación no se ejecuta: no se regala el plan.
const space = require('../clients/space');
const AppError = require('../errors/AppError');

const clubOf = (req) => req.params.id;

const featureNotInPlan = (name) =>
  new AppError(403, 'FEATURE_NOT_IN_PLAN', 'El plan del club no incluye esta funcionalidad', [
    { field: name, message: 'No está incluido en el plan del club' },
  ]);

// El frontend usa details para proponer un plan mejor (README de pricing §6).
const limitExceeded = (name, used, max) =>
  new AppError(403, 'PLAN_LIMIT_EXCEEDED', 'El club ha llegado al límite de su plan', [
    { field: name, message: `${used}/${max}` },
  ]);

function requireFeature(feature) {
  return async (req, res, next) => {
    const { allowed } = await space.evaluateFeature(clubOf(req), feature, { requestId: req.id });
    if (!allowed) throw featureNotInPlan(feature);
    next();
  };
}

// countCurrentUsage(req) cuenta lo que ya tiene el club (pistas, fotos), que SPACE no sabe.
// Un límite a 0 significa que el plan no incluye la funcionalidad (README de pricing §6).
function requireLimit(limit, countCurrentUsage) {
  return async (req, res, next) => {
    const { limit: max } = await space.getLimit(clubOf(req), limit, { requestId: req.id });
    if (max === 0) throw featureNotInPlan(limit);
    const used = await countCurrentUsage(req);
    if (used >= max) throw limitExceeded(limit, used, max);
    next();
  };
}

module.exports = { requireFeature, requireLimit };
