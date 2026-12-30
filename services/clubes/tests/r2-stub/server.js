// R2 de mentira para los tests contra contenedores. La baja de un club lista sus fotos y las borra
// (B8): aquí ningún club tiene fotos y todo borrado sale bien. No comprueba la firma de las peticiones.
const { createServer } = require('node:http');

const PORT = 9000;
const XML = { 'Content-Type': 'application/xml' };

// ListObjectsV2 (GET /<bucket>?list-type=2&prefix=...): una lista vacía.
const emptyList = (prefix) =>
  `<?xml version="1.0" encoding="UTF-8"?><ListBucketResult><Prefix>${prefix}</Prefix><KeyCount>0</KeyCount><IsTruncated>false</IsTruncated></ListBucketResult>`;

function respond(req, res) {
  const { searchParams } = new URL(req.url, 'http://localhost');
  if (req.method === 'GET' && searchParams.get('list-type') === '2') return res.writeHead(200, XML).end(emptyList(searchParams.get('prefix') ?? ''));
  if (req.method === 'POST' && searchParams.has('delete')) return res.writeHead(200, XML).end('<DeleteResult></DeleteResult>');
  if (req.method === 'DELETE') return res.writeHead(204).end();
  return res.writeHead(200).end();
}

// Se lee el cuerpo entero antes de responder, para no cortar al cliente a mitad de envío.
const server = createServer((req, res) => {
  req.resume();
  req.on('end', () => respond(req, res));
});

server.listen(PORT, () => console.info(`r2-stub escuchando en el puerto ${PORT}`));
process.once('SIGTERM', () => server.close(() => process.exit(0)));
