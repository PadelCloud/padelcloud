import { Check, House, Sun } from 'lucide-react';
import CourtArt from '../../../components/CourtArt.jsx';
import { overlaps, slotRange } from '../horario.js';

export function Legend() {
  return (
    <div className="legend">
      <span><i />Libre</span>
      <span><i className="busy" />Ocupada</span>
      <span><i className="mine" />Tuya</span>
    </div>
  );
}

/** Ficha corta de la pista elegida, encima de las horas */
export function PistaResumen({ pista, turf }) {
  return (
    <div className="pista-resumen">
      <div className="mini"><CourtArt turf={turf} tipo={pista.tipo} label={pista.nombre} /></div>
      <div className="grow">
        <b>{pista.nombre}</b>
        <span>
          {pista.exterior ? <Sun className="ic" aria-hidden="true" /> : <House className="ic" aria-hidden="true" />}
          {pista.exterior ? 'Exterior' : 'Cubierta'} · {pista.tipo === 'muro' ? 'Muro' : 'Cristal'} · {pista.precioHora} €/h
        </span>
      </div>
    </div>
  );
}

/** Estado de una franja: mine (tuya), busy (ocupada) o libre. Las pasadas ni se pintan. */
function estadoFranja(pistaId, range, ocupacion) {
  const choques = ocupacion.filter((o) => o.pistaId === pistaId && overlaps(o, range));
  if (choques.some((o) => o.tuya)) return 'mine';
  if (choques.length > 0) return 'busy';
  return '';
}

/** Horas de inicio del día de una pista (libre si cabe la duración elegida), en una cuadrícula que salta de línea. onPick({ pista, inicio, fin }) */
export default function SlotGrid({ pista, franjas, duracion, date, ocupacion, onPick }) {
  return (
    <div className="slots" role="group" aria-label={`Horas de ${pista.nombre}`}>
      {franjas.map((t) => {
        const range = slotRange(date, t, duracion);
        const estado = estadoFranja(pista.id, range, ocupacion);
        return (
          <button
            key={t}
            type="button"
            className={`slot ${estado}`}
            disabled={estado !== ''}
            aria-label={`${t}${estado === 'busy' ? ', ocupada' : ''}${estado === 'mine' ? ', tuya' : ''}`}
            onClick={() => onPick({ pista, ...range })}
          >
            {estado === 'mine' ? <><Check className="ic" aria-hidden="true" />{t}</> : t}
          </button>
        );
      })}
    </div>
  );
}
