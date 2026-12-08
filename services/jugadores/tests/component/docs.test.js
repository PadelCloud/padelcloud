const request = require('supertest');
const app = require('../../src/app');

const IMPLEMENTED = [
  ['post', '/api/v1/auth/login'],
  ['post', '/api/v1/auth/refresh'],
  ['post', '/api/v1/jugadores'],
  ['get', '/api/v1/jugadores'],
  ['get', '/api/v1/jugadores/{id}'],
  ['put', '/api/v1/jugadores/{id}'],
  ['delete', '/api/v1/jugadores/{id}'],
];

describe('GET /api/v1/docs', () => {
  test('sirve Swagger UI', async () => {
    const res = await request(app).get('/api/v1/docs/');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.text).toContain('swagger-ui');
  });

  test('sirve la especificación en JSON', async () => {
    const res = await request(app).get('/api/v1/docs/openapi.json');
    expect(res.status).toBe(200);
    expect(res.body.openapi).toMatch(/^3\./);
  });

  test('documenta todos los endpoints implementados y ninguno más', async () => {
    const { body } = await request(app).get('/api/v1/docs/openapi.json');
    const documented = Object.entries(body.paths).flatMap(([path, item]) =>
      Object.keys(item)
        .filter((key) => key !== 'parameters')
        .map((method) => [method, path])
    );
    expect(documented.sort()).toEqual([...IMPLEMENTED].sort());
  });
});
