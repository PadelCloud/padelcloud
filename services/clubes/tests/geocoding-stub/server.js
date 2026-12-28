// Nominatim de mentira para los tests contra contenedores: responde siempre lo mismo y no gasta
// búsquedas del servicio público. Solo conoce direcciones.json; cualquier otra dirección no existe.
const { createServer } = require('node:http');
const direcciones = Object.values(require('./direcciones.json'));

const PORT = 8088;

// Mismo formato que Nominatim: una lista, vacía si no encuentra nada, con lat y lon como texto.
function search(q) {
  const found = direcciones.find(({ direccion }) => direccion === q);
  if (!found) return { status: 200, body: [] };
  if (found.status) return { status: found.status, body: { error: 'Servicio no disponible' } };
  return { status: 200, body: [{ lat: String(found.lat), lon: String(found.lng), display_name: found.direccion }] };
}

const server = createServer((req, res) => {
  const { searchParams } = new URL(req.url, 'http://localhost');
  const { status, body } = search(searchParams.get('q'));
  res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
});

server.listen(PORT, () => console.info(`geocoding-stub escuchando en el puerto ${PORT}`));
process.once('SIGTERM', () => server.close(() => process.exit(0)));
