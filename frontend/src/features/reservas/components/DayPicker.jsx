import { Lock } from 'lucide-react';

/**
 * Fila de días (como dayChips del mockup). Bloqueados: los que pasan de la antelación del
 * plan (con candado) y los días sin horas libres (el club no abre o ya han pasado todas).
 */
export default function DayPicker({ days, value, antelacion, abre, onChange }) {
  return (
    <div className="days" role="group" aria-label="Elige día">
      {days.map((d) => {
        const fueraDePlazo = d.i > antelacion;
        const cerrado = !abre(d.date);
        const off = fueraDePlazo || cerrado;
        return (
          <button
            key={d.i}
            type="button"
            className="day"
            aria-pressed={value === d.i}
            disabled={off}
            title={fueraDePlazo ? 'Fuera de la antelación que permite el club' : cerrado ? 'No quedan horas para reservar este día' : undefined}
            onClick={() => onChange(d.i)}
          >
            <span className="w">{d.w}</span>
            <span className="n">{d.n}</span>
            <span className="m">{d.m}</span>
            <span className="lock-ic">{fueraDePlazo && <Lock className="ic" aria-hidden="true" />}</span>
          </button>
        );
      })}
    </div>
  );
}
