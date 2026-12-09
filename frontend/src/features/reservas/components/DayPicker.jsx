import { Lock } from 'lucide-react';

/** Fila de días (como dayChips del mockup). Los que pasan de la antelación del plan, bloqueados. */
export default function DayPicker({ days, value, antelacion, onChange }) {
  return (
    <div className="days" role="group" aria-label="Elige día">
      {days.map((d) => {
        const off = d.i > antelacion;
        return (
          <button
            key={d.i}
            type="button"
            className="day"
            aria-pressed={value === d.i}
            disabled={off}
            title={off ? 'Fuera de la antelación que permite el club' : undefined}
            onClick={() => onChange(d.i)}
          >
            <span className="w">{d.w}</span>
            <span className="n">{d.n}</span>
            <span className="m">{d.m}</span>
            <span className="lock-ic">{off && <Lock className="ic" aria-hidden="true" />}</span>
          </button>
        );
      })}
    </div>
  );
}
