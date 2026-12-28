import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { Building2, LogIn } from 'lucide-react';
import PageHeader from '../../../components/PageHeader.jsx';
import Button from '../../../components/Button.jsx';
import Notice from '../../../components/Notice.jsx';
import CourtArt from '../../../components/CourtArt.jsx';
import { useAuth } from '../../../auth/AuthProvider.jsx';
import { clubesApi } from '../api.js';
import { clubYaDadoDeAlta } from '../alta.js';
import ClubFields from '../components/ClubFields.jsx';
import { clubBody, clubForm } from '../clubForm.js';

/**
 * Alta del club de un admin_club que aún no tiene clubId (POST /clubes).
 * Clubes publica club.creado y Jugadores asigna el clubId: aparece en el JWT en el siguiente login.
 */
export default function AltaClubPage() {
  const { clubId, logout } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState(clubForm);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState(null);

  if (clubId) return <Navigate to="/club" replace />;

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      setCreated(await clubesApi.create(clubBody(form)));
    } catch (err) {
      // El club ya existe (p. ej. el primer intento se cortó por tiempo pero se creó): no es un error.
      if (clubYaDadoDeAlta(err)) setCreated({ yaExistia: true });
      else setError(err);
    } finally {
      setSaving(false);
    }
  };

  const relogin = () => {
    logout();
    navigate('/login', { replace: true });
  };

  if (created) {
    return (
      <section className="card pad" style={{ maxWidth: 620 }}>
        <div style={{ borderRadius: 12, overflow: 'hidden', maxWidth: 320, marginBottom: 18 }}><CourtArt turf="green" /></div>
        <h1 className="display h1">{created.yaExistia ? 'Tu club ya está en PadelCloud' : `${created.nombre} ya está en PadelCloud`}</h1>
        <p className="muted" style={{ margin: '10px 0 18px' }}>
          Empiezas con el plan Básico: 2 pistas y 3 fotos. Vuelve a entrar para gestionar tu club; tu cuenta tardará unos segundos en quedar asociada a él.
        </p>
        <Button variant="court" icon={LogIn} onClick={relogin}>Volver a entrar</Button>
      </section>
    );
  }

  return (
    <>
      <PageHeader title="Da de alta tu club">
        Tu cuenta de administrador aún no tiene club. Rellena los datos básicos; las pistas y las fotos las añades después.
      </PageHeader>
      <form className="card pad form" style={{ maxWidth: 620 }} onSubmit={submit} noValidate>
        <ClubFields form={form} setForm={setForm} error={error} />
        <Notice>Empiezas en el plan <b>Básico</b> (gratis). Puedes cambiar de plan cuando quieras desde Suscripción.</Notice>
        <div>
          <Button type="submit" variant="court" icon={Building2} loading={saving} disabled={!form.nombre.trim() || !form.direccion.trim()}>
            Dar de alta el club
          </Button>
        </div>
      </form>
    </>
  );
}
