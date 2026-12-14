const express = require('express');
const requestId = require('./middlewares/requestId');
const { notFound, errorHandler } = require('./middlewares/errors');
const health = require('./routes/health');
const v1 = require('./routes/v1');

const app = express();
app.disable('x-powered-by');

app.use(requestId);
app.use(express.json());

app.use(health);
app.use('/api/v1', v1);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
