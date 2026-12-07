const { rateLimit, ipKeyGenerator } = require('express-rate-limit');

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
