import Field from '../../../components/Field.jsx';
import ErrorNotice from '../../../components/ErrorNotice.jsx';
import { erroresHorario } from '../horario.js';
import { sinDetallesInternos } from '../errores.js';

/** Campos del club del alta y de la edición, con el error de la API (formato común) */
export default function ClubFields({ form, setForm, error }) {
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const horario = erroresHorario(error);
  return (
    <>
      <ErrorNotice error={sinDetallesInternos(error)} />
      <Field label="Nombre del club" error={error?.fieldError?.('nombre')}>
        {(p) => <input {...p} className="input" value={form.nombre} onChange={set('nombre')} placeholder="Club Pádel Triana" required minLength={3} />}
      </Field>
      <Field label="Dirección" error={error?.fieldError?.('direccion')} help="Con la dirección calculamos la ubicación para «clubes cerca».">
        {(p) => <input {...p} className="input" value={form.direccion} onChange={set('direccion')} placeholder="Calle, número y ciudad" required minLength={5} autoComplete="street-address" />}
      </Field>
      <div className="field-grid">
        <Field label="Abre" error={horario.apertura}>
          {(p) => <input {...p} className="input" type="time" value={form.apertura} onChange={set('apertura')} required />}
        </Field>
        <Field label="Cierra" error={horario.cierre}>
          {(p) => <input {...p} className="input" type="time" value={form.cierre} onChange={set('cierre')} required />}
        </Field>
      </div>
    </>
  );
}
