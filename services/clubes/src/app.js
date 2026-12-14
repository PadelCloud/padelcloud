const express = require('express');
const requestId = require('./middlewares/requestId');
const { notFound, errorHandler } = require('./middlewares/errors');

const app = express();
app.disable('x-powered-by');

app.use(requestId);
app.use(express.json());

app.use(notFound);
app.use(errorHandler);

module.exports = app;
