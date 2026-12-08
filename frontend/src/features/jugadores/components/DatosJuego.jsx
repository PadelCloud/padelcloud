import Field from '../../../components/Field.jsx';
import Segmented from '../../../components/Segmented.jsx';

const NIVELES = Array.from({ length: 13 }, (_, i) => String(1 + i / 2));

const POSICIONES = [
  { value: 'indiferente', label: 'Me da igual' },
  { value: 'drive', label: 'Drive' },
  { value: 'reves', label: 'Revés' },
];

export default function DatosJuego({ form, set, fieldError }) {
  const niveles = NIVELES.includes(form.nivel) ? NIVELES : [...NIVELES, form.nivel].sort((a, b) => a - b);
  return (
    <>
      <div className="field-grid">
        <Field label="Nivel" error={fieldError('nivel')} help="1 si empiezas, 7 si compites.">
          {(p) => (
            <select {...p} className="select" value={form.nivel} onChange={set('nivel')} required>
              {niveles.map((n) => (
                <option key={n} value={n}>{n.replace('.', ',')}</option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Ciudad" error={fieldError('ciudad')}>
          {(p) => <input {...p} className="input" value={form.ciudad} onChange={set('ciudad')} placeholder="Sevilla" autoComplete="address-level2" required minLength={2} maxLength={30} />}
        </Field>
      </div>
      <div className="field">
        <label>Posición</label>
        <Segmented label="Posición" options={POSICIONES} value={form.posicion} onChange={set('posicion')} block />
      </div>
    </>
  );
}
