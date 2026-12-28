import { useEffect, useState } from 'react';
import { Search, UserPlus } from 'lucide-react';
import Avatar from '../../../components/Avatar.jsx';
import Button from '../../../components/Button.jsx';
import Drawer from '../../../components/Drawer.jsx';
import EmptyState from '../../../components/EmptyState.jsx';
import ErrorNotice from '../../../components/ErrorNotice.jsx';
import Field from '../../../components/Field.jsx';
import Skeleton from '../../../components/Skeleton.jsx';
import { jugadoresLectura } from '../api.js';
import { franjaTexto } from '../horario.js';

const MAX_JUGADORES = 4;
const ESPERA_MS = 250;

/** Busca en Jugadores (P1) mientras se escribe, sin los que ya están en la reserva */
function useBusqueda(abierto, filtros, excluir) {
  const [estado, setEstado] = useState({ items: [], loading: false, error: null });
  const { nombre, ciudad } = filtros;
  useEffect(() => {
    if (!abierto) return undefined;
    let vigente = true;
    const t = setTimeout(async () => {
      setEstado((e) => ({ ...e, loading: true, error: null }));
      try {
        const items = await jugadoresLectura.buscar({ nombre, ciudad });
        if (vigente) setEstado({ items, loading: false, error: null });
      } catch (error) {
        if (vigente) setEstado({ items: [], loading: false, error });
      }
    }, ESPERA_MS);
    return () => {
      vigente = false;
      clearTimeout(t);
    };
  }, [abierto, nombre, ciudad]);
  return { ...estado, items: estado.items.filter((j) => !excluir.includes(j.id)) };
}

function Resultado({ jugador, anadiendo, onAnadir }) {
  const detalle = [jugador.ciudad, jugador.nivel != null && `nivel ${jugador.nivel.toFixed(1)}`].filter(Boolean).join(' · ');
  return (
    <li className="player-result">
      <Avatar name={jugador.nombre} seed={jugador.id} size="sm" />
      <span className="who"><span className="t">{jugador.nombre}</span><span className="tiny muted">{detalle}</span></span>
      <Button size="sm" variant="ghost" icon={UserPlus} loading={anadiendo} onClick={onAnadir}>Añadir</Button>
    </li>
  );
}

/** Añadir jugadores a una reserva mía: POST /reservas/{id}/jugadores, uno a uno */
export default function AnadirJugadorDrawer({ reserva, lugar, onClose, onAnadido }) {
  const [filtros, setFiltros] = useState({ nombre: '', ciudad: '' });
  const [anadiendo, setAnadiendo] = useState(null);
  const [error, setError] = useState(null);
  const abierto = Boolean(reserva);
  const jugadores = reserva?.jugadores ?? [];
  const busqueda = useBusqueda(abierto, filtros, jugadores);
  const huecos = MAX_JUGADORES - jugadores.length;
  const set = (campo) => (e) => setFiltros((f) => ({ ...f, [campo]: e.target.value }));

  async function anadir(jugador) {
    setError(null);
    setAnadiendo(jugador.id);
    try {
      await onAnadido(jugador);
    } catch (err) {
      setError(err);
    } finally {
      setAnadiendo(null);
    }
  }

  return (
    <Drawer open={abierto} onClose={onClose} title="Añadir jugadores">
      {reserva && (
        <div className="add-players">
          <p className="small muted num">
            {lugar?.club.nombre ?? 'Club'} · {franjaTexto(reserva.inicio, reserva.fin)} · {huecos === 1 ? 'Queda 1 hueco' : `Quedan ${huecos} huecos`}
          </p>
          <div className="filters">
            <Field label="Nombre">
              {(p) => <input {...p} className="input" type="search" value={filtros.nombre} onChange={set('nombre')} placeholder="Busca por nombre" autoComplete="off" />}
            </Field>
            <Field label="Ciudad">
              {(p) => <input {...p} className="input" value={filtros.ciudad} onChange={set('ciudad')} placeholder="Todas" />}
            </Field>
          </div>
          <ErrorNotice error={error || busqueda.error} />
          {huecos <= 0 ? (
            <EmptyState icon={UserPlus} title="La reserva ya está completa" />
          ) : busqueda.loading && busqueda.items.length === 0 ? (
            <Skeleton height={160} />
          ) : busqueda.items.length === 0 ? (
            <EmptyState icon={Search} title="No hay jugadores con esos datos" />
          ) : (
            <ul className="player-results">
              {busqueda.items.map((j) => (
                <Resultado key={j.id} jugador={j} anadiendo={anadiendo === j.id} onAnadir={() => anadir(j)} />
              ))}
            </ul>
          )}
        </div>
      )}
    </Drawer>
  );
}
