// Cliente del servicio Partidos (P4) a través del API Gateway, más las lecturas de Clubes (P2), Reservas (P3) y
// Jugadores (P1) que necesitan las pantallas.
import { api, request } from '../../api/client.js';

const MAX_PAGINA = 100;

async function pagina(path, query) {
  const { data, headers } = await request('GET', path, { query });
  return { items: data, total: Number(headers.get('X-Total-Count') ?? data.length) };
}

/** El PUT reemplaza el partido entero: se manda lo que dio el GET con los cambios */
const reemplazar = ({ id, reservaId, nivelObjetivo, jugadores, estado, resultado }, cambios) =>
  api.put(`/partidos/${id}`, { reservaId, nivelObjetivo, jugadores, estado, resultado, ...cambios });

export const partidosApi = {
  /** Los que aún admiten jugadores. Con `nivel`, solo los que encajan y son de clubes con matchmaking. */
  abiertos: ({ nivel, limit, offset }) => pagina('/partidos', { abiertos: true, nivel, limit, offset }),

  /** Los últimos que juego, en cualquier estado */
  mios: (jugadorId) => pagina('/partidos', { jugador: jugadorId, limit: MAX_PAGINA }),

  get: (id) => api.get(`/partidos/${id}`),
  abrir: ({ reservaId, nivelObjetivo }) => api.post('/partidos', { reservaId, nivelObjetivo }),
  unirse: (id) => api.post(`/partidos/${id}/jugadores`),
  salir: (id, jugadorId) => api.delete(`/partidos/${id}/jugadores/${jugadorId}`),

  /** Cancelar no es borrar: el partido sigue existiendo, y se cancela también su reserva */
  cancelar: (partido) => reemplazar(partido, { estado: 'cancelado' }),

  /** `jugadores` en el orden de las parejas: [0] y [1] contra [2] y [3] */
  registrarResultado: (partido, { jugadores, resultado }) => reemplazar(partido, { jugadores, resultado, estado: 'jugado' }),
};

/* ---------- Lecturas de otros servicios ---------- */

/**
 * Guarda en memoria lo que ya se ha pedido: en una lista se repiten clubes y jugadores, y el gateway corta a las
 * 120 peticiones por minuto. Si una petición falla no se guarda, y quien llama recibe null.
 */
function conMemoria(pedir) {
  const guardados = new Map();
  const leer = (id) => {
    if (!guardados.has(id)) {
      guardados.set(id, pedir(id).catch(() => {
        guardados.delete(id);
        return null;
      }));
    }
    return guardados.get(id);
  };
  /** { [id]: dato | null } */
  return async (ids) => Object.fromEntries(await Promise.all([...new Set(ids)].map(async (id) => [id, await leer(id)])));
}

export const clubesPorId = conMemoria(async (id) => {
  const { nombre, direccion } = await api.get(`/clubes/${id}`, { auth: false });
  return { nombre, direccion };
});

export const jugadoresPorId = conMemoria(async (id) => {
  const { nombre, nivel } = await api.get(`/jugadores/${id}`);
  return { nombre, nivel };
});

/** Mi nivel, siempre recién leído porque se puede cambiar en el perfil. undefined si la cuenta no tiene. */
export const miNivel = async (userId) => (await api.get(`/jugadores/${userId}`)).nivel;

/** Clubes y jugadores de una lista de partidos, para pintar sus tarjetas */
export async function datosDe(partidos) {
  const [clubes, jugadores] = await Promise.all([
    clubesPorId(partidos.map((p) => p.clubId)),
    jugadoresPorId(partidos.flatMap((p) => p.jugadores)),
  ]);
  return { clubes, jugadores };
}

/** Mis reservas, de la más antigua a la más nueva. Con más de 100 interesan las últimas, que son las futuras. */
export async function misReservas() {
  const { items, total } = await pagina('/reservas', { limit: MAX_PAGINA });
  return total <= MAX_PAGINA ? items : (await pagina('/reservas', { limit: MAX_PAGINA, offset: total - MAX_PAGINA })).items;
}

/** { [clubId]: { club, pistas } | null }, recién leído: hace falta el plan de ahora */
export async function clubesConPistas(clubIds) {
  const leer = async (id) => {
    try {
      const [club, pistas] = await Promise.all([
        api.get(`/clubes/${id}`, { auth: false }),
        api.get(`/clubes/${id}/pistas`, { auth: false, query: { limit: MAX_PAGINA } }),
      ]);
      return [id, { club, pistas }];
    } catch {
      return [id, null];
    }
  };
  return Object.fromEntries(await Promise.all([...new Set(clubIds)].map(leer)));
}

/** Pista y horario de un partido. Solo los ven sus jugadores y el club: a los demás Reservas les da 403 → null */
export async function pistaDelPartido({ reservaId, clubId }) {
  try {
    const reserva = await api.get(`/reservas/${reservaId}`);
    const lugar = (await clubesConPistas([clubId]))[clubId];
    return { fin: reserva.fin, pista: lugar?.pistas.find((p) => p.id === reserva.pistaId) ?? null };
  } catch {
    return null;
  }
}
