import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { UserPlus } from 'lucide-react';
import Brand from '../../../layout/Brand.jsx';
import CourtArt from '../../../components/CourtArt.jsx';
import Button from '../../../components/Button.jsx';
import Field from '../../../components/Field.jsx';
import Segmented from '../../../components/Segmented.jsx';
import ErrorNotice from '../../../components/ErrorNotice.jsx';
import { homeFor, useAuth } from '../../../auth/AuthProvider.jsx';
import { jugadoresApi } from '../api.js';

const ROLES = [
  { value: 'jugador', label: 'Juego al pádel' },
  { value: 'admin_club', label: 'Gestiono un club' },
];

const POSICIONES = [
  { value: 'indiferente', label: 'Me da igual' },
  { value: 'drive', label: 'Drive' },
  { value: 'reves', label: 'Revés' },
];

export default function RegistroPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ rol: 'jugador', nombre: '', email: '', password: '', nivel: '3', ciudad: '', posicion: 'indiferente' });
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e?.target ? e.target.value : e }));
  const fieldError = (k) => error?.fieldError?.(k);
  const esJugador = form.rol === 'jugador';

  if (user) return <Navigate to={homeFor(user)} replace />;

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const email = form.email.trim();
    const cuenta = { rol: form.rol, nombre: form.nombre.trim(), email, password: form.password };
    const juego = { nivel: Number(form.nivel), ciudad: form.ciudad.trim(), posicion: form.posicion };
    try {
      await jugadoresApi.create(esJugador ? { ...cuenta, ...juego } : cuenta);
      navigate(homeFor(await login(email, form.password)), { replace: true });
    } catch (err) {
      setError(err);
      setSaving(false);
    }
  };

  const ready = form.nombre.trim() && form.email.trim() && form.password && (!esJugador || (form.ciudad.trim() && form.nivel));

  return (
    <section className="login">
      <div className="login-art">
        <Brand to="/login" />
        <div className="login-court">
          <CourtArt turf="blue" label="Pista de pádel" />
        </div>
        <div className="login-copy">
          <h1 className="display">
            Crea tu cuenta y <em>encuentra con quién jugar</em>.
          </h1>
          <p>Con tu nivel y tu ciudad te proponemos partidos que encajan contigo. Si gestionas un club, después lo das de alta desde tu panel.</p>
        </div>
      </div>

      <div className="login-form-wrap">
        <form className="login-form" onSubmit={submit} noValidate>
          <h2 className="h2">Crea tu cuenta</h2>
          <ErrorNotice error={error} />
          <Segmented label="Tipo de cuenta" options={ROLES} value={form.rol} onChange={set('rol')} block />
          <Field label="Nombre" error={fieldError('nombre')}>
            {(p) => <input {...p} className="input" value={form.nombre} onChange={set('nombre')} autoComplete="name" required minLength={2} maxLength={80} />}
          </Field>
          <Field label="Email" error={fieldError('email')}>
            {(p) => <input {...p} className="input" type="email" value={form.email} onChange={set('email')} placeholder="tu@email.com" autoComplete="email" required />}
          </Field>
          <Field label="Contraseña" error={fieldError('password')} help="Al menos 8 caracteres.">
            {(p) => <input {...p} className="input" type="password" value={form.password} onChange={set('password')} autoComplete="new-password" required minLength={8} />}
          </Field>
          {esJugador && (
            <>
              <div className="field-grid">
                <Field label="Nivel" error={fieldError('nivel')} help="De 1 (empiezas) a 7.">
                  {(p) => <input {...p} className="input" type="number" min={1} max={7} step={0.5} value={form.nivel} onChange={set('nivel')} required />}
                </Field>
                <Field label="Ciudad" error={fieldError('ciudad')}>
                  {(p) => <input {...p} className="input" value={form.ciudad} onChange={set('ciudad')} placeholder="Sevilla" autoComplete="address-level2" required maxLength={80} />}
                </Field>
              </div>
              <div className="field">
                <label>Posición</label>
                <Segmented label="Posición" options={POSICIONES} value={form.posicion} onChange={set('posicion')} block />
              </div>
            </>
          )}

          <Button type="submit" variant="court" block loading={saving} icon={UserPlus} disabled={!ready}>
            Crear cuenta
          </Button>
          <p className="hint">
            ¿Ya tienes cuenta? <Link to="/login">Entra</Link>
          </p>
        </form>
      </div>
    </section>
  );
}
