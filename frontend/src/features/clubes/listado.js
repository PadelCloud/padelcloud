// «Ver más clubes» del listado: la página siguiente se añade al listado con el que se pidió.

/** Añade `next` a `current` si sigue siendo `base`; si no (la búsqueda ha cambiado), deja `current` */
export function appendPage(current, base, next) {
  if (current !== base) return current;
  // Paginación por offset: si se da de alta o de baja un club entre dos páginas, una puede repetir uno
  const ids = new Set(current.items.map((c) => c.id));
  return { items: [...current.items, ...next.items.filter((c) => !ids.has(c.id))], total: next.total };
}

const IDLE = { loading: false, error: null };

/** Carga y error de «Ver más» solo si son del listado que se ve; los de una búsqueda anterior no cuentan */
export const loadMoreState = ({ base, loading, error }, data) => (base === data ? { loading, error } : IDLE);

/** ¿Quedan clubes por cargar? Sin datos (la primera carga ha fallado), no */
export const hasMore = (data) => (data?.items.length ?? 0) < (data?.total ?? 0);
