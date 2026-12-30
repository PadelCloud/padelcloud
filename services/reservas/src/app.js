// Crea la app Express SIN listen: los tests la importan y la prueban en memoria.
const express = require('express');
const { requestId } = require('./middlewares/requestId');
const { metricsMiddleware, metricsHandler, guardarPrefijo } = require('./middlewares/metrics');
const { notFound, errorHandler } = require('./middlewares/errorHandler');
const { authenticate } = require('./middlewares/auth');
const healthRouter = require('./routes/health');
const reservasRouter = require('./routes/v1/reservas');
const docsRouter = require('./routes/docs');

function createApp() {
  const app = express();
  app.disable('x-powered-by');

  // 1. Middlewares que se aplican a todas las peticiones.
  app.use(requestId);
  app.use(metricsMiddleware);
  app.use(express.json());

  // 2. Rutas. /health, /metrics y la documentación son públicas; todo lo de reservas exige token.
  app.use('/health', healthRouter);
  app.get('/metrics', metricsHandler);
  app.use('/api/v1/docs', docsRouter);
  app.use('/api/v1/reservas', guardarPrefijo, authenticate, reservasRouter);

  // 3. Si nadie ha respondido: 404. Y al final, el manejador de errores.
  app.use(notFound);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp };
