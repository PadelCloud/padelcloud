import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ChevronLeft, Plus, Trophy } from 'lucide-react';
import Button from '../../../components/Button.jsx';
import EmptyState from '../../../components/EmptyState.jsx';
import PageHeader from '../../../components/PageHeader.jsx';
import Skeleton from '../../../components/Skeleton.jsx';
import { useToast } from '../../../components/Toaster.jsx';
import { useAuth } from '../../../auth/AuthProvider.jsx';
import NotFoundPage from '../../../pages/NotFoundPage.jsx';
import useAsync from '../../../hooks/useAsync.js';
import { datosDe, partidosApi } from '../api.js';
import ErrorPartido from '../components/ErrorPartido.jsx';
import { errorAlRegistrar } from '../errores.js';
import { nombresPareja, puedeGestionar, puedeRegistrarResultado } from '../partido.js';
import { leerResultado, MAX_SETS, parejasPosibles, SET_VACIO } from '../resultado.js';

const PAREJAS = ['pareja1', 'pareja2'];

async function cargar(id) {
  const partido = await partidosApi.get(id);
  return { partido, ...(await datosDe([partido])) };
}

function ElegirParejas({ opciones, elegida, nombreDe, onElegir }) {
  return (
    <fieldset className="options">
      <legend className="h3">¿Quién jugó con quién?</legend>
      {opciones.map((ids, i) => (
        <label className="option" key={ids.join()}>
          <input type="radio" name="parejas" checked={i === elegida} onChange={() => onElegir(i)} />
          <span><b>{nombresPareja(ids.slice(0, 2), nombreDe)}</b> contra <b>{nombresPareja(ids.slice(2), nombreDe)}</b></span>
        </label>
      ))}
    </fieldset>
  );
}

function FilaSet({ numero, set, nombres, error, onChange, onQuitar }) {
  return (
    <div>
      <div className="set-row">
        <span className="small muted">Set {numero}</span>
        {PAREJAS.map((pareja, i) => (
          <input
            key={pareja}
            className="input num"
            inputMode="numeric"
            maxLength={2}
            value={set[pareja]}
            onChange={(e) => onChange({ ...set, [pareja]: e.target.value })}
            aria-label={`Set ${numero}, juegos de ${nombres[i]}`}
            aria-invalid={error ? true : undefined}
          />
        ))}
        {onQuitar && <Button size="sm" variant="quiet" onClick={onQuitar}>Quitar</Button>}
      </div>
      {error && <p className="set-error" role="alert">{error}</p>}
    </div>
  );
}

function Marcador({ sets, nombres, errores, onChange }) {
  const cambiar = (i, set) => onChange(sets.map((s, j) => (j === i ? set : s)));
  return (
    <fieldset className="options">
      <legend className="h3">Resultado</legend>
      <div className="set-row set-head small"><span />{nombres.map((n) => <b key={n}>{n}</b>)}</div>
      {sets.map((set, i) => (
        <FilaSet
          key={i}
          numero={i + 1}
          set={set}
          nombres={nombres}
          error={errores[i]}
          onChange={(s) => cambiar(i, s)}
          onQuitar={sets.length > 1 && i === sets.length - 1 ? () => onChange(sets.slice(0, -1)) : undefined}
        />
      ))}
      {sets.length < MAX_SETS && (
        <div><Button size="sm" variant="ghost" icon={Plus} onClick={() => onChange([...sets, SET_VACIO])}>Añadir set</Button></div>
      )}
      <p className="small muted">Si se acabó la hora a mitad de un set, apúntalo como quedó: solo puede ser el último.</p>
    </fieldset>
  );
}

function Formulario({ partido, jugadores, onGuardado }) {
  const nombreDe = (id) => jugadores[id]?.nombre ?? 'Jugador';
  const opciones = parejasPosibles(partido.jugadores);
  const [elegida, setElegida] = useState(0);
  const [sets, setSets] = useState([SET_VACIO, SET_VACIO]);
  const [enviado, setEnviado] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const orden = opciones[elegida];
  const nombres = [nombresPareja(orden.slice(0, 2), nombreDe), nombresPareja(orden.slice(2), nombreDe)];
  const leido = leerResultado(sets);

  async function guardar(e) {
    e.preventDefault();
    setEnviado(true);
    if (!leido.sets) return;
    setSaving(true);
    setError(null);
    try {
      onGuardado(await partidosApi.registrarResultado(partido, { jugadores: orden, resultado: leido.sets }));
    } catch (err) {
      setError(errorAlRegistrar(err));
      setSaving(false);
    }
  }

  return (
    <form className="card pad form match-form" onSubmit={guardar} noValidate>
      <ElegirParejas opciones={opciones} elegida={elegida} nombreDe={nombreDe} onElegir={setElegida} />
      <Marcador sets={sets} nombres={nombres} errores={(enviado && leido.errores) || []} onChange={setSets} />
      {leido.sets && <p className="match-winner"><Trophy className="ic" aria-hidden="true" />Ganan {nombres[leido.ganadora]}</p>}
      {enviado && leido.general && <p className="set-error" role="alert">{leido.general}</p>}
      <ErrorPartido error={error} />
      <div>
        <Button type="submit" variant="court" loading={saving}>Guardar resultado</Button>
        <p className="tiny muted match-hint">Cambia el ELO de los cuatro jugadores y después no se puede corregir.</p>
      </div>
    </form>
  );
}

/** Por qué no se puede registrar todavía (o ya) el resultado */
function motivo(partido, user) {
  if (!puedeGestionar(partido, user)) return 'Solo puede hacerlo quien organiza el partido o el club.';
  if (partido.estado === 'jugado') return 'Este partido ya tiene su resultado.';
  if (partido.estado === 'completo') return 'Podrás hacerlo cuando empiece el partido.';
  return 'Hace falta que el partido esté completo, con 4 jugadores.';
}

/** Registrar el resultado: el organizador o el admin_club del club, cuando el partido ya ha empezado */
export default function ResultadoPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const { data, error, reload } = useAsync(() => cargar(id), [id]);

  if (error?.status === 404 || error?.status === 400) return <NotFoundPage />;

  function guardado(partido) {
    toast('Resultado guardado', partido.eloPendiente ? 'El ELO se actualizará en unos minutos' : 'El ELO de los jugadores ya está calculado', 'ok');
    navigate(`/partidos/${id}`, { replace: true });
  }

  return (
    <>
      <Link className="back" to={`/partidos/${id}`}><ChevronLeft className="ic ic-sm" aria-hidden="true" />Partido</Link>
      <PageHeader title="Registrar resultado" />
      {error ? (
        <ErrorPartido error={error} onRetry={reload} />
      ) : !data ? (
        <Skeleton height={320} />
      ) : puedeRegistrarResultado(data.partido, user) ? (
        <Formulario partido={data.partido} jugadores={data.jugadores} onGuardado={guardado} />
      ) : (
        <div className="card"><EmptyState icon={Trophy} title="No se puede registrar el resultado">{motivo(data.partido, user)}</EmptyState></div>
      )}
    </>
  );
}
