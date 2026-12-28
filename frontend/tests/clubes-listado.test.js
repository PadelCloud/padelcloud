import { describe, expect, it } from 'vitest';
import { appendPage, hasMore, loadMoreState } from '../src/features/clubes/listado.js';

const pagina = (ids, total) => ({ items: ids.map((id) => ({ id })), total });

// «Ver más clubes»: la página siguiente se añade al listado que se pidió, no a otro.
describe('appendPage (clubes)', () => {
  it('añade la página siguiente y actualiza el total', () => {
    const base = pagina(['a', 'b'], 4);
    expect(appendPage(base, base, pagina(['c', 'd'], 4))).toEqual(pagina(['a', 'b', 'c', 'd'], 4));
  });

  it('descarta la página si el listado ha cambiado mientras llegaba (otra búsqueda)', () => {
    const base = pagina(['a', 'b'], 4);
    const otro = pagina(['x'], 1);
    expect(appendPage(otro, base, pagina(['c'], 4))).toBe(otro);
  });

  it('no repite un club que ya está (se dio de alta o de baja otro club entre las dos páginas)', () => {
    const base = pagina(['a', 'b'], 3);
    expect(appendPage(base, base, pagina(['b', 'c'], 4)).items.map((c) => c.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('loadMoreState (clubes)', () => {
  it('vale para el listado con el que se pidió la página', () => {
    const data = pagina(['a'], 2);
    const err = new Error('503');
    expect(loadMoreState({ base: data, loading: false, error: err }, data)).toEqual({ loading: false, error: err });
  });

  it('el error o la carga de un listado anterior no se ven en el nuevo', () => {
    const viejo = pagina(['a'], 2);
    const nuevo = pagina(['x'], 1);
    expect(loadMoreState({ base: viejo, loading: true, error: new Error('503') }, nuevo)).toEqual({ loading: false, error: null });
  });
});

// Lo pidió Ángel en la revisión de #144: si la primera carga falla, useAsync deja data en undefined con el
// error puesto, y la página no puede romperse al decidir si muestra «Ver más clubes».
describe('hasMore (clubes)', () => {
  it('hay más si se han cargado menos clubes que el total', () => {
    expect(hasMore(pagina(['a', 'b'], 3))).toBe(true);
  });

  it('no hay más cuando están todos', () => {
    expect(hasMore(pagina(['a', 'b'], 2))).toBe(false);
  });

  it('la primera carga falla (sin datos): no hay más y no lanza', () => {
    expect(hasMore(undefined)).toBe(false);
  });
});
