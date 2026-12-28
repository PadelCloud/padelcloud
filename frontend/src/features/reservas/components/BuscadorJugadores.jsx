import { useEffect, useState } from 'react';
import { Search, UserPlus } from 'lucide-react';
import Avatar from '../../../components/Avatar.jsx';
import Button from '../../../components/Button.jsx';
import EmptyState from '../../../components/EmptyState.jsx';
import ErrorNotice from '../../../components/ErrorNotice.jsx';
import Field from '../../../components/Field.jsx';
import Skeleton from '../../../components/Skeleton.jsx';
import { jugadoresLectura } from '../api.js';

const ESPERA_MS = 250;

/** Busca en Jugadores (P1) mientras se escribe, sin los de `excluir` */
function useBusqueda(filtros, excluir) {
  const [estado, setEstado] = useState({ items: [], loading: true, error: null });
  const { nombre, ciudad } = filtros;
  useEffect(() => {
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
  }, [nombre, ciudad]);
  return { ...estado, items: estado.items.filter((j) => !excluir.includes(j.id)) };
}

function Resultado({ jugador, ocupado, onElegir }) {
  const detalle = [jugador.ciudad, jugador.nivel != null && `nivel ${jugador.nivel.toFixed(1)}`].filter(Boolean).join(' · ');
  return (
    <li className="player-result">
      <Avatar name={jugador.nombre} seed={jugador.id} size="sm" />
      <span className="who"><span className="t">{jugador.nombre}</span><span className="tiny muted">{detalle}</span></span>
      <Button size="sm" variant="ghost" icon={UserPlus} loading={ocupado} onClick={onElegir}>Añadir</Button>
    </li>
  );
}

function Resultados({ busqueda, ocupadoId, onElegir }) {
  if (busqueda.loading && busqueda.items.length === 0) return <Skeleton height={160} />;
  if (busqueda.items.length === 0) return <EmptyState icon={Search} title="No hay jugadores con esos datos" />;
  return (
    <ul className="player-results">
      {busqueda.items.map((j) => (
        <Resultado key={j.id} jugador={j} ocupado={ocupadoId === j.id} onElegir={() => onElegir(j)} />
      ))}
    </ul>
  );
}

/**
 * Buscador de jugadores por nombre y ciudad. Lo usan el panel de confirmar reserva y el de
 * añadir jugadores a una reserva. `ocupadoId` = el jugador que se está añadiendo (spinner).
 */
export default function BuscadorJugadores({ excluir = [], ocupadoId, error, onElegir }) {
  const [filtros, setFiltros] = useState({ nombre: '', ciudad: '' });
  const busqueda = useBusqueda(filtros, excluir);
  const set = (campo) => (e) => setFiltros((f) => ({ ...f, [campo]: e.target.value }));
  return (
    <div className="player-search">
      <div className="filters">
        <Field label="Nombre">
          {(p) => <input {...p} className="input" type="search" value={filtros.nombre} onChange={set('nombre')} placeholder="Busca por nombre" autoComplete="off" />}
        </Field>
        <Field label="Ciudad">
          {(p) => <input {...p} className="input" value={filtros.ciudad} onChange={set('ciudad')} placeholder="Todas" />}
        </Field>
      </div>
      <ErrorNotice error={error || busqueda.error} />
      <Resultados busqueda={busqueda} ocupadoId={ocupadoId} onElegir={onElegir} />
    </div>
  );
}
