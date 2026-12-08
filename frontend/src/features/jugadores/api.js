import { api, request } from '../../api/client.js';

export const jugadoresApi = {
  async list({ nivel, ciudad, limit, offset }) {
    const { data, headers } = await request('GET', '/jugadores', { query: { nivel, ciudad, limit, offset } });
    return { items: data, total: Number(headers.get('X-Total-Count') ?? data.length) };
  },
  create: (jugador) => api.post('/jugadores', jugador, { auth: false }),
  get: (id) => api.get(`/jugadores/${id}`),
  update: (id, jugador) => api.put(`/jugadores/${id}`, jugador),
  remove: (id) => api.delete(`/jugadores/${id}`),
};
