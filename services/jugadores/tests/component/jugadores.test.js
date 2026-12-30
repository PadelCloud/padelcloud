const request = require('supertest');
const app = require('../../src/app');
const Jugador = require('../../src/models/jugador');
const { signToken } = require('../../src/services/token');
const { verifyPassword } = require('../../src/services/password');
const { quitarClub } = require('../../src/services/jugadores');
const { connectDb, disconnectDb, DB_TIMEOUT } = require('../helpers/db');

const BASE = '/api/v1/jugadores';
const UNKNOWN_ID = '6751a0c2e4b0a1b2c3d4e5f6';

const datos = (overrides = {}) => ({
  nombre: 'Ana López',
  email: 'ana@example.com',
  password: 'secreta123',
  nivel: 3.5,
  ciudad: 'Sevilla',
  ...overrides,
});

const bearer = (jugador) => ({ Authorization: `Bearer ${signToken(jugador)}` });

async function registrar(overrides) {
  const res = await request(app).post(BASE).send(datos(overrides));
  expect(res.status).toBe(201);
  return { ...res.body, auth: bearer(res.body) };
}

const fields = (res) => res.body.details.map((d) => d.field).sort();

beforeAll(async () => {
  await connectDb();
  await Jugador.init();
}, DB_TIMEOUT);
afterAll(disconnectDb);
afterEach(() => Jugador.deleteMany({}));

describe('POST /api/v1/jugadores', () => {
  test('registra sin token: 201, Location y el jugador sin la contraseña', async () => {
    const res = await request(app).post(BASE).send(datos({ email: '  Ana@Example.COM ' }));

    expect(res.status).toBe(201);
    expect(res.headers.location).toBe(`${BASE}/${res.body.id}`);
    expect(res.body).toMatchObject({
      nombre: 'Ana López',
      email: 'ana@example.com',
      nivel: 3.5,
      elo: 1500,
      posicion: 'indiferente',
      ciudad: 'Sevilla',
      disponibilidad: [],
      rol: 'jugador',
      clubId: null,
    });
    expect(res.body.id).toMatch(/^[0-9a-f]{24}$/);
    expect(res.body.creadoEn).toMatch(/Z$/);
    expect(res.body).not.toHaveProperty('_id');
    expect(res.body).not.toHaveProperty('password');
    expect(res.body).not.toHaveProperty('passwordHash');
  });

  test('guarda la contraseña con hash y no en claro', async () => {
    const { id } = await registrar();
    const { passwordHash } = await Jugador.findById(id).select('+passwordHash');

    expect(passwordHash).not.toContain('secreta123');
    await expect(verifyPassword('secreta123', passwordHash)).resolves.toBe(true);
    await expect(verifyPassword('otra-clave', passwordHash)).resolves.toBe(false);
  });

  test('ignora los campos que calcula el servidor (id, elo, clubId)', async () => {
    const res = await request(app)
      .post(BASE)
      .send(datos({ id: UNKNOWN_ID, _id: UNKNOWN_ID, elo: 3000, clubId: UNKNOWN_ID }));

    expect(res.status).toBe(201);
    expect(res.body.id).not.toBe(UNKNOWN_ID);
    expect(res.body).toMatchObject({ elo: 1500, clubId: null });
  });

  test('registra un admin_club, todavía sin club, solo con nombre, email y contraseña', async () => {
    const res = await request(app)
      .post(BASE)
      .send({ rol: 'admin_club', nombre: 'Gestor', email: 'gestor@example.com', password: 'secreta123' });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      nombre: 'Gestor',
      email: 'gestor@example.com',
      rol: 'admin_club',
      clubId: null,
      creadoEn: expect.any(String),
      actualizadoEn: expect.any(String),
    });
  });

  test('ignora los datos de juego (nivel, ciudad, posición, disponibilidad) de un admin_club', async () => {
    const disponibilidad = [{ dias: [1], apertura: '18:00', cierre: '20:00' }];
    const res = await request(app)
      .post(BASE)
      .send(datos({ rol: 'admin_club', nivel: 99, posicion: 'drive', disponibilidad }));

    expect(res.status).toBe(201);
    for (const field of ['nivel', 'elo', 'ciudad', 'posicion', 'disponibilidad']) expect(res.body).not.toHaveProperty(field);
  });

  test('guarda la disponibilidad por franjas', async () => {
    const disponibilidad = [{ dias: [1, 3, 5], apertura: '18:00', cierre: '21:30' }];
    const res = await request(app).post(BASE).send(datos({ disponibilidad, posicion: 'reves' }));

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ disponibilidad, posicion: 'reves' });
  });

  test('400 con el detalle de cada campo obligatorio que falta', async () => {
    const res = await request(app).post(BASE).send({});

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: 'VALIDATION_ERROR', requestId: expect.any(String) });
    expect(fields(res)).toEqual(['ciudad', 'email', 'nivel', 'nombre', 'password']);
  });

  test.each([
    ['nivel fuera de rango', { nivel: 7.5 }, 'nivel'],
    ['nivel no numérico', { nivel: 'alto' }, 'nivel'],
    ['email inválido', { email: 'ana@' }, 'email'],
    ['posición desconocida', { posicion: 'portero' }, 'posicion'],
    ['rol desconocido', { rol: 'superadmin' }, 'rol'],
    ['rol con nombre de propiedad de Object', { rol: 'constructor' }, 'rol'],
    ['nombre con etiquetas HTML', { nombre: '<p id="estado"></p>' }, 'nombre'],
    ['nombre de más de 30 caracteres', { nombre: 'A'.repeat(31) }, 'nombre'],
    ['ciudad con números', { ciudad: 'Sevilla 2' }, 'ciudad'],
    ['ciudad de más de 30 caracteres', { ciudad: 'A'.repeat(31) }, 'ciudad'],
    ['ciudad de una letra', { ciudad: 'A' }, 'ciudad'],
    ['contraseña corta', { password: '1234567' }, 'password'],
    ['contraseña no textual', { password: 12345678 }, 'password'],
  ])('400 por %s', async (_caso, overrides, field) => {
    const res = await request(app).post(BASE).send(datos(overrides));

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
    expect(fields(res)).toEqual([field]);
  });

  test('admite nombres y ciudades con tildes, guiones, apóstrofos y puntos', async () => {
    const res = await request(app)
      .post(BASE)
      .send(datos({ nombre: "María-José O'Neill Jr.", ciudad: "L'Hospitalet de Llobregat" }));
    expect(res.status).toBe(201);
  });

  test('los mensajes de validación son legibles y en castellano', async () => {
    const res = await request(app).post(BASE).send({ ...datos({ nivel: 7.5555 }), nombre: undefined, ciudad: 'A'.repeat(31) });
    const messages = Object.fromEntries(res.body.details.map((d) => [d.field, d.message]));

    expect(messages).toEqual({
      nivel: 'Debe estar entre 1 y 7',
      nombre: 'Es obligatorio',
      ciudad: 'Debe tener como máximo 30 caracteres',
    });
  });

  test('un valor con un tipo imposible da un mensaje legible', async () => {
    const res = await request(app).post(BASE).send(datos({ nivel: 'alto' }));
    expect(res.body.details).toEqual([{ field: 'nivel', message: 'No tiene un formato válido' }]);
  });

  test.each([
    ['cierre anterior a la apertura', { dias: [1], apertura: '20:00', cierre: '18:00' }, 'disponibilidad.0.cierre'],
    ['hora mal formada', { dias: [1], apertura: '25:00', cierre: '26:00' }, 'disponibilidad.0.apertura'],
    ['día inexistente', { dias: [8], apertura: '18:00', cierre: '20:00' }, 'disponibilidad.0.dias'],
    ['sin días', { dias: [], apertura: '18:00', cierre: '20:00' }, 'disponibilidad.0.dias'],
  ])('400 por una franja con %s', async (_caso, franja, field) => {
    const res = await request(app).post(BASE).send(datos({ disponibilidad: [franja] }));

    expect(res.status).toBe(400);
    expect(fields(res)).toContain(field);
  });

  test('409 EMAIL_ALREADY_EXISTS si el email ya está registrado (sin distinguir mayúsculas)', async () => {
    await registrar();
    const res = await request(app).post(BASE).send(datos({ email: 'ANA@example.com' }));

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ error: 'EMAIL_ALREADY_EXISTS', details: [{ field: 'email' }] });
  });
});

describe('GET /api/v1/jugadores', () => {
  test('401 sin token', async () => {
    const res = await request(app).get(BASE);
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('UNAUTHORIZED');
  });

  test('filtra por nivel y por ciudad sin distinguir mayúsculas ni tildes', async () => {
    const ana = await registrar({ nombre: 'Ana', email: 'ana@example.com', ciudad: 'Cádiz', nivel: 3.5 });
    await registrar({ nombre: 'Berta', email: 'berta@example.com', ciudad: 'Cádiz', nivel: 4 });
    await registrar({ nombre: 'Carla', email: 'carla@example.com', ciudad: 'Sevilla', nivel: 3.5 });

    const res = await request(app).get(`${BASE}?ciudad=cadiz&nivel=3.5`).set(ana.auth);

    expect(res.status).toBe(200);
    expect(res.headers['x-total-count']).toBe('1');
    expect(res.body.map((j) => j.nombre)).toEqual(['Ana']);
  });

  test('pagina con limit y offset y devuelve el total en X-Total-Count', async () => {
    const ana = await registrar({ nombre: 'Ana', email: 'ana@example.com' });
    await registrar({ nombre: 'Berta', email: 'berta@example.com' });
    await registrar({ nombre: 'Carla', email: 'carla@example.com' });

    const res = await request(app).get(`${BASE}?limit=2&offset=1`).set(ana.auth);

    expect(res.status).toBe(200);
    expect(res.headers['x-total-count']).toBe('3');
    expect(res.body.map((j) => j.nombre)).toEqual(['Berta', 'Carla']);
  });

  test('no incluye a los admin_club', async () => {
    const ana = await registrar({ nombre: 'Ana', email: 'ana@example.com' });
    await registrar({ nombre: 'Gestor', email: 'gestor@example.com', rol: 'admin_club' });

    const res = await request(app).get(BASE).set(ana.auth);

    expect(res.headers['x-total-count']).toBe('1');
    expect(res.body.map((j) => j.nombre)).toEqual(['Ana']);
  });

  test('solo muestra el email del propio jugador', async () => {
    const ana = await registrar({ nombre: 'Ana', email: 'ana@example.com' });
    await registrar({ nombre: 'Berta', email: 'berta@example.com' });

    const res = await request(app).get(BASE).set(ana.auth);

    expect(res.body[0].email).toBe('ana@example.com');
    expect(res.body[1]).not.toHaveProperty('email');
    expect(res.body[1]).not.toHaveProperty('passwordHash');
  });

  test.each([
    ['limit=0', 'limit'],
    ['limit=101', 'limit'],
    ['limit=2.5', 'limit'],
    ['offset=-1', 'offset'],
    ['nivel=9', 'nivel'],
    ['nivel=', 'nivel'],
    ['ciudad=', 'ciudad'],
  ])('400 con %s', async (query, field) => {
    const { auth } = await registrar();
    const res = await request(app).get(`${BASE}?${query}`).set(auth);

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: 'VALIDATION_ERROR', details: [{ field }] });
  });
});

describe('GET /api/v1/jugadores/{id}', () => {
  test('200 con el perfil de otro jugador, sin su email', async () => {
    const ana = await registrar();
    const berta = await registrar({ nombre: 'Berta', email: 'berta@example.com' });

    const res = await request(app).get(`${BASE}/${berta.id}`).set(ana.auth);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: berta.id, nombre: 'Berta' });
    expect(res.body).not.toHaveProperty('email');
  });

  test('200 con el perfil propio, con su email', async () => {
    const ana = await registrar();
    const res = await request(app).get(`${BASE}/${ana.id}`).set(ana.auth);
    expect(res.body.email).toBe('ana@example.com');
  });

  test('404 si no existe', async () => {
    const { auth } = await registrar();
    const res = await request(app).get(`${BASE}/${UNKNOWN_ID}`).set(auth);
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('NOT_FOUND');
  });

  test('400 INVALID_ID con un id mal formado', async () => {
    const { auth } = await registrar();
    const res = await request(app).get(`${BASE}/abc`).set(auth);
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: 'INVALID_ID', details: [{ field: 'id' }] });
  });

  test('401 sin token, antes de mirar el id', async () => {
    const res = await request(app).get(`${BASE}/abc`);
    expect(res.status).toBe(401);
  });
});

describe('PUT /api/v1/jugadores/{id}', () => {
  const nuevos = {
    nombre: 'Ana María López',
    email: 'anamaria@example.com',
    nivel: 4,
    ciudad: 'Málaga',
    posicion: 'drive',
    disponibilidad: [{ dias: [6, 7], apertura: '10:00', cierre: '14:00' }],
  };

  test('200 reemplaza los campos editables', async () => {
    const ana = await registrar();
    const res = await request(app).put(`${BASE}/${ana.id}`).set(ana.auth).send(nuevos);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: ana.id, ...nuevos });
    expect((await request(app).get(`${BASE}/${ana.id}`).set(ana.auth)).body).toMatchObject(nuevos);
  });

  test('los campos opcionales que no se envían vuelven a su valor por defecto', async () => {
    const ana = await registrar({ posicion: 'reves', disponibilidad: nuevos.disponibilidad });
    const { password: _password, ...sinPassword } = datos();

    const res = await request(app).put(`${BASE}/${ana.id}`).set(ana.auth).send(sinPassword);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ posicion: 'indiferente', disponibilidad: [] });
  });

  test('no permite cambiar elo, rol ni clubId', async () => {
    const ana = await registrar();
    const res = await request(app)
      .put(`${BASE}/${ana.id}`)
      .set(ana.auth)
      .send({ ...nuevos, elo: 3000, rol: 'admin_club', clubId: UNKNOWN_ID });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ elo: 1500, rol: 'jugador', clubId: null });
  });

  test('un admin_club solo edita nombre y email: no exige ni guarda datos de juego', async () => {
    const gestor = await registrar({ rol: 'admin_club', email: 'gestor@example.com' });
    const res = await request(app)
      .put(`${BASE}/${gestor.id}`)
      .set(gestor.auth)
      .send({ nombre: 'Gestor Nuevo', email: 'gestor2@example.com', nivel: 4 });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ nombre: 'Gestor Nuevo', email: 'gestor2@example.com', rol: 'admin_club' });
    expect(res.body).not.toHaveProperty('nivel');
  });

  test('cambia la contraseña si se envía', async () => {
    const ana = await registrar();
    await request(app).put(`${BASE}/${ana.id}`).set(ana.auth).send({ ...nuevos, password: 'nueva-clave' });

    const { passwordHash } = await Jugador.findById(ana.id).select('+passwordHash');
    await expect(verifyPassword('nueva-clave', passwordHash)).resolves.toBe(true);
  });

  test('mantiene la contraseña si no se envía', async () => {
    const ana = await registrar();
    await request(app).put(`${BASE}/${ana.id}`).set(ana.auth).send(nuevos);

    const { passwordHash } = await Jugador.findById(ana.id).select('+passwordHash');
    await expect(verifyPassword('secreta123', passwordHash)).resolves.toBe(true);
  });

  test('400 si falta un campo obligatorio o la contraseña es corta', async () => {
    const ana = await registrar();
    const { nombre: _nombre, ...sinNombre } = nuevos;

    const res = await request(app)
      .put(`${BASE}/${ana.id}`)
      .set(ana.auth)
      .send({ ...sinNombre, password: 'corta' });

    expect(res.status).toBe(400);
    expect(fields(res)).toEqual(['nombre', 'password']);
  });

  test('403 FORBIDDEN al editar el perfil de otro jugador', async () => {
    const ana = await registrar();
    const berta = await registrar({ nombre: 'Berta', email: 'berta@example.com' });

    const res = await request(app).put(`${BASE}/${berta.id}`).set(ana.auth).send(nuevos);

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('FORBIDDEN');
    expect((await Jugador.findById(berta.id)).nombre).toBe('Berta');
  });

  test('409 si el nuevo email es de otro jugador', async () => {
    const ana = await registrar();
    await registrar({ nombre: 'Berta', email: 'berta@example.com' });

    const res = await request(app)
      .put(`${BASE}/${ana.id}`)
      .set(ana.auth)
      .send({ ...nuevos, email: 'berta@example.com' });

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('EMAIL_ALREADY_EXISTS');
  });

  test('404 si el jugador del token ya no existe', async () => {
    const auth = bearer({ id: UNKNOWN_ID, rol: 'jugador', nombre: 'Fantasma' });
    const res = await request(app).put(`${BASE}/${UNKNOWN_ID}`).set(auth).send(nuevos);
    expect(res.status).toBe(404);
  });
});

describe('DELETE /api/v1/jugadores/{id}', () => {
  test('204 y después el perfil da 404', async () => {
    const ana = await registrar();

    const res = await request(app).delete(`${BASE}/${ana.id}`).set(ana.auth);

    expect(res.status).toBe(204);
    expect(res.text).toBe('');
    expect((await request(app).get(`${BASE}/${ana.id}`).set(ana.auth)).status).toBe(404);
  });

  test('403 al borrar a otro jugador', async () => {
    const ana = await registrar();
    const berta = await registrar({ nombre: 'Berta', email: 'berta@example.com' });

    const res = await request(app).delete(`${BASE}/${berta.id}`).set(ana.auth);

    expect(res.status).toBe(403);
    expect(await Jugador.exists({ _id: berta.id })).toBeTruthy();
  });

  test('404 si ya estaba borrado', async () => {
    const ana = await registrar();
    await request(app).delete(`${BASE}/${ana.id}`).set(ana.auth);

    const res = await request(app).delete(`${BASE}/${ana.id}`).set(ana.auth);
    expect(res.status).toBe(404);
  });

  test('401 sin token', async () => {
    const res = await request(app).delete(`${BASE}/${UNKNOWN_ID}`);
    expect(res.status).toBe(401);
  });

  test('409 CONFLICT si gestiona un club; tras darlo de baja, 204', async () => {
    const admin = await registrar({ rol: 'admin_club' });
    await Jugador.updateOne({ _id: admin.id }, { clubId: UNKNOWN_ID });
    const borrar = () => request(app).delete(`${BASE}/${admin.id}`).set(admin.auth);

    const res = await borrar();
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('CONFLICT');
    expect(await Jugador.exists({ _id: admin.id })).toBeTruthy();

    await quitarClub({ adminId: admin.id, clubId: UNKNOWN_ID });
    expect((await borrar()).status).toBe(204);
  });

  test('204 si es un gestor sin club', async () => {
    const admin = await registrar({ rol: 'admin_club' });
    const res = await request(app).delete(`${BASE}/${admin.id}`).set(admin.auth);
    expect(res.status).toBe(204);
  });
});
