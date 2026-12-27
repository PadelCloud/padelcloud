const http = require('node:http');
const { randomUUID } = require('node:crypto');
const config = require('./config');
const { handler } = require('./handler');

/**
 * Plan B (PLAN.md, T30): servir la Lambda desde un contenedor si AWS Lambda no está disponible. También es lo que
 * arranca en el compose y en los tests out-of-process. No tiene lógica: convierte la petición HTTP en el evento de
 * Function URL (payload 2.0) y llama al mismo `handler`.
 */
function toEvent(req, body) {
  const url = new URL(req.url, 'http://localhost');
  return {
    version: '2.0',
    rawPath: url.pathname,
    rawQueryString: url.search.slice(1),
    queryStringParameters: Object.fromEntries(url.searchParams),
    headers: req.headers,
    body: body.toString('utf8'),
    isBase64Encoded: false,
    requestContext: { http: { method: req.method, path: url.pathname }, requestId: randomUUID() },
  };
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

function crearServidor() {
  return http.createServer(async (req, res) => {
    const { statusCode, headers, body } = await handler(toEvent(req, await readBody(req)));
    res.writeHead(statusCode, headers).end(body);
  });
}

if (require.main === module) {
  crearServidor().listen(config.port, () => console.log(`Ranking (adaptador local) en el puerto ${config.port}`));
}

module.exports = { crearServidor, toEvent };
