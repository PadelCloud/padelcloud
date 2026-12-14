const { generateKeyPairSync } = require('node:crypto');
const express = require('express');
const request = require('supertest');
const requestId = require('../../src/middlewares/requestId');
const { errorHandler } = require('../../src/middlewares/errors');
const { authenticate, requireRol } = require('../../src/middlewares/auth');
const { firmar, tokenJugador, tokenAdmin, newId } = require('../helpers/tokens');

// App mínima con el middleware y el manejador de errores reales: así se prueba igual que lo usarán las rutas.
const app = express();
app.use(requestId);
app.get('/protegida', authenticate, (req, res) => res.json(req.user));
app.get('/solo-admin', authenticate, requireRol('admin_club'), (req, res) => res.json(req.user));
app.use(errorHandler);

const conToken = (ruta, token) => request(app).get(ruta).set('Authorization', `Bearer ${token}`);

const otraClavePrivada = () =>
  generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' });

describe('authenticate · token válido', () => {
  test('un jugador pasa y queda en req.user sin clubId', async () => {
    const id = newId();

    const res = await conToken('/protegida', tokenJugador(id));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id, rol: 'jugador', clubId: null, nombre: 'Ana López' });
  });

  test('un admin_club pasa con su clubId', async () => {
    const clubId = newId();

    const res = await conToken('/protegida', tokenAdmin(clubId));

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ rol: 'admin_club', clubId });
  });

  test('un admin_club que aún no tiene club pasa con clubId null', async () => {
    const res = await conToken('/protegida', firmar({ sub: newId(), rol: 'admin_club', nombre: 'Sin club' }));

    expect(res.status).toBe(200);
    expect(res.body.clubId).toBeNull();
  });

  test('acepta el esquema bearer en minúsculas', async () => {
    const res = await request(app).get('/protegida').set('Authorization', `bearer ${tokenJugador()}`);

    expect(res.status).toBe(200);
  });

  test('un clubId en el token de un jugador se ignora', async () => {
    const res = await conToken('/protegida', firmar({ sub: newId(), rol: 'jugador', clubId: newId() }));

    expect(res.status).toBe(200);
    expect(res.body.clubId).toBeNull();
  });
});

describe('authenticate · 401 UNAUTHORIZED', () => {
  test('sin cabecera Authorization', async () => {
    const res = await request(app).get('/protegida').set('X-Request-Id', 'req-sin-token');

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'UNAUTHORIZED', message: 'Falta el token de acceso', requestId: 'req-sin-token' });
  });

  test('con un esquema que no es Bearer', async () => {
    const res = await request(app).get('/protegida').set('Authorization', `Basic ${tokenJugador()}`);

    expect(res.status).toBe(401);
    expect(res.body.error).toBe('UNAUTHORIZED');
  });

  test('con un token caducado', async () => {
    const res = await conToken('/protegida', firmar({ sub: newId(), rol: 'jugador' }, { expiresIn: -10 }));

    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ error: 'UNAUTHORIZED', message: 'El token ha caducado' });
  });

  test('con un token firmado con otra clave', async () => {
    const res = await conToken('/protegida', firmar({ sub: newId(), rol: 'jugador' }, { key: otraClavePrivada() }));

    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ error: 'UNAUTHORIZED', message: 'El token no es válido' });
  });

  test('con otro emisor', async () => {
    const res = await conToken('/protegida', firmar({ sub: newId(), rol: 'jugador' }, { issuer: 'otro-servicio' }));

    expect(res.status).toBe(401);
  });

  test('con un token HS256 firmado con la clave pública (confusión de algoritmo)', async () => {
    const token = firmar({ sub: newId(), rol: 'jugador' }, { algorithm: 'HS256', key: process.env.JWT_PUBLIC_KEY });

    const res = await conToken('/protegida', token);

    expect(res.status).toBe(401);
  });

  test('con un token que no es un JWT', async () => {
    const res = await conToken('/protegida', 'esto-no-es-un-jwt');

    expect(res.status).toBe(401);
  });

  test('con un rol que no existe', async () => {
    const res = await conToken('/protegida', firmar({ sub: newId(), rol: 'superadmin' }));

    expect(res.status).toBe(401);
  });

  test('con un sub que no es un id válido', async () => {
    const res = await conToken('/protegida', firmar({ sub: 'ana', rol: 'jugador' }));

    expect(res.status).toBe(401);
  });
});

describe('requireRol', () => {
  test('deja pasar al rol permitido', async () => {
    const res = await conToken('/solo-admin', tokenAdmin());

    expect(res.status).toBe(200);
  });

  test('un rol no permitido recibe 403 FORBIDDEN', async () => {
    const res = await conToken('/solo-admin', tokenJugador());

    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ error: 'FORBIDDEN' });
  });

  test('sin token sigue siendo 401, no 403', async () => {
    const res = await request(app).get('/solo-admin');

    expect(res.status).toBe(401);
  });
});
