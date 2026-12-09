import { Check, House, Sun } from 'lucide-react';
import CourtArt from '../../../components/CourtArt.jsx';
import { overlaps, SLOTS, slotRange } from '../horario.js';

export function Legend() {
  return (
    <div className="legend">
      <span><i />Libre</span>
      <span><i className="busy" />Ocupada</span>
      <span><i className="mine" />Tuya</span>
    </div>
  );
}

/** Estado de una franja: mine (tuya), busy (ocupada o ya pasada) o libre */
function estadoFranja(pistaId, range, ocupacion, now) {
  const choques = ocupacion.filter((o) => o.pistaId === pistaId && overlaps(o, range));
  if (choques.some((o) => o.tuya)) return 'mine';
  if (choques.length > 0 || range.inicio <= now) return 'busy';
  return '';
}

/** Pistas × franjas del día (como slotGrid del mockup). onPick({ pista, inicio, fin }) */
export default function SlotGrid({ pistas, date, ocupacion, turf, onPick }) {
  const now = new Date();
  return (
    <div className="slots-scroll">
      <div className="slots" style={{ '--n': SLOTS.length }}>
        <div className="hd" />
        {SLOTS.map((t) => <div className="hd" key={t}>{t}</div>)}
        {pistas.map((p) => [
          <div className="pista" key={p.id}>
            <div className="mini"><CourtArt turf={turf} tipo={p.tipo} label={p.nombre} /></div>
            <div className="grow">
              <b>{p.nombre}</b>
              <span>
                {p.exterior ? <Sun className="ic" aria-hidden="true" /> : <House className="ic" aria-hidden="true" />}
                {p.exterior ? 'Exterior' : 'Cubierta'} · {p.precioHora} €/h
              </span>
            </div>
          </div>,
          ...SLOTS.map((t) => {
            const range = slotRange(date, t);
            const estado = estadoFranja(p.id, range, ocupacion, now);
            return (
              <button
                key={`${p.id}-${t}`}
                type="button"
                className={`slot ${estado}`}
                disabled={estado !== ''}
                aria-label={`${p.nombre}, ${t}${estado === 'busy' ? ', ocupada' : ''}${estado === 'mine' ? ', tuya' : ''}`}
                onClick={() => onPick({ pista: p, ...range })}
              >
                {estado === 'mine' ? <><Check className="ic" aria-hidden="true" />Tuya</> : estado === 'busy' ? 'Ocupada' : t}
              </button>
            );
          }),
        ])}
      </div>
    </div>
  );
}
