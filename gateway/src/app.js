const express = require('express');
const config = require('./config');
const requestId = require('./middlewares/requestId');
const { metricsMiddleware, metricsHandler } = require('./middlewares/metrics');
const { auth } = require('./middlewares/auth');
const throttle = require('./middlewares/throttle');
const { notFound, errorHandler } = require('./middlewares/errors');
const health = require('./routes/health');
const docs = require('./routes/docs');
const { mountProxies } = require('./proxy');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', config.trustProxy);

app.use(requestId);
app.use(metricsMiddleware);

app.use(health);
app.get('/metrics', metricsHandler);

app.use(auth);
app.use(throttle);
mountProxies(app);
app.use('/api/v1/docs', docs);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
