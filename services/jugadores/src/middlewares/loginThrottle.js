const { rateLimit, MemoryStore } = require('express-rate-limit');

const store = new MemoryStore();

const loginThrottle = rateLimit({
  windowMs: 60_000,
  limit: 5,
  standardHeaders: 'draft-6',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  store,
  handler: (req, res) => {
    const retryAfter = Number(res.getHeader('Retry-After')) || 60;
    res.status(429).json({
      error: 'TOO_MANY_REQUESTS',
      message: `Demasiados intentos de inicio de sesión, vuelve a intentarlo en ${retryAfter} s`,
      requestId: req.id,
    });
  },
});

module.exports = { loginThrottle, store };
