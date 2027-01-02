import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Save, Trash2 } from 'lucide-react';
import PageHeader from '../../../components/PageHeader.jsx';
import Button from '../../../components/Button.jsx';
import HoldButton from '../../../components/HoldButton.jsx';
import Field from '../../../components/Field.jsx';
import ErrorNotice from '../../../components/ErrorNotice.jsx';
import Skeleton from '../../../components/Skeleton.jsx';
import { useToast } from '../../../components/Toaster.jsx';
import { useAuth } from '../../../auth/AuthProvider.jsx';
import useAsync from '../../../hooks/useAsync.js';
import { jugadoresApi } from '../api.js';
import Disponibilidad from '../components/Disponibilidad.jsx';
import DatosJuego from '../components/DatosJuego.jsx';
import FormError from '../components/FormError.jsx';
import { formatNivel } from '../jugador.js';

const formFrom = (j) => ({
  nombre: j.nombre,
  email: j.email,
  password: '',
  nivel: String(j.nivel ?? ''),
  ciudad: j.ciudad ?? '',
  posicion: j.posicion ?? 'indiferente',
  disponibilidad: j.disponibilidad ?? [],
});

function toBody(form, esJugador) {
  const body = { nombre: form.nombre.trim(), email: form.email.trim() };
  if (esJugador) Object.assign(body, { nivel: Number(form.nivel), ciudad: form.ciudad.trim(), posicion: form.posicion, disponibilidad: form.disponibilidad });
  if (form.password) body.password = form.password;
  return body;
}

function PerfilForm({ jugador, onSaved }) {
  const [form, setForm] = useState(() => formFrom(jugador));
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const { refresh } = useAuth();
  const esJugador = jugador.rol === 'jugador';
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e?.target ? e.target.value : e }));
  const fieldError = (k) => error?.fieldError?.(k);

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const updated = await jugadoresApi.update(jugador.id, toBody(form, esJugador));
      onSaved(updated);
      setForm(formFrom(updated));
      toast('Perfil guardado');
      if (updated.nombre !== jugador.nombre) await refresh().catch(() => {});
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="card pad form" onSubmit={submit} noValidate>
      <h2 className="h2">Tus datos</h2>
      <FormError error={error} />
      <div className="field-grid">
        <Field label="Nombre" error={fieldError('nombre')}>
          {(p) => <input {...p} className="input" value={form.nombre} onChange={set('nombre')} autoComplete="name" required minLength={2} maxLength={30} />}
        </Field>
        <Field label="Email" error={fieldError('email')}>
          {(p) => <input {...p} className="input" type="email" value={form.email} onChange={set('email')} autoComplete="email" required maxLength={254} />}
        </Field>
      </div>
      {esJugador && (
        <>
          <DatosJuego form={form} set={set} fieldError={fieldError} />
          <Disponibilidad value={form.disponibilidad} onChange={set('disponibilidad')} fieldError={fieldError} />
        </>
      )}
      <Field label="Nueva contraseña" error={fieldError('password')} help="Déjala vacía para mantener la actual. Al menos 8 caracteres.">
        {(p) => <input {...p} className="input" type="password" value={form.password} onChange={set('password')} autoComplete="new-password" minLength={8} />}
      </Field>
      <div>
        <Button type="submit" variant="court" icon={Save} loading={saving}>
          Guardar cambios
        </Button>
      </div>
    </form>
  );
}

function BorrarCuenta({ id, clubId, onClubPendiente }) {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState(null);

  const borrar = async () => {
    setError(null);
    try {
      await jugadoresApi.remove(id);
      logout();
      navigate('/login', { replace: true });
    } catch (err) {
      setError(err);
      if (err.code === 'CONFLICT') onClubPendiente();
    }
  };

  if (clubId) {
    return (
      <section className="card pad form">
        <h2 className="h2">Borrar la cuenta</h2>
        <p className="small muted">Antes tienes que dar de baja tu club. Después podrás borrar tu cuenta desde aquí.</p>
        <div>
          <Link className="btn btn-ghost btn-sm" to="/club"><span className="lbl">Ir al panel del club</span></Link>
        </div>
      </section>
    );
  }

  return (
    <section className="card pad form">
      <h2 className="h2">Borrar la cuenta</h2>
      <p className="small muted">Se borran tu perfil y tus datos. No se puede deshacer.</p>
      <ErrorNotice error={error} />
      <div>
        <HoldButton icon={Trash2} onConfirm={borrar}>
          Borrar mi cuenta
        </HoldButton>
      </div>
    </section>
  );
}

export default function PerfilPage() {
  const { user } = useAuth();
  const { data, error, loading, reload, setData } = useAsync(() => jugadoresApi.get(user.sub), [user.sub]);

  if (loading && !data) return <Skeleton height={420} />;
  if (error) return <ErrorNotice error={error} onRetry={reload} />;

  const resumen = data.rol === 'jugador' ? `Nivel ${formatNivel(data.nivel)} · ELO ${data.elo} · ${data.ciudad}` : 'Cuenta de gestor de club';

  return (
    <>
      <PageHeader title="Mi perfil">{resumen}</PageHeader>
      <div className="perfil-grid">
        <PerfilForm jugador={data} onSaved={setData} />
        <BorrarCuenta id={data.id} clubId={data.clubId} onClubPendiente={reload} />
      </div>
    </>
  );
}
