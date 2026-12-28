const http = require('node:http');

function startMockBackend({ hang = false, delayMs = 0 } = {}) {
  const requests = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const record = {
        method: req.method,
        url: req.url,
        authorization: req.headers.authorization ?? null,
        requestId: req.headers['x-request-id'] ?? null,
        forwardedFor: req.headers['x-forwarded-for'] ?? null,
        body: Buffer.concat(chunks).toString() || null,
      };
      requests.push(record);
      if (hang) return;
      setTimeout(() => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(record));
      }, delayMs);
    });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () =>
      resolve({
        url: `http://127.0.0.1:${server.address().port}`,
        requests,
        close: async () => {
          server.closeAllConnections();
          await new Promise((r) => server.close(r));
        },
      })
    );
  });
}

module.exports = { startMockBackend };
