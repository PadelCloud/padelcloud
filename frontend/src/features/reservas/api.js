// Cliente del servicio Reservas (P3) a través del API Gateway, más las lecturas públicas
// de Clubes (P2) que necesitan las pantallas para pintar el club y sus pistas.
import { api, request } from '../../api/client.js';

export const reservasApi = {
  /** Reservas en las que juego (un jugador siempre ve las suyas) */
  async listMine() {
    const { data, headers } = await request('GET', '/reservas', { query: { limit: 100 } });
    return { items: data, total: Number(headers.get('X-Total-Count') ?? data.length) };
  },

  /** Horas ocupadas de las pistas de un club en un intervalo: [{ pistaId, inicio, fin, tuya }] */
  ocupacion: ({ clubId, desde, hasta }) => api.get('/reservas/ocupacion', { query: { clubId, desde, hasta } }),

  create: ({ clubId, pistaId, inicio, fin, jugadores }) => api.post('/reservas', { clubId, pistaId, inicio, fin, jugadores }),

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
