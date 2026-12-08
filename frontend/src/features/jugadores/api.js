import { api } from '../../api/client.js';

export const jugadoresApi = {
  create: (jugador) => api.post('/jugadores', jugador, { auth: false }),
};
