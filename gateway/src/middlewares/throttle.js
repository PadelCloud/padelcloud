const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const { space } = require('../clients/space');

const DEFAULT_LIMIT = 120;
// Si SPACE no responde, el límite del plan más bajo (Básico): no se regala el plan y el panel del club sigue funcionando.
const FALLBACK_PLAN_LIMIT = 60;

// Las peticiones de un admin_club cuentan para su club, con el límite de su plan (comunicacion.md §6).
const clubOf = (req) => (req.user?.rol === 'admin_club' && req.user.clubId ? String(req.user.clubId) : null);

async function limitFor(req) {
  const clubId = clubOf(req);
  if (!clubId) return DEFAULT_LIMIT;
  if (!space.enabled) return FALLBACK_PLAN_LIMIT;
  try {
    return await space.peticionesMinuto(clubId);
  } catch (err) {
    if (err.code !== 'EOPENBREAKER') console.warn(`[${req.id}] [space] límite del club ${clubId} no disponible:`, err.message);
    return FALLBACK_PLAN_LIMIT;
  }
}

function keyFor(req) {
  const clubId = clubOf(req);
  if (clubId) return `club:${clubId}`;
  return req.user?.sub || ipKeyGenerator(req.ip);
}

const limiter = rateLimit({
  windowMs: 60_000,
  limit: limitFor,
  standardHeaders: 'draft-6',
  legacyHeaders: false,
  keyGenerator: keyFor,
  handler: (req, res) => {
    const retryAfter = Number(res.getHeader('Retry-After')) || 60;
    res.status(429).json({
      error: 'TOO_MANY_REQUESTS',
      message: `Demasiadas peticiones, vuelve a intentarlo en ${retryAfter} s`,
      requestId: req.id,
    });
  },
});

module.exports = limiter;
