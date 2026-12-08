import { Plus, Trash2 } from 'lucide-react';
import Button from '../../../components/Button.jsx';
import Field from '../../../components/Field.jsx';

const DIAS = [
  [1, 'L', 'Lunes'],
  [2, 'M', 'Martes'],
  [3, 'X', 'Miércoles'],
  [4, 'J', 'Jueves'],
  [5, 'V', 'Viernes'],
  [6, 'S', 'Sábado'],
  [7, 'D', 'Domingo'],
];

const NUEVA = { dias: [6, 7], apertura: '10:00', cierre: '13:00' };

export default function Disponibilidad({ value, onChange, fieldError }) {
  const update = (i, patch) => onChange(value.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  const toggleDia = (i, dia) => {
    const { dias } = value[i];
    update(i, { dias: dias.includes(dia) ? dias.filter((d) => d !== dia) : [...dias, dia].sort() });
  };

  return (
    <div className="field">
      <label>Disponibilidad</label>
      <span className="help">Cuándo sueles poder jugar. Te ayuda a encontrar partidos.</span>
      {value.map((franja, i) => (
        <div className="franja" key={i}>
          <div className="franja-head">
            <div className="dias" role="group" aria-label={`Días de la franja ${i + 1}`}>
              {DIAS.map(([dia, corto, largo]) => (
                <button key={dia} type="button" className="chip" aria-pressed={franja.dias.includes(dia)} aria-label={largo} onClick={() => toggleDia(i, dia)}>
                  {corto}
                </button>
              ))}
            </div>
            <button type="button" className="icon-btn" aria-label={`Quitar la franja ${i + 1}`} onClick={() => onChange(value.filter((_, j) => j !== i))}>
              <Trash2 className="ic" aria-hidden="true" />
            </button>
          </div>
          {fieldError(`disponibilidad.${i}.dias`) && <span className="err">{fieldError(`disponibilidad.${i}.dias`)}</span>}
          <div className="field-grid">
            <Field label="Desde" error={fieldError(`disponibilidad.${i}.apertura`)}>
              {(p) => <input {...p} className="input" type="time" value={franja.apertura} onChange={(e) => update(i, { apertura: e.target.value })} required />}
            </Field>
            <Field label="Hasta" error={fieldError(`disponibilidad.${i}.cierre`)}>
              {(p) => <input {...p} className="input" type="time" value={franja.cierre} onChange={(e) => update(i, { cierre: e.target.value })} required />}
            </Field>
          </div>
        </div>
      ))}
      <div>
        <Button size="sm" variant="ghost" icon={Plus} onClick={() => onChange([...value, NUEVA])}>
          Añadir franja
        </Button>
      </div>
    </div>
  );
}
