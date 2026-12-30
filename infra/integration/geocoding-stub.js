// Nominatim de mentira: cualquier dirección está en Sevilla.
const { createServer } = require('node:http');

createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify([{ lat: '37.3861', lon: '-5.9723' }]));
}).listen(8088);
