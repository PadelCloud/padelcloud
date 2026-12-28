// Funciones puras sobre los jugadores de una reserva (sin React ni peticiones).

/** Sin mayúsculas ni tildes, como la búsqueda por ciudad de Jugadores: «Álvarez» → «alvarez» */
export const normalizar = (texto = '') => texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Jugadores cuyo nombre contiene `texto` (sin distinguir mayúsculas ni tildes) */
export function filtrarPorNombre(jugadores, texto = '') {
  const buscado = normalizar(texto.trim());
  return buscado ? jugadores.filter((j) => normalizar(j.nombre).includes(buscado)) : jugadores;
}

/** «Tú, Pablo y Ana»; los que aún no tienen nombre se cuentan: «Tú y 2 jugadores más» */
export function quienJuega(otros, nombres = {}) {
  if (otros.length === 0) return 'Solo tú';
  const conNombre = otros.map((id) => nombres[id]).filter(Boolean);
  const sinNombre = otros.length - conNombre.length;
  const partes = ['Tú', ...conNombre.map((n) => n.split(' ')[0])];
  if (sinNombre > 0) partes.push(`${sinNombre} ${sinNombre === 1 ? 'jugador más' : 'jugadores más'}`);
  return `${partes.slice(0, -1).join(', ')} y ${partes.at(-1)}`;
}
