// La documentación se sirve sin token y describe todas las rutas del servicio.
const request = require('supertest');
const { createApp } = require('../../src/app');
const reservasRouter = require('../../src/routes/v1/reservas');

const app = createApp();
const BASE = '/api/v1/reservas';

// "/:id/jugadores/:jugadorId" → "/api/v1/reservas/{id}/jugadores/{jugadorId}"
const comoOpenApi = (ruta) => `${BASE}${ruta === '/' ? '' : ruta.replace(/:(\w+)/g, '{$1}')}`;
const rutasDelRouter = () => reservasRouter.stack
  .filter((capa) => capa.route)
  .flatMap(({ route }) => Object.keys(route.methods).map((metodo) => `${metodo} ${comoOpenApi(route.path)}`));

describe('Documentación de la API', () => {
  let spec;
  beforeAll(async () => {
    spec = (await request(app).get('/api/v1/docs/openapi.json')).body;
  });

  it('sirve la especificación en JSON sin token', async () => {
    const res = await request(app).get('/api/v1/docs/openapi.json');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ openapi: '3.0.3', info: { title: 'PadelCloud · Reservas' }, servers: [{ url: '/' }] });
  });

  it('sirve Swagger UI sin token', async () => {
    const res = await request(app).get('/api/v1/docs/');

    expect(res.status).toBe(200);
    expect(res.text).toMatch(/swagger-ui/i);
  });

  it('documenta todas las rutas del servicio, y solo esas', () => {
    const documentadas = Object.entries(spec.paths).flatMap(([ruta, ops]) =>
      Object.keys(ops).filter((k) => k !== 'parameters').map((metodo) => `${metodo} ${ruta}`));

    expect(documentadas.sort()).toEqual(rutasDelRouter().sort());
  });

  it('cada operación documenta el 401 y sus referencias existen', () => {
    const ops = Object.values(spec.paths).flatMap((ops) => Object.entries(ops).filter(([k]) => k !== 'parameters'));
    ops.forEach(([, op]) => expect(op.responses).toHaveProperty('401'));

    const refs = JSON.stringify(spec).match(/#\/components\/[^"]+/g);
    refs.forEach((ref) => {
      const destino = ref.slice(2).split('/').reduce((nodo, clave) => nodo?.[clave], spec);
      expect({ ref, existe: destino !== undefined }).toEqual({ ref, existe: true });
    });
  });
});
