import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ChevronRight, Search, UserX } from 'lucide-react';
import PageHeader from '../../../components/PageHeader.jsx';
import Avatar from '../../../components/Avatar.jsx';
import Button from '../../../components/Button.jsx';
import EmptyState from '../../../components/EmptyState.jsx';
import ErrorNotice from '../../../components/ErrorNotice.jsx';
import Skeleton from '../../../components/Skeleton.jsx';
import { useAuth } from '../../../auth/AuthProvider.jsx';
import useAsync from '../../../hooks/useAsync.js';
import { jugadoresApi } from '../api.js';
import { formatNivel, NIVELES, posicionTexto } from '../jugador.js';

const LIMIT = 20;

function useDebounced(value, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function JugadorRow({ jugador, yo }) {
  return (
    <Link to={yo ? '/perfil' : `/jugadores/${jugador.id}`} className="li">
      <Avatar name={jugador.nombre} me={yo} />
      <div className="grow">
        <div className="t">
          {jugador.nombre} {yo && <span className="chip chip-ball">Tú</span>}
        </div>
        <div className="s">
          {jugador.ciudad} · {posicionTexto(jugador.posicion)}
        </div>
      </div>
      <span className="chip chip-court">Nivel {formatNivel(jugador.nivel)}</span>
      <span className="chip num">ELO {jugador.elo}</span>
      <ChevronRight className="ic chev" aria-hidden="true" />
    </Link>
  );
}

export default function JugadoresPage() {
  const { user } = useAuth();
  const [ciudad, setCiudad] = useState('');
  const [nivel, setNivel] = useState('');
  const [offset, setOffset] = useState(0);
  const ciudadQuery = useDebounced(ciudad.trim());
  const { data, error, loading, reload } = useAsync(
    () => jugadoresApi.list({ ciudad: ciudadQuery, nivel, limit: LIMIT, offset }),
    [ciudadQuery, nivel, offset],
  );

  const filtrar = (setter) => (e) => {
    setter(e.target.value);
    setOffset(0);
  };

  const jugadores = data?.items ?? [];
  const total = data?.total ?? 0;
  const hasta = Math.min(offset + LIMIT, total);

  return (
    <>
      <PageHeader
        title="Jugadores"
        actions={
          <>
            <label className="search">
              <Search className="ic" aria-hidden="true" />
              <input className="input" value={ciudad} onChange={filtrar(setCiudad)} placeholder="Ciudad" aria-label="Filtrar por ciudad" maxLength={30} />
            </label>
            <select className="select filtro-nivel" value={nivel} onChange={filtrar(setNivel)} aria-label="Filtrar por nivel">
              <option value="">Cualquier nivel</option>
              {NIVELES.map((n) => (
                <option key={n} value={n}>Nivel {formatNivel(n)}</option>
              ))}
            </select>
          </>
        }
      >
        Encuentra gente de tu nivel en tu ciudad.
      </PageHeader>

      <ErrorNotice error={error} onRetry={reload} className="mb" />

      {loading && !data ? (
        <Skeleton height={320} />
      ) : jugadores.length === 0 ? (
        !error && (
          <div className="card">
            <EmptyState icon={UserX} title="No hay jugadores que coincidan">
              {ciudadQuery || nivel ? 'Prueba con otra ciudad o con otro nivel.' : 'Todavía no hay jugadores registrados.'}
            </EmptyState>
          </div>
        )
      ) : (
        <>
          <div className="card list" aria-busy={loading}>
            {jugadores.map((j) => (
              <JugadorRow key={j.id} jugador={j} yo={j.id === user.sub} />
            ))}
          </div>
          <div className="pager">
            <span className="small muted">
              {offset + 1}–{hasta} de {total}
            </span>
            <Button size="sm" variant="ghost" disabled={offset === 0} onClick={() => setOffset(offset - LIMIT)}>
              Anteriores
            </Button>
            <Button size="sm" variant="ghost" disabled={hasta >= total} onClick={() => setOffset(offset + LIMIT)}>
              Siguientes
            </Button>
          </div>
        </>
      )}
    </>
  );
}
