import { useEffect, useState } from 'react';
import { LocateFixed, MapPinOff, Search } from 'lucide-react';
import PageHeader from '../../../components/PageHeader.jsx';
import Button from '../../../components/Button.jsx';
import EmptyState from '../../../components/EmptyState.jsx';
import ErrorNotice from '../components/ClubErrorNotice.jsx';
import Skeleton from '../../../components/Skeleton.jsx';
import useAsync from '../../../hooks/useAsync.js';
import { clubesApi, PAGE_SIZE } from '../api.js';
import ClubRow from '../components/ClubRow.jsx';
import ClubMap from '../components/ClubMap.jsx';
import { appendPage, hasMore, loadMoreState } from '../listado.js';

function useDebounced(value, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Páginas siguientes del listado; el estado va con el listado para el que se pidió (listado.js) */
function useLoadMore({ data, setData, cerca, q }) {
  const [state, setState] = useState({ base: null, loading: false, error: null });
  const loadMore = async () => {
    const base = data;
    setState({ base, loading: true, error: null });
    try {
      const next = await clubesApi.list({ cerca, q, limit: PAGE_SIZE, offset: base.items.length });
      setData((current) => appendPage(current, base, next));
      setState({ base: null, loading: false, error: null });
    } catch (error) {
      setState({ base, loading: false, error });
    }
  };
  return { loadMore, ...loadMoreState(state, data) };
}

/** GET /clubes?cerca=lat,lng · con ubicación, los Premium (destacadoCercania) salen primero */
export default function ClubesPage() {
  const [q, setQ] = useState('');
  const query = useDebounced(q.trim());
  const [me, setMe] = useState(null);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState('');
  const [hover, setHover] = useState(null);
  const { data, error, loading, reload, setData } = useAsync(() => clubesApi.list({ cerca: me, q: query, limit: PAGE_SIZE }), [me, query]);
  const more = useLoadMore({ data, setData, cerca: me, q: query });

  const locate = () => {
    if (!navigator.geolocation) {
      setGeoError('Tu navegador no permite saber tu ubicación.');
      return;
    }
    setLocating(true);
    setGeoError('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setMe({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setLocating(false);
      },
      () => {
        setGeoError('No hemos podido saber dónde estás. Revisa el permiso de ubicación del navegador.');
        setLocating(false);
      },
      { timeout: 8000, maximumAge: 300000 },
    );
  };

  const clubs = data?.items ?? [];
  return (
    <>
      <PageHeader
        title={me ? 'Clubes cerca de ti' : 'Clubes'}
        actions={
          <>
            <label className="search">
              <Search className="ic" aria-hidden="true" />
              <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Busca por club o dirección" aria-label="Buscar club" />
            </label>
            {!me && (
              <Button variant="court" icon={LocateFixed} loading={locating} onClick={locate}>
                Cerca de mí
              </Button>
            )}
          </>
        }
      >
        {me ? 'Ordenados por distancia. Los clubes destacados aparecen primero.' : 'Elige club para ver sus pistas, horarios y fotos.'}
      </PageHeader>

      {geoError && <ErrorNotice error={{ message: geoError }} className="mb" />}
      <ErrorNotice error={error} onRetry={reload} className="mb" />

      {loading && !data ? (
        <div className="clubs-layout">
          <div className="clubs-list">
            {[0, 1, 2].map((i) => <Skeleton key={i} height={112} />)}
          </div>
          <Skeleton height={380} />
        </div>
      ) : !data ? null : clubs.length === 0 && !error ? (
        <div className="card">
          <EmptyState icon={MapPinOff} title="No hay clubes que coincidan">
            {query ? 'Prueba con otro nombre o dirección.' : 'Todavía no hay clubes dados de alta.'}
          </EmptyState>
        </div>
      ) : (
        <div className="clubs-layout" aria-busy={loading}>
          <div className="clubs-list stagger">
            {clubs.map((c, i) => (
              <ClubRow key={c.id} club={c} index={i} active={hover === c.id} onHover={setHover} />
            ))}
            <ErrorNotice error={more.error} />
            {hasMore(data) && (
              <Button variant="ghost" block loading={more.loading} disabled={loading} onClick={more.loadMore}>
                Ver más clubes ({clubs.length} de {data.total})
              </Button>
            )}
          </div>
          <ClubMap clubs={clubs} me={me} active={hover} onHover={setHover} />
        </div>
      )}
    </>
  );
}
