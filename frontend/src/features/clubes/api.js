// Cliente del servicio Clubes/Pistas (P2) a través del API Gateway.
import { api, request } from '../../api/client.js';

// Los listados van paginados (comunicacion.md §2): ?limit= (20 por defecto, máximo 100), ?offset= y X-Total-Count.
export const PAGE_SIZE = 20;
const MAX_LIMIT = 100;

async function page(path, query) {
  const { data, headers } = await request('GET', path, { query, auth: false });
  return { items: data, total: Number(headers.get('X-Total-Count') ?? data.length) };
}

/** Todas las páginas de un listado. Para si una llega vacía: se ha borrado algo entre medias */
async function allPages(path) {
  const items = [];
  let total = Infinity;
  while (items.length < total) {
    const res = await page(path, { limit: MAX_LIMIT, offset: items.length });
    if (res.items.length === 0) break;
    items.push(...res.items);
    total = res.total;
  }
  return items;
}

export const clubesApi = {
  /** Una página del listado; cerca = { lat, lng } ordena por distancia y pone primero a los Premium */
  list: ({ cerca, q, limit, offset } = {}) =>
    page('/clubes', { q, limit, offset, cerca: cerca ? `${cerca.lat.toFixed(5)},${cerca.lng.toFixed(5)}` : undefined }),
  get: (id) => api.get(`/clubes/${id}`, { auth: false }),
  create: (club) => api.post('/clubes', club),
  update: (id, club) => api.put(`/clubes/${id}`, club),
  remove: (id) => api.delete(`/clubes/${id}`),

  /** Todas las pistas del club (un Premium puede tener más de las que caben en una página) */
  pistas: (clubId) => allPages(`/clubes/${clubId}/pistas`),
  createPista: (clubId, pista) => api.post(`/clubes/${clubId}/pistas`, pista),
  updatePista: (clubId, pistaId, pista) => api.put(`/clubes/${clubId}/pistas/${pistaId}`, pista),
  removePista: (clubId, pistaId) => api.delete(`/clubes/${clubId}/pistas/${pistaId}`),

  /** Fotos en R2: el servicio da una URL prefirmada, el navegador sube el fichero directamente (ver fotos.js) */
  createFoto: (clubId, { contentType, tamano, nombre }) => api.post(`/clubes/${clubId}/fotos`, { contentType, tamano, nombre }),
  removeFoto: (clubId, fotoId) => api.delete(`/clubes/${clubId}/fotos/${fotoId}`),

  suscripcion: (clubId) => api.get(`/clubes/${clubId}/suscripcion`),
  updateSuscripcion: (clubId, { plan, addOns }) => api.put(`/clubes/${clubId}/suscripcion`, { plan, addOns }),
};

/** Sube el fichero a la URL prefirmada de R2 (en modo mock la URL es blob: y no se sube nada) */
export async function uploadToS3(uploadUrl, file) {
  if (!uploadUrl || uploadUrl.startsWith('mock:')) return;
  const res = await fetch(uploadUrl, { method: 'PUT', body: file, headers: { 'Content-Type': file.type } });
  if (!res.ok) throw new Error('No se pudo subir la foto');
}
