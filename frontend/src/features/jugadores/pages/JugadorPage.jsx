import { Link, Navigate, useParams } from 'react-router';
import { ChevronLeft } from 'lucide-react';
import PageHeader from '../../../components/PageHeader.jsx';
import Avatar from '../../../components/Avatar.jsx';
import ErrorNotice from '../../../components/ErrorNotice.jsx';
import Skeleton from '../../../components/Skeleton.jsx';
import { useAuth } from '../../../auth/AuthProvider.jsx';
import useAsync from '../../../hooks/useAsync.js';
import { jugadoresApi } from '../api.js';
import { disponibilidadTexto, formatNivel, posicionTexto } from '../jugador.js';

export default function JugadorPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const { data, error, loading, reload } = useAsync(() => jugadoresApi.get(id), [id]);

  if (id === user.sub) return <Navigate to="/perfil" replace />;
  if (loading && !data) return <Skeleton height={280} />;

  return (
    <>
      <Link to="/jugadores" className="back">
        <ChevronLeft className="ic ic-sm" aria-hidden="true" />
        Jugadores
      </Link>
      {error ? (
        <ErrorNotice error={error} onRetry={error.status === 404 ? undefined : reload} />
      ) : data.rol !== 'jugador' ? (
        <ErrorNotice error={{ message: 'Esta cuenta no es de un jugador.' }} />
      ) : (
        <>
          <PageHeader title={data.nombre}>{data.ciudad}</PageHeader>
          <section className="card pad jugador-ficha">
            <Avatar name={data.nombre} seed={data.id} />
            <dl className="kv">
              <dt>Nivel</dt>
              <dd>{formatNivel(data.nivel)}</dd>
              <dt>ELO</dt>
              <dd className="num">{data.elo}</dd>
              <dt>Posición</dt>
              <dd>{posicionTexto(data.posicion)}</dd>
              <dt>Disponibilidad</dt>
              <dd>{disponibilidadTexto(data.disponibilidad)}</dd>
            </dl>
          </section>
        </>
      )}
    </>
  );
}
