import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ChevronLeft, MapPin } from 'lucide-react';
import { turfFor } from '../../../components/CourtArt.jsx';
import EmptyState from '../../../components/EmptyState.jsx';
import ErrorNotice from '../../../components/ErrorNotice.jsx';
import PageHeader from '../../../components/PageHeader.jsx';
import Skeleton from '../../../components/Skeleton.jsx';
import { useToast } from '../../../components/Toaster.jsx';
import { useAuth } from '../../../auth/AuthProvider.jsx';
import useAsync from '../../../hooks/useAsync.js';
import { planOf } from '../../../plan/plans.js';
import { formatTime } from '../../../utils/format.js';
import { clubesLectura, reservasApi } from '../api.js';
import { dayBounds, diaLargo, DURACION_MIN, nextDays } from '../horario.js';
import BookingDrawer from '../components/BookingDrawer.jsx';
import DayPicker from '../components/DayPicker.jsx';
import SlotGrid, { Legend } from '../components/SlotGrid.jsx';

const DIAS_VISIBLES = 15;

/** La pista elegida en la ficha del club va primero */
const ordenarPistas = (pistas, pistaId) => [...pistas].sort((a, b) => (b.id === pistaId) - (a.id === pistaId));

/** Reservar pista: se llega desde la ficha del club (/reservas/nueva?clubId=&pistaId=) */
export default function NuevaReservaPage() {
  const [params] = useSearchParams();
  const clubId = params.get('clubId');
  const pistaId = params.get('pistaId');
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const days = useMemo(() => nextDays(DIAS_VISIBLES), []);
  const [dia, setDia] = useState(0);
  const [seleccion, setSeleccion] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);

  const lugar = useAsync(async () => {
    const [club, pistas] = await Promise.all([clubesLectura.club(clubId), clubesLectura.pistas(clubId)]);
    return { club, pistas: ordenarPistas(pistas, pistaId) };
  }, [clubId, pistaId]);
  const ocupacion = useAsync(() => reservasApi.ocupacion({ clubId, ...dayBounds(days[dia].date) }), [clubId, dia]);

  if (!clubId) {
    return (
      <div className="card">
        <EmptyState icon={MapPin} title="Elige primero un club" actions={<Link className="btn btn-court" to="/clubes"><span className="lbl">Ver clubes</span></Link>}>
          Las reservas se hacen desde la ficha de cada club.
        </EmptyState>
      </div>
    );
  }

  const back = (
    <Link className="back" to={`/clubes/${clubId}`}>
      <ChevronLeft className="ic ic-sm" aria-hidden="true" />{lugar.data?.club.nombre ?? 'Club'}
    </Link>
  );
  if (lugar.loading && !lugar.data) return (<>{back}<Skeleton height={320} /></>);
  if (lugar.error) return (<>{back}<ErrorNotice error={lugar.error} onRetry={lugar.reload} /></>);

  const { club, pistas } = lugar.data;
  const turf = turfFor(club.id);
  const antelacion = planOf(club.plan).limits.antelacionDias;

  async function confirmar() {
    setSaving(true);
    setSaveError(null);
    try {
      const { pista, inicio, fin } = seleccion;
      await reservasApi.create({ clubId, pistaId: pista.id, inicio: inicio.toISOString(), fin: fin.toISOString() });
      toast('Reserva confirmada', `${pista.nombre} · ${diaLargo(inicio)} · ${formatTime(inicio)}`);
      navigate('/reservas');
    } catch (err) {
      setSaveError(err);
      ocupacion.reload();
    } finally {
      setSaving(false);
    }
  }

  const elegir = (s) => {
    setSaveError(null);
    setSeleccion(s);
  };

  return (
    <>
      {back}
      <PageHeader title="Reservar pista">{club.nombre} · {club.direccion}</PageHeader>
      <section className="card pad section">
        <div className="section-head" style={{ flexWrap: 'wrap' }}><h2 className="h2">Elige día y hora</h2><Legend /></div>
        <DayPicker days={days} value={dia} antelacion={antelacion} onChange={setDia} />
        <p className="small muted" style={{ margin: '4px 0 18px' }}>
          Este club deja reservar con hasta {antelacion} días de antelación. Partidos de {DURACION_MIN} minutos.
        </p>
        {ocupacion.error ? (
          <ErrorNotice error={ocupacion.error} onRetry={ocupacion.reload} />
        ) : (
          <SlotGrid pistas={pistas} date={days[dia].date} ocupacion={ocupacion.data ?? []} turf={turf} onPick={elegir} />
        )}
      </section>
      <BookingDrawer
        club={club}
        turf={turf}
        seleccion={seleccion}
        me={user}
        error={saveError}
        saving={saving}
        onConfirm={confirmar}
        onClose={() => setSeleccion(null)}
      />
    </>
  );
}
