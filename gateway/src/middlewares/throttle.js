const { rateLimit, ipKeyGenerator } = require('express-rate-limit');

// Throttling fijo inicial del gateway (comunicacion.md §6): 120/min por sub o IP.
// Cuando P2 publique infra/pricing/, los admin_club pasarán al límite peticionesMinuto
// del plan de su club en SPACE (clave clubId).
const limiter = rateLimit({
  windowMs: 60_000,
  limit: 120,
  standardHeaders: 'draft-6',
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.sub || ipKeyGenerator(req.ip),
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
