import { api } from '../../api/client.js';

export const jugadoresApi = {
  create: (jugador) => api.post('/jugadores', jugador, { auth: false }),
  get: (id) => api.get(`/jugadores/${id}`),
  update: (id, jugador) => api.put(`/jugadores/${id}`, jugador),
  remove: (id) => api.delete(`/jugadores/${id}`),
};
