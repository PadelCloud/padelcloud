// Cliente del servicio Reservas (P3) a través del API Gateway, más las lecturas de Clubes (P2)
// y Jugadores (P1) que necesitan las pantallas: el club y sus pistas, y a quién añadir.
import { api, request } from '../../api/client.js';
import { filtrarPorNombre } from './jugadores.js';

export const reservasApi = {
  /** Reservas en las que juego (un jugador siempre ve las suyas) */
  async listMine() {
    const { data, headers } = await request('GET', '/reservas', { query: { limit: 100 } });
    return { items: data, total: Number(headers.get('X-Total-Count') ?? data.length) };
  },

  /** Horas ocupadas de las pistas de un club en un intervalo: [{ pistaId, inicio, fin, tuya }] */
  ocupacion: ({ clubId, desde, hasta }) => api.get('/reservas/ocupacion', { query: { clubId, desde, hasta } }),

  /** Lo que el plan del club permite al reservar, leído de SPACE por el backend: { antelacionDias, cancelacionLluvia } */
  condiciones: (clubId) => api.get('/reservas/condiciones', { query: { clubId } }),

  create: ({ clubId, pistaId, inicio, fin, jugadores }) => api.post('/reservas', { clubId, pistaId, inicio, fin, jugadores }),

  /** Añade un jugador a la reserva (solo el creador): devuelve la reserva actualizada */
  anadirJugador: (reservaId, jugadorId) => api.post(`/reservas/${reservaId}/jugadores`, { jugadorId }),

  /** Quita a un jugador (el creador a otros, o uno mismo para salirse): 204 */
  quitarJugador: (reservaId, jugadorId) => api.delete(`/reservas/${reservaId}/jugadores/${jugadorId}`),

  /** Cancelar = PUT con el recurso completo y estado "cancelada" (no es borrar) */
  cancel: (reserva) =>
    api.put(`/reservas/${reserva.id}`, {
      inicio: reserva.inicio,
      fin: reserva.fin,
      estado: 'cancelada',
      abierta: reserva.abierta ?? false,
    }),
};

export const clubesLectura = {
  club: (id) => api.get(`/clubes/${id}`, { auth: false }),
  pistas: (clubId) => api.get(`/clubes/${clubId}/pistas`, { auth: false }),

  /** { [clubId]: { club, pistas } } de varios clubes; si alguno falla se queda sin datos */
  async varios(clubIds) {
    const entries = await Promise.all(
      [...new Set(clubIds)].map(async (id) => {
        try {
          const [club, pistas] = await Promise.all([this.club(id), this.pistas(id)]);
          return [id, { club, pistas }];
        } catch {
          return [id, null];
        }
      }),
    );
    return Object.fromEntries(entries);
  },
};

// Jugadores (P1). Su listado filtra por ciudad y nivel, pero no por nombre: se piden los
// primeros 100 (el máximo) y el nombre se filtra aquí. Si P1 añade ?nombre=, se pasa tal cual.
const MAX_LISTADO = 100;

export const jugadoresLectura = {
  async buscar({ nombre = '', ciudad } = {}) {
    const data = await api.get('/jugadores', { query: { ciudad: ciudad || undefined, limit: MAX_LISTADO } });
    return filtrarPorNombre(data, nombre);
  },

  /** { [jugadorId]: nombre } de varios jugadores; el que falla se queda sin nombre */
  async nombres(ids) {
    const entries = await Promise.all(
      [...new Set(ids)].map(async (id) => {
        try {
          return [id, (await api.get(`/jugadores/${id}`)).nombre];
        } catch {
          return [id, null];
        }
      }),
    );
    return Object.fromEntries(entries);
  },
};
