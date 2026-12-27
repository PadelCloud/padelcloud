const request = require('supertest');
const app = require('../../src/app');

describe('Documentación de la API', () => {
  test('GET /api/v1/docs/ sirve Swagger UI', async () => {
    const res = await request(app).get('/api/v1/docs/');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.text).toMatch(/swagger-ui/i);
  });

  test('GET /api/v1/docs/openapi.json devuelve la especificación en JSON para el gateway', async () => {
    const res = await request(app).get('/api/v1/docs/openapi.json');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      openapi: expect.stringMatching(/^3\./),
      info: { title: expect.stringMatching(/Clubes/) },
      servers: [{ url: '/' }],
    });
    expect(res.body.paths).toHaveProperty(['/health', 'get']);
    expect(res.body.components.schemas).toHaveProperty('Error');
  });

  test('documenta el CRUD de clubes con sus esquemas', async () => {
    const { body } = await request(app).get('/api/v1/docs/openapi.json');

    expect(Object.keys(body.paths['/api/v1/clubes'])).toEqual(expect.arrayContaining(['post']));
    expect(Object.keys(body.paths['/api/v1/clubes/{id}'])).toEqual(expect.arrayContaining(['get', 'put', 'delete']));
    expect(body.components.schemas).toHaveProperty('Club');
    expect(body.components.schemas).toHaveProperty('ClubInput');
  });

  test('documenta GET /metrics como ruta pública en el formato de texto de Prometheus', async () => {
    const { body } = await request(app).get('/api/v1/docs/openapi.json');

    const metrics = body.paths['/metrics'].get;
    expect(metrics.security).toEqual([]);
    expect(metrics.responses['200'].content).toHaveProperty(['text/plain']);
  });
});
