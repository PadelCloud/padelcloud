// Datos de prueba del servicio Reservas (P3) para el modo sin backend (VITE_USE_MOCKS=true).
// Imitan el contrato (comunicacion.md): 201 + Location, cancelar con PUT, 409 PISTA_OCUPADA…
// Se guardan en localStorage para que sobrevivan a recargar la página.
// Las pistas se piden al mock de Clubes por su API, igual que haría el frontend.
import { mockFetch, MockError, requireUser } from '../../api/mock.js';
import { franjasDelDia, overlaps, slotRange } from './horario.js';
import { normalizar } from './jugadores.js';
import { hasFeature, planOf } from '../../plan/plans.js';

// Horas de ejemplo (de hora en hora) para sembrar reservas y ocupación ficticia (club de 8 a 23).
const HORAS = franjasDelDia([{ dias: [1, 2, 3, 4, 5, 6, 7], apertura: '08:00', cierre: '23:00' }], new Date());

const KEY = 'padelcloud.mock.reservas';
const GUADALQUIVIR = '6751a0c2e4b0a1b2c3d4e5f6';
const MAX_JUGADORES = 4;

// Jugadores inventados que hacen de GET /jugadores de P1 mientras no tenga mock propio.
// Los tres primeros son los compañeros de las reservas de ejemplo.
const JUGADORES = [
  ['6751a0c2e4b0a1b2c3d4e6a1', 'Pablo Ortega', 'Sevilla', 3.5, 'drive'],
  ['6751a0c2e4b0a1b2c3d4e6a2', 'Lucía Marín', 'Sevilla', 4.0, 'reves'],
  ['6751a0c2e4b0a1b2c3d4e6a3', 'Ana Romero', 'Sevilla', 3.0, 'indiferente'],
  ['6751a0c2e4b0a1b2c3d4e6a4', 'Javier Núñez', 'Sevilla', 4.5, 'reves'],
  ['6751a0c2e4b0a1b2c3d4e6a5', 'Marta Gil', 'Dos Hermanas', 2.5, 'drive'],
  ['6751a0c2e4b0a1b2c3d4e6a6', 'Carlos Álvarez', 'Cádiz', 5.0, 'drive'],
  ['6751a0c2e4b0a1b2c3d4e6a7', 'Elena Díaz', 'Córdoba', 3.5, 'indiferente'],
  ['6751a0c2e4b0a1b2c3d4e6a8', 'Sergio Peña', 'Sevilla', 2.0, 'reves'],
].map(([id, nombre, ciudad, nivel, posicion], i) => ({ id, nombre, email: `jugador${i + 1}@padelcloud.test`, ciudad, nivel, elo: 1200 + nivel * 40, posicion, rol: 'jugador' }));
const OTROS = JUGADORES.slice(0, 3).map((j) => j.id);


const load = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY)) || { items: [], seededFor: [] };
  } catch {
    return { items: [], seededFor: [] };
  }
};
const save = (db) => localStorage.setItem(KEY, JSON.stringify(db));
const oid = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');

async function pistasDe(clubId) {
  const res = await mockFetch('GET', `/api/v1/clubes/${clubId}/pistas`, { headers: {} });
  return res.ok ? res.json() : [];
}

/** Reservas de otros jugadores que no se guardan: ocupan ~1 de cada 4 franjas */
function ocupadaPorOtros(pistaId, inicio) {
  const key = `${pistaId}|${new Date(inicio).toISOString()}`;
  return [...key].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % 4 === 0;
}

function nueva({ clubId, pistaId, inicio, fin, jugadorId, jugadores, estado = 'confirmada' }) {
  const ahora = new Date().toISOString();
  return { id: oid(), clubId, pistaId, jugadorId, jugadores, inicio, fin, estado, abierta: false, creadoEn: ahora, actualizadoEn: ahora };
}

/** La primera vez que un jugador mira sus reservas le creamos unas cuantas de ejemplo */
async function sembrar(db, user) {
  if (db.seededFor.includes(user.sub)) return;
  const pistas = await pistasDe(GUADALQUIVIR);
  const dia = (n) => new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate() + n);
  const ejemplo = (n, slot, pista, estado, otros = 1) => {
    const { inicio, fin } = slotRange(dia(n), HORAS[slot]);
    const jugadores = [user.sub, ...OTROS.slice(0, otros)];
    return nueva({ clubId: GUADALQUIVIR, pistaId: pista.id, inicio: inicio.toISOString(), fin: fin.toISOString(), jugadorId: user.sub, jugadores, estado });
  };
  if (pistas.length >= 4) {
    db.items.push(
      ejemplo(2, 6, pistas[0], 'confirmada', 3),
      ejemplo(5, 7, pistas[4] ?? pistas[1], 'confirmada', 1),
      ejemplo(4, 2, pistas[3], 'cancelada', 2),
      ejemplo(-3, 1, pistas[1], 'confirmada', 3),
      ejemplo(-6, 5, pistas[2], 'cancelada_lluvia', 3),
    );
  }
  db.seededFor.push(user.sub);
  save(db);
}

function buscar(db, id) {
  const r = db.items.find((x) => x.id === id);
  if (!r) throw new MockError(404, 'NOT_FOUND', 'La reserva no existe');
  return r;
}

const esAdminDelClub = (user, r) => user.rol === 'admin_club' && user.clubId === r.clubId;
const puedeVer = (user, r) => r.jugadores.includes(user.sub) || esAdminDelClub(user, r);
const puedeModificar = (user, r) => r.jugadorId === user.sub || esAdminDelClub(user, r);
const empezada = (r) => new Date(r.inicio) <= new Date();

export default [
  {
    method: 'GET',
    path: '/jugadores',
    handler: ({ query, user }) => {
      requireUser(user);
      const limit = Number(query.limit ?? 20);
      const offset = Number(query.offset ?? 0);
      const items = JUGADORES.filter((j) => (!query.ciudad || normalizar(j.ciudad) === normalizar(query.ciudad))
        && (!query.nivel || j.nivel === Number(query.nivel)));
      return { body: items.slice(offset, offset + limit), headers: { 'X-Total-Count': String(items.length) } };
    },
  },
  {
    method: 'GET',
    path: '/jugadores/:id',
    handler: ({ params, user }) => {
      requireUser(user);
      const j = JUGADORES.find((x) => x.id === params.id) ?? (params.id === user.sub && { id: user.sub, nombre: user.nombre });
      if (!j) throw new MockError(404, 'NOT_FOUND', 'El jugador no existe');
      return { body: j };
    },
  },
  {
    method: 'GET',
    path: '/reservas',
    handler: async ({ user }) => {
      requireUser(user);
      const db = load();
      await sembrar(db, user);
      const items = db.items.filter((r) => puedeVer(user, r)).sort((a, b) => a.inicio.localeCompare(b.inicio));
      return { body: items, headers: { 'X-Total-Count': String(items.length) } };
    },
  },
  {
    // Como el backend con SPACE: aquí, con la tabla de planes del frontend.
    method: 'GET',
    path: '/reservas/condiciones',
    handler: async ({ query, user }) => {
      requireUser(user);
      const res = await mockFetch('GET', `/api/v1/clubes/${query.clubId}`, { headers: {} });
      if (!res.ok) throw new MockError(404, 'NOT_FOUND', 'El club no existe');
      const { plan } = await res.json();
      return { clubId: query.clubId, antelacionDias: planOf(plan).limits.antelacionDias, cancelacionLluvia: hasFeature(plan, 'cancelacionLluvia') };
    },
  },
  {
    // Antes que /reservas/:id para que "ocupacion" no se tome por un id
    method: 'GET',
    path: '/reservas/ocupacion',
    handler: async ({ query, user }) => {
      requireUser(user);
      const rango = { inicio: query.desde, fin: query.hasta };
      const propias = load().items
        .filter((r) => r.clubId === query.clubId && r.estado === 'confirmada' && overlaps(r, rango))
        .map((r) => ({ pistaId: r.pistaId, inicio: r.inicio, fin: r.fin, tuya: r.jugadores.includes(user.sub) }));
      const dia = new Date(query.desde);
      const otras = (await pistasDe(query.clubId)).flatMap((p) =>
        HORAS.map((t) => slotRange(dia, t))
          .filter(({ inicio }) => ocupadaPorOtros(p.id, inicio))
          .map(({ inicio, fin }) => ({ pistaId: p.id, inicio: inicio.toISOString(), fin: fin.toISOString(), tuya: false })),
      );
      return { body: [...propias, ...otras] };
    },
  },
  {
    method: 'GET',
    path: '/reservas/:id',
    handler: ({ params, user }) => {
      requireUser(user);
      const r = buscar(load(), params.id);
      if (!puedeVer(user, r)) throw new MockError(403, 'FORBIDDEN', 'No puedes ver esta reserva');
      return { body: r };
    },
  },
  {
    method: 'POST',
    path: '/reservas',
    handler: ({ body, user }) => {
      requireUser(user);
      if (new Date(body.inicio) <= new Date()) {
        throw new MockError(400, 'VALIDATION_ERROR', 'La reserva no es válida', [{ field: 'inicio', message: 'Debe ser una fecha futura' }]);
      }
      const db = load();
      const ocupada = ocupadaPorOtros(body.pistaId, body.inicio)
        || db.items.some((r) => r.pistaId === body.pistaId && r.estado === 'confirmada' && overlaps(r, body));
      if (ocupada) throw new MockError(409, 'PISTA_OCUPADA', 'La pista ya está reservada en ese horario');
      const jugadores = [...new Set([user.sub, ...(body.jugadores || [])])];
      if (db.items.some((o) => o.estado === 'confirmada' && overlaps(o, body) && o.jugadores.some((id) => jugadores.includes(id)))) {
        const message = jugadores.length === 1 ? 'El jugador ya tiene otra reserva a esa hora' : 'Alguno de los jugadores ya tiene otra reserva a esa hora';
        throw new MockError(409, 'CONFLICT', message);
      }
      const r = nueva({ ...body, jugadorId: user.sub, jugadores });
      db.items.push(r);
      save(db);
      return { status: 201, body: r, headers: { Location: `/api/v1/reservas/${r.id}` } };
    },
  },
  {
    method: 'PUT',
    path: '/reservas/:id',
    handler: ({ params, body, user }) => {
      requireUser(user);
      const db = load();
      const r = buscar(db, params.id);
      if (!puedeModificar(user, r)) throw new MockError(403, 'FORBIDDEN', 'No puedes modificar esta reserva');
      if (r.estado !== 'confirmada') throw new MockError(409, 'INVALID_STATE', 'La reserva ya está cancelada');
      if (typeof body.abierta !== 'boolean') {
        throw new MockError(400, 'VALIDATION_ERROR', 'La reserva no es válida', [{ field: 'abierta', message: 'Es obligatorio y debe ser true o false' }]);
      }
      // Como el backend: el PUT no cambia los jugadores (van por /reservas/:id/jugadores).
      Object.assign(r, { inicio: body.inicio, fin: body.fin, estado: body.estado, abierta: body.abierta, actualizadoEn: new Date().toISOString() });
      save(db);
      return { body: r };
    },
  },
  {
    // Como el backend. Solo el creador: la x-internal-key la manda Partidos, no el navegador.
    method: 'POST',
    path: '/reservas/:id/jugadores',
    handler: ({ params, body, user }) => {
      requireUser(user);
      const db = load();
      const r = buscar(db, params.id);
      const { jugadorId } = body;
      if (!/^[0-9a-f]{24}$/i.test(jugadorId ?? '')) {
        throw new MockError(400, 'VALIDATION_ERROR', 'El jugador no es válido', [{ field: 'jugadorId', message: 'Debe ser un id válido' }]);
      }
      if (r.jugadorId !== user.sub) throw new MockError(403, 'FORBIDDEN', 'No puedes añadir jugadores a esta reserva');
      if (r.estado !== 'confirmada') throw new MockError(409, 'INVALID_STATE', 'La reserva ya está cancelada');
      if (empezada(r)) throw new MockError(409, 'INVALID_STATE', 'La reserva ya ha empezado');
      if (r.jugadores.includes(jugadorId)) throw new MockError(409, 'CONFLICT', 'El jugador ya está en la reserva');
      if (r.jugadores.length >= MAX_JUGADORES) throw new MockError(409, 'CONFLICT', 'La reserva ya tiene 4 jugadores');
      if (db.items.some((o) => o.id !== r.id && o.estado === 'confirmada' && o.jugadores.includes(jugadorId) && overlaps(o, r))) {
        throw new MockError(409, 'CONFLICT', 'El jugador ya tiene otra reserva a esa hora');
      }
      r.jugadores.push(jugadorId);
      r.actualizadoEn = new Date().toISOString();
      save(db);
      return { status: 201, body: r, headers: { Location: `/api/v1/reservas/${r.id}/jugadores/${jugadorId}` } };
    },
  },
  {
    // Como el backend: cada uno se sale; el creador y el admin del club quitan a otros.
    method: 'DELETE',
    path: '/reservas/:id/jugadores/:jugadorId',
    handler: ({ params, user }) => {
      requireUser(user);
      const db = load();
      const r = buscar(db, params.id);
      const { jugadorId } = params;
      if (jugadorId !== user.sub && !puedeModificar(user, r)) {
        throw new MockError(403, 'FORBIDDEN', 'No puedes quitar a este jugador de la reserva');
      }
      if (!r.jugadores.includes(jugadorId)) throw new MockError(404, 'NOT_FOUND', 'El jugador no está en la reserva');
      if (jugadorId === r.jugadorId) {
        throw new MockError(409, 'CONFLICT', 'Quien creó la reserva no puede salirse: si no va a jugar, que la cancele');
      }
      r.jugadores = r.jugadores.filter((id) => id !== jugadorId);
      r.actualizadoEn = new Date().toISOString();
      save(db);
      return { status: 204 };
    },
  },
  {
    method: 'DELETE',
    path: '/reservas/:id',
    handler: ({ params, user }) => {
      requireUser(user);
      const db = load();
      const r = buscar(db, params.id);
      if (!puedeModificar(user, r)) {
        throw new MockError(403, 'FORBIDDEN', 'No puedes eliminar esta reserva');
      }
      db.items = db.items.filter((x) => x.id !== r.id);
      save(db);
      return { status: 204 };
    },
  },
];
