const { createProxyMiddleware } = require('http-proxy-middleware');
const config = require('./config');

function errorBody(service, req) {
  return {
    error: 'SERVICE_UNAVAILABLE',
    message: `El servicio ${service} no está disponible, inténtalo más tarde`,
    details: [{ field: 'dependency', message: service }],
    requestId: req.id,
  };
}

function matches(prefixes, path) {
  return prefixes.some((p) => path === p || path.startsWith(`${p}/`));
}

function mountProxies(app) {
  for (const service of config.services) {
    // Sin URL configurada el servicio aún no está desplegado: 503 con la dependencia.
    const handler = service.url
      ? createProxyMiddleware({
          target: service.url,
          pathFilter: (pathname) => matches(service.prefixes, pathname),
          changeOrigin: true,
          proxyTimeout: service.timeout,
          on: {
            proxyReq: (proxyReq, req) => proxyReq.setHeader('x-request-id', req.id),
            error: (err, req, res) => {
              if (!res || res.headersSent) return;
              res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
              res.end(JSON.stringify(errorBody(service.name, req)));
            },
          },
        })
      : (req, res, next) =>
          matches(service.prefixes, req.path) ? res.status(503).json(errorBody(service.name, req)) : next();
    app.use(handler);
  }
}

module.exports = { mountProxies };
