const { crearServidor, toEvent } = require('../../src/local');

// Plan B: el adaptador HTTP convierte la petición en un evento de Function URL y llama al mismo handler.
describe('Adaptador local (plan B)', () => {
  let server;
  let baseUrl;

  beforeAll(async () => {
    server = crearServidor();
    await new Promise((resolve) => server.listen(0, resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  afterAll(() => new Promise((resolve) => server.close(resolve)));

  test('POST /elo sin x-api-key pasa por el handler → 401 con el formato de error', async () => {
    const res = await fetch(`${baseUrl}/elo`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-request-id': 'req-local' },
      body: '{}',
    });
    expect(res.status).toBe(401);
    expect(res.headers.get('x-request-id')).toBe('req-local');
    expect(await res.json()).toMatchObject({ error: 'UNAUTHORIZED', requestId: 'req-local' });
  });

  test('ruta desconocida → 404', async () => {
    const res = await fetch(`${baseUrl}/nada`);
    expect(res.status).toBe(404);
  });

  test('toEvent arma el evento 2.0 con método, ruta, query y cuerpo', () => {
    const req = { url: '/ranking?ciudad=Sevilla&limit=2', method: 'GET', headers: { 'x-api-key': 'k' } };
    expect(toEvent(req, Buffer.from('hola'))).toMatchObject({
      version: '2.0',
      rawPath: '/ranking',
      rawQueryString: 'ciudad=Sevilla&limit=2',
      queryStringParameters: { ciudad: 'Sevilla', limit: '2' },
      headers: { 'x-api-key': 'k' },
      body: 'hola',
      isBase64Encoded: false,
      requestContext: { http: { method: 'GET', path: '/ranking' } },
    });
  });
});
