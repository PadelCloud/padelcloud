const { randomUUID } = require('node:crypto');

const GATEWAY_URL = process.env.GATEWAY_URL || 'http://localhost:8080';
const PASSWORD = 'padelcloud-2026';

// Petición a través del gateway, como la haría el frontend.
async function api(method, path, { token, body } = {}) {
  const res = await fetch(`${GATEWAY_URL}${path}`, {
    method,
    headers: {
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(body && { 'Content-Type': 'application/json' }),
    },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null };
}

// Como api(), pero falla si el estado no es el esperado: para preparar los escenarios.
async function expectApi(status, method, path, options) {
  const res = await api(method, path, options);
  if (res.status !== status) {
    throw new Error(`${method} ${path}: se esperaba ${status} y ha llegado ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.body;
}

// Cuenta nueva con su token. El email es único para poder repetir los tests sin vaciar la base de datos.
async function registrar(datos) {
  const cuenta = { email: `${randomUUID()}@example.com`, password: PASSWORD, ...datos };
  const perfil = await expectApi(201, 'POST', '/api/v1/jugadores', { body: cuenta });
  const { token } = await expectApi(200, 'POST', '/api/v1/auth/login', { body: { email: cuenta.email, password: cuenta.password } });
  return { ...perfil, token };
}

const registrarJugador = () => registrar({ nombre: 'Ana López', nivel: 3.5, ciudad: 'Sevilla' });
const registrarAdmin = () => registrar({ nombre: 'Luis Pérez', rol: 'admin_club' });

module.exports = { api, expectApi, registrarJugador, registrarAdmin, PASSWORD };
