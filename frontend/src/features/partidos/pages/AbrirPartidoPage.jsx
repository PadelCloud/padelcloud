import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { CalendarPlus, ChevronLeft, Lock } from 'lucide-react';
import Button from '../../../components/Button.jsx';
import EmptyState from '../../../components/EmptyState.jsx';
import Field from '../../../components/Field.jsx';
import PageHeader from '../../../components/PageHeader.jsx';
import Skeleton from '../../../components/Skeleton.jsx';
import { useToast } from '../../../components/Toaster.jsx';
import { useAuth } from '../../../auth/AuthProvider.jsx';
import useAsync from '../../../hooks/useAsync.js';
import { hasFeature } from '../../../plan/plans.js';
import { formatDate, formatTime } from '../../../utils/format.js';
import { clubesConPistas, misReservas, partidosApi } from '../api.js';
import ErrorPartido from '../components/ErrorPartido.jsx';
import { errorAlAbrir } from '../errores.js';
import { formatNivel, NIVELES } from '../nivel.js';
import { plazasLibres, reservasParaAbrir } from '../partido.js';

const CUALQUIERA = '';

async function cargar(userId) {
  const reservas = reservasParaAbrir(await misReservas(), userId);
  return { reservas, lugares: await clubesConPistas(reservas.map((r) => r.clubId)) };
}

/** Sin plan (SPACE o Clubes no responden) no se bloquea nada: lo comprueba el servicio al abrir */
const sinMatchmaking = (lugar) => Boolean(lugar?.club.plan) && !hasFeature(lugar.club.plan, 'matchmaking');

const cuando = (r) => `${formatDate(r.inicio, { weekday: 'long', day: 'numeric', month: 'long' })} · ${formatTime(r.inicio)} – ${formatTime(r.fin)}`;

function plazasTexto(reserva) {
  const libres = plazasLibres(reserva);
  if (libres === 0) return 'Ya sois 4';
  return libres === 1 ? '1 libre' : `${libres} libres`;
}

function ElegirReserva({ reservas, lugares, elegida, onElegir }) {
  return (
    <fieldset className="options">
      <legend className="h3">Elige una de tus reservas</legend>
      {reservas.map((r) => {
        const lugar = lugares[r.clubId];
        return (
          <label className="option" key={r.id}>
            <input type="radio" name="reserva" value={r.id} checked={r.id === elegida?.id} onChange={() => onElegir(r.id)} />
            <span className="grow">
              <b className="num match-when">{cuando(r)}</b>
              <span className="small muted">
                {lugar?.club.nombre ?? 'Club'} · {lugar?.pistas.find((p) => p.id === r.pistaId)?.nombre ?? 'Pista'}
                {sinMatchmaking(lugar) && ' · sin emparejamiento por nivel'}
              </span>
            </span>
            <span className="chip">{plazasTexto(r)}</span>
          </label>
        );
      })}
    </fieldset>
  );
}

function ElegirNivel({ bloqueado, nivel, onNivel }) {
  if (bloqueado) {
    return (
      <div className="lock">
        <Lock className="ic" aria-hidden="true" />
        <div>El plan de este club no incluye el emparejamiento por nivel. Puedes abrir el partido, pero será para cualquier nivel.</div>
      </div>
    );
  }
  return (
    <Field label="Nivel que buscas" help="Podrán unirse jugadores de hasta medio punto por encima o por debajo. Si eliges «Cualquiera», el partido solo sale en «Todos».">
      {(control) => (
        <select className="select" value={nivel} onChange={(e) => onNivel(e.target.value)} {...control}>
          <option value={CUALQUIERA}>Cualquiera</option>
          {NIVELES.map((n) => <option key={n} value={n}>Nivel {formatNivel(n)}</option>)}
        </select>
      )}
    </Field>
  );
}

function Formulario({ data, inicial, onAbierto, onFallo }) {
  const [reservaId, setReservaId] = useState(inicial);
  const [nivel, setNivel] = useState(CUALQUIERA);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const { reservas, lugares } = data;
  const reserva = reservas.find((r) => r.id === reservaId) ?? reservas[0];
  const bloqueado = sinMatchmaking(lugares[reserva.clubId]);

  async function abrir(e) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const nivelObjetivo = bloqueado || nivel === CUALQUIERA ? undefined : Number(nivel);
      onAbierto(await partidosApi.abrir({ reservaId: reserva.id, nivelObjetivo }));
    } catch (err) {
      setError(errorAlAbrir(err));
      setSaving(false);
      if (err.status === 409) onFallo(); // La reserva ha cambiado: se vuelven a leer.
    }
  }

  return (
    <form className="card pad form match-form" onSubmit={abrir}>
      <ElegirReserva reservas={reservas} lugares={lugares} elegida={reserva} onElegir={setReservaId} />
      <ElegirNivel bloqueado={bloqueado} nivel={nivel} onNivel={setNivel} />
      <ErrorPartido error={error} />
      <div><Button type="submit" variant="court" loading={saving}>Abrir partido</Button></div>
    </form>
  );
}

/** Abrir un partido desde una reserva mía: /partidos/nuevo?reservaId= (la reserva es opcional) */
export default function AbrirPartidoPage() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { data, error, reload } = useAsync(() => cargar(user.sub), [user.sub]);

  function abierto(partido) {
    const completo = partido.estado === 'completo';
    toast(completo ? 'Partido completo' : 'Partido abierto', completo ? 'Ya sois 4 jugadores' : 'Ya se puede unir gente', 'ok');
    navigate(`/partidos/${partido.id}`, { replace: true });
  }

  return (
    <>
      <Link className="back" to="/partidos"><ChevronLeft className="ic ic-sm" aria-hidden="true" />Partidos</Link>
      <PageHeader title="Abrir partido">Los huecos libres de tu reserva quedan abiertos para otros jugadores.</PageHeader>
      {error ? (
        <ErrorPartido error={error} onRetry={reload} />
      ) : !data ? (
        <Skeleton height={260} />
      ) : data.reservas.length === 0 ? (
        <div className="card">
          <EmptyState icon={CalendarPlus} title="No tienes reservas para abrir un partido" actions={<Link className="btn btn-court" to="/clubes"><span className="lbl">Reservar pista</span></Link>}>
            Hace falta una reserva tuya, que no haya empezado y que no tenga ya un partido.
          </EmptyState>
        </div>
      ) : (
        <Formulario data={data} inicial={params.get('reservaId')} onAbierto={abierto} onFallo={reload} />
      )}
    </>
  );
}
