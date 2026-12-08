export const NIVELES = Array.from({ length: 13 }, (_, i) => String(1 + i / 2));

export const POSICIONES = [
  { value: 'indiferente', label: 'Me da igual' },
  { value: 'drive', label: 'Drive' },
  { value: 'reves', label: 'Revés' },
];

const POSICION_TEXTO = { indiferente: 'Cualquier lado', drive: 'Drive', reves: 'Revés' };

export const posicionTexto = (posicion) => POSICION_TEXTO[posicion] ?? posicion;

export const formatNivel = (nivel) => String(nivel).replace('.', ',');

const DIAS = ['', 'L', 'M', 'X', 'J', 'V', 'S', 'D'];

function diasTexto(dias) {
  if (dias.length === 7) return 'Todos los días';
  const sorted = [...dias].sort((a, b) => a - b);
  const seguidos = sorted.every((d, i) => i === 0 || d === sorted[i - 1] + 1);
  return seguidos && sorted.length > 2 ? `${DIAS[sorted[0]]}–${DIAS[sorted.at(-1)]}` : sorted.map((d) => DIAS[d]).join(', ');
}

export function disponibilidadTexto(franjas) {
  if (!franjas?.length) return 'Sin indicar';
  return franjas.map((f) => `${diasTexto(f.dias)} ${f.apertura}–${f.cierre}`).join(' · ');
}
