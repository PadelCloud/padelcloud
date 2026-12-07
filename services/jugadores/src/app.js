const express = require('express');
const requestId = require('./middlewares/requestId');
const { metricsMiddleware, metricsHandler } = require('./middlewares/metrics');
const { notFound, errorHandler } = require('./middlewares/errors');
const health = require('./routes/health');

const app = express();
app.disable('x-powered-by');

app.use(requestId);
app.use(metricsMiddleware);
app.use(express.json());

app.use(health);
app.get('/metrics', metricsHandler);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
