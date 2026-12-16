const express = require('express');
const config = require('./config');
const requestId = require('./middlewares/requestId');
const { metricsMiddleware, metricsHandler, routeBase } = require('./middlewares/metrics');
const { notFound, errorHandler } = require('./middlewares/errors');
const health = require('./routes/health');
const docs = require('./routes/docs');
const auth = require('./routes/v1/auth');
const jugadores = require('./routes/v1/jugadores');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', config.trustProxy);

app.use(requestId);
app.use(metricsMiddleware);
app.use(express.json());

app.use(health);
app.get('/metrics', metricsHandler);
app.use('/api/v1/docs', routeBase, docs);
app.use('/api/v1/auth', routeBase, auth);
app.use('/api/v1/jugadores', routeBase, jugadores);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
