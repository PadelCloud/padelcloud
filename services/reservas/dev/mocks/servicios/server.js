// MOCK de los servicios de otras parejas, solo para el entorno de desarrollo de Reservas.
// No es Jugadores ni Clubes: lo usan el frontend (a través de mock-gateway) y el propio
// backend de Reservas (CLUBES_URL).
//   - Login: firma un JWT RS256 real con la clave de desarrollo de P1, para que Reservas lo valide.
//   - Clubes y pistas: solo lectura, con los datos fijos de fixtures/.
// Cualquier otra ruta responde 404 con el formato de error común.
const express = require('express');
const jwt = require('jsonwebtoken');
const cuentas = require('./fixtures/cuentas.json');
const clubes = require('./fixtures/clubes.json');
const pistas = require('./fixtures/pistas.json');

const PORT = Number(process.env.PORT) || 4000;
const PASSWORD = 'padel1234';
const PRIVATE_KEY = (process.env.JWT_PRIVATE_KEY || '').replace(/\\n/g, '\n');

const app = express();
app.use(express.json());

const fail = (res, status, error, message) => res.status(status).json({ error, message, details: [], requestId: 'mock' });

/* ---------- Jugadores (P1): login ---------- */
app.post('/api/v1/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  const cuenta = cuentas.find((c) => c.email === String(email || '').trim().toLowerCase());
  if (!cuenta || password !== PASSWORD) {
    return fail(res, 401, 'INVALID_CREDENTIALS', 'Email o contraseña incorrectos');
  }
  const token = jwt.sign(cuenta.claims, PRIVATE_KEY, { algorithm: 'RS256', expiresIn: '2h', issuer: 'padelcloud-jugadores' });
  res.json({ token });
});

/* ---------- Clubes/Pistas (P2): solo lectura ---------- */
const findClub = (id) => clubes.find((c) => c.id === id);
const pistasDe = (clubId) => pistas.filter((p) => p.clubId === clubId);

app.get('/api/v1/clubes', (req, res) => {
  res.set('X-Total-Count', String(clubes.length)).json(clubes);
});

app.get('/api/v1/clubes/:id', (req, res) => {
  const club = findClub(req.params.id);
  if (!club) return fail(res, 404, 'NOT_FOUND', 'El club no existe');
  res.json(club);
});

app.get('/api/v1/clubes/:id/pistas', (req, res) => {
  if (!findClub(req.params.id)) return fail(res, 404, 'NOT_FOUND', 'El club no existe');
  res.json(pistasDe(req.params.id));
});

app.get('/api/v1/clubes/:id/pistas/:pistaId', (req, res) => {
  const pista = pistasDe(req.params.id).find((p) => p.id === req.params.pistaId);
  if (!pista) return fail(res, 404, 'NOT_FOUND', 'La pista no existe');
  res.json(pista);
});

app.get('/api/v1/clubes/:id/suscripcion', (req, res) => {
  const club = findClub(req.params.id);
  if (!club) return fail(res, 404, 'NOT_FOUND', 'El club no existe');
  res.json({ clubId: club.id, plan: club.plan, addOns: club.addOns, cambioPendiente: null });
});

/* ---------- Lo que no está simulado ---------- */
app.get('/health', (req, res) => res.json({ status: 'ok', service: 'mock-servicios' }));
app.use((req, res) => fail(res, 404, 'NOT_FOUND', `Sin mock para ${req.method} ${req.originalUrl}`));

if (!PRIVATE_KEY) console.warn('Falta JWT_PRIVATE_KEY: el login no podrá firmar tokens');
app.listen(PORT, () => console.log(`mocks escuchando en el puerto ${PORT}`));
