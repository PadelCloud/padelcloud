import { Check, CloudRain, Trophy, X } from 'lucide-react';
import { formatNivel } from '../nivel.js';
import { haEmpezado } from '../partido.js';

export function NivelChip({ nivel }) {
  return <span className="chip chip-court">{nivel == null ? 'Cualquier nivel' : `Nivel ${formatNivel(nivel)}`}</span>;
}

/** El estado, dicho para el usuario: uno abierto que ya ha empezado es que no se llenó */
export function EstadoChip({ partido }) {
  const { estado } = partido;
  if (estado === 'jugado') return <span className="chip chip-ok"><Trophy className="ic" aria-hidden="true" />Jugado</span>;
  if (estado === 'cancelado') return <span className="chip"><X className="ic" aria-hidden="true" />Cancelado</span>;
  if (estado === 'aplazado') return <span className="chip chip-rain"><CloudRain className="ic" aria-hidden="true" />Aplazado</span>;
  const empezado = haEmpezado(partido);
  if (estado === 'completo') {
    return empezado
      ? <span className="chip chip-warn">Falta el resultado</span>
      : <span className="chip chip-ok"><Check className="ic" aria-hidden="true" />Completo</span>;
  }
  return empezado ? <span className="chip">No se completó</span> : <span className="chip chip-ball">Buscando gente</span>;
}
