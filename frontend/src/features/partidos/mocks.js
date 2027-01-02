// Datos de prueba del servicio Partidos (P4) para el modo sin backend (VITE_USE_MOCKS=true).
// Imitan el contrato (docs/partidos §2): códigos de estado, matchmaking según el plan y reglas de unirse y salir.
// Se guardan en localStorage. Las reservas y los clubes se piden a los mocks de P3 y P2 por su API.
import { mockFetch, MockError, requireUser } from '../../api/mock.js';
import { mockToken } from '../../auth/mocks.js';
import { hasFeature } from '../../plan/plans.js';
import reservasMocks from '../reservas/mocks.js';
import { fueraDeNivel } from './nivel.js';
import { esOrganizador, haEmpezado, juega, MAX_JUGADORES, puedeGestionar } from './partido.js';

const KEY = 'padelcloud.mock.partidos';
const MI_NIVEL = 3.5;
// Jugadores inventados del mock de Reservas.
const [PABLO, LUCIA, ANA, JAVIER] = ['1', '2', '3', '4'].map((n) => `6751a0c2e4b0a1b2c3d4e6a${n}`);
const HORA_MS = 3_600_000;

const oid = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');
const load = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY)) ?? { items: [], seededFor: [] };
  } catch {
    return { items: [], seededFor: [] };
  }
};
const save = (db) => localStorage.setItem(KEY, JSON.stringify(db));

/** Llama a otro mock como lo haría el servicio, con el JWT del usuario, y devuelve sus errores tal cual */
async function llamar(user, method, path, body) {
  const res = await mockFetch(method, `/api/v1${path}`, { body, headers: { Authorization: `Bearer ${mockToken(user)}` } });
  const data = await res.json();
  if (!res.ok) throw new MockError(res.status, data.error, data.message, data.details);
  return data;
}

const nuevo = (datos) => ({
  id: oid(), reservaId: oid(), torneoId: null, estado: datos.jugadores.length === MAX_JUGADORES ? 'completo' : 'abierto', resultado: [], eloPendiente: false, creadoEn: new Date().toISOString(), ...datos,
});

/** La primera vez que alguien mira los partidos se crean unos cuantos de ejemplo */
async function datos(user) {
  const db = load();
  if (db.seededFor.includes(user.sub)) return db;
  const clubes = await llamar(user, 'GET', '/clubes');
  const pro = clubes.find((c) => hasFeature(c.plan, 'matchmaking'));
  const basico = clubes.find((c) => !hasFeature(c.plan, 'matchmaking')) ?? pro;
  const enHoras = (h) => new Date(Math.ceil(Date.now() / HORA_MS) * HORA_MS + h * HORA_MS).toISOString();
  const ejemplo = (club, horas, jugadores, nivelObjetivo) => nuevo({ clubId: club.id, inicio: enHoras(horas), organizadorId: jugadores[0], jugadores, nivelObjetivo });
  if (db.items.length === 0) {
    db.items.push(
      ejemplo(pro, 26, [PABLO, ANA], 3.5),
      ejemplo(pro, 50, [LUCIA, PABLO, ANA], 4),
      ejemplo(pro, 30, [JAVIER], 5),
      ejemplo(basico, 28, [ANA, JAVIER]),
    );
  }
  if (user.rol === 'jugador') db.items.push(ejemplo(pro, -3, [user.sub, PABLO, JAVIER, ANA], 3.5));
  db.seededFor.push(user.sub);
  save(db);
  return db;
}

function buscar(db, id) {
  const p = db.items.find((x) => x.id === id);
  if (!p) throw new MockError(404, 'NOT_FOUND', 'El partido no existe');
  return p;
}

async function exigirMatchmaking(user, clubId, nivelObjetivo) {
  if (nivelObjetivo == null) return;
  const { plan } = await llamar(user, 'GET', `/clubes/${clubId}`);
  if (!hasFeature(plan, 'matchmaking')) {
    throw new MockError(403, 'FEATURE_NOT_IN_PLAN', 'El plan del club no incluye partidos por nivel', [{ field: 'nivelObjetivo', message: 'Este club solo admite partidos sin nivel' }]);
  }
}

async function filtrar(db, user, { abiertos, nivel, jugador }) {
  let items = db.items.filter((p) => !jugador || juega(p, jugador));
  if (abiertos) items = items.filter((p) => p.estado === 'abierto' && !p.torneoId && !haEmpezado(p));
  if (!nivel) return items;
  const planes = Object.fromEntries((await llamar(user, 'GET', '/clubes')).map((c) => [c.id, c.plan]));
  return items.filter((p) => p.nivelObjetivo != null && !fueraDeNivel(p.nivelObjetivo, Number(nivel)) && hasFeature(planes[p.clubId], 'matchmaking'));
}

/** El partido como lo devuelve la API: con el nombre y el nivel de sus jugadores, o null si no se conocen */
async function conDatos(user, partido) {
  const datosJugadores = await Promise.all(partido.jugadores.map(async (jugadorId) => {
    const { nombre = null, nivel = null } = await llamar(user, 'GET', `/jugadores/${jugadorId}`).catch(() => ({}));
    return { jugadorId, nombre, nivel };
  }));
  return { ...partido, datosJugadores };
}

const estadoInvalido = (message) => new MockError(409, 'INVALID_STATE', message);

export default [
  {
    // El mock de Reservas hace de GET /jugadores/{id}, pero el usuario conectado no tiene nivel: aquí se le añade.
    method: 'GET',
    path: '/jugadores/:id',
    handler: async (req) => {
      const { body } = await reservasMocks.find((m) => m.method === 'GET' && m.path === '/jugadores/:id').handler(req);
      return { body: body.nivel == null && req.user.rol === 'jugador' ? { ...body, nivel: MI_NIVEL } : body };
    },
  },
  {
    method: 'GET',
    path: '/partidos',
    handler: async ({ query, user }) => {
      requireUser(user);
      const items = (await filtrar(await datos(user), user, query)).sort((a, b) => b.creadoEn.localeCompare(a.creadoEn));
      const offset = Number(query.offset ?? 0);
      const pagina = items.slice(offset, offset + Number(query.limit ?? 20));
      return { body: await Promise.all(pagina.map((p) => conDatos(user, p))), headers: { 'X-Total-Count': String(items.length) } };
    },
  },
  {
    method: 'POST',
    path: '/partidos',
    handler: async ({ body, user }) => {
      requireUser(user, 'jugador');
      const db = await datos(user);
      if (db.items.some((p) => p.reservaId === body.reservaId)) throw new MockError(409, 'CONFLICT', 'Esta reserva ya tiene un partido');
      const reserva = await llamar(user, 'GET', `/reservas/${body.reservaId}`);
      await exigirMatchmaking(user, reserva.clubId, body.nivelObjetivo);
      await llamar(user, 'PUT', `/reservas/${reserva.id}`, { ...reserva, abierta: true });
      const p = nuevo({ reservaId: reserva.id, clubId: reserva.clubId, inicio: reserva.inicio, organizadorId: user.sub, jugadores: reserva.jugadores, nivelObjetivo: body.nivelObjetivo });
      db.items.push(p);
      save(db);
      return { status: 201, body: await conDatos(user, p), headers: { Location: `/api/v1/partidos/${p.id}` } };
    },
  },
  {
    method: 'GET',
    path: '/partidos/:id',
    handler: async ({ params, user }) => {
      requireUser(user);
      return { body: await conDatos(user, buscar(await datos(user), params.id)) };
    },
  },
  {
    // Solo lo que usan las pantallas: cancelar y registrar el resultado.
    method: 'PUT',
    path: '/partidos/:id',
    handler: async ({ params, body, user }) => {
      requireUser(user);
      const db = await datos(user);
      const p = buscar(db, params.id);
      if (!puedeGestionar(p, user)) throw new MockError(403, 'FORBIDDEN', 'Solo el organizador o el club pueden modificar el partido');
      if (['jugado', 'cancelado'].includes(p.estado)) throw estadoInvalido(`Un partido ${p.estado} ya no se puede modificar`);
      if (body.estado === 'jugado' && (p.estado !== 'completo' || !haEmpezado(p))) throw estadoInvalido('El partido aún no ha empezado');
      Object.assign(p, { jugadores: body.jugadores, estado: body.estado, resultado: body.resultado });
      save(db);
      return { body: await conDatos(user, p) };
    },
  },
  {
    method: 'POST',
    path: '/partidos/:id/jugadores',
    handler: async ({ params, user }) => {
      requireUser(user, 'jugador');
      const db = await datos(user);
      const p = buscar(db, params.id);
      if (juega(p, user.sub)) throw new MockError(409, 'CONFLICT', 'Ya estás en este partido');
      if (p.estado === 'completo') throw new MockError(409, 'CONFLICT', 'El partido ya está completo');
      if (p.estado !== 'abierto' || haEmpezado(p)) throw estadoInvalido('La reserva ya ha empezado');
      if (fueraDeNivel(p.nivelObjetivo, MI_NIVEL)) throw new MockError(403, 'FORBIDDEN', 'Tu nivel no encaja con el del partido');
      p.jugadores.push(user.sub);
      if (p.jugadores.length === MAX_JUGADORES) p.estado = 'completo';
      save(db);
      return { status: 201, body: await conDatos(user, p), headers: { Location: `/api/v1/partidos/${p.id}/jugadores/${user.sub}` } };
    },
  },
  {
    method: 'DELETE',
    path: '/partidos/:id/jugadores/:jugadorId',
    handler: async ({ params, user }) => {
      requireUser(user);
      const db = await datos(user);
      const p = buscar(db, params.id);
      const { jugadorId } = params;
      if (jugadorId !== user.sub && !puedeGestionar(p, user)) throw new MockError(403, 'FORBIDDEN', 'Solo el organizador o el club pueden quitar a otro jugador');
      if (esOrganizador(p, jugadorId)) throw new MockError(409, 'CONFLICT', 'El organizador no puede salirse: si no va a jugar, que cancele el partido');
      if (!juega(p, jugadorId)) throw new MockError(404, 'NOT_FOUND', 'El jugador no está en el partido');
      if (haEmpezado(p)) throw estadoInvalido('El partido ya ha empezado: nadie se puede salir');
      p.jugadores = p.jugadores.filter((j) => j !== jugadorId);
      if (p.estado === 'completo') p.estado = 'abierto';
      save(db);
      return { status: 204 };
    },
  },
];
