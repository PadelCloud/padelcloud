import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { CalendarX, ChevronLeft, MapPin } from 'lucide-react';
import { turfFor } from '../../../components/CourtArt.jsx';
import EmptyState from '../../../components/EmptyState.jsx';
import ErrorNotice from '../../../components/ErrorNotice.jsx';
import PageHeader from '../../../components/PageHeader.jsx';
import Skeleton from '../../../components/Skeleton.jsx';
import { useToast } from '../../../components/Toaster.jsx';
import { useAuth } from '../../../auth/AuthProvider.jsx';
import NotFoundPage from '../../../pages/NotFoundPage.jsx';
import useAsync from '../../../hooks/useAsync.js';
import { formatTime } from '../../../utils/format.js';
import { clubesLectura, reservasApi } from '../api.js';
import Segmented from '../../../components/Segmented.jsx';
import { dayBounds, diaLargo, DURACION_POR_DEFECTO, DURACIONES_MIN, franjasReservables, nextDays } from '../horario.js';
import BookingDrawer from '../components/BookingDrawer.jsx';
import DayPicker from '../components/DayPicker.jsx';
import SlotGrid, { Legend, PistaResumen } from '../components/SlotGrid.jsx';

const DIAS_VISIBLES = 15;
const OPCIONES_DURACION = DURACIONES_MIN.map((min) => ({ value: min, label: `${min / 60} h` }));

/** La pista elegida en la ficha del club; undefined si no es de este club */
const pistaElegida = (pistas, pistaId) => pistas.find((p) => p.id === pistaId);

/** Primer día con horas libres dentro de la antelación (si no hay ninguno, hoy) */
function primerDiaAbierto(days, horario, antelacion, duracion) {
  return days.find((d) => d.i <= antelacion && franjasReservables(horario, d.date, duracion).length > 0)?.i ?? 0;
}

/** Reservar pista: se llega desde la ficha del club (/reservas/nueva?clubId=&pistaId=) */
export default function NuevaReservaPage() {
  const [params] = useSearchParams();
  const clubId = params.get('clubId');
  const pistaId = params.get('pistaId');
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const days = useMemo(() => nextDays(DIAS_VISIBLES), []);
  const [diaElegido, setDia] = useState(null);
  const [duracion, setDuracion] = useState(DURACION_POR_DEFECTO);
  const [seleccion, setSeleccion] = useState(null);
  const [companeros, setCompaneros] = useState([]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);

  // Las condiciones del plan (antelación y lluvia) las da el backend, que pregunta a SPACE: si
  // no responde, la página muestra el error y no deja reservar.
  const lugar = useAsync(async () => {
    const [club, pistas, condiciones] = await Promise.all([
      clubesLectura.club(clubId), clubesLectura.pistas(clubId), reservasApi.condiciones(clubId),
    ]);
    return { club, pista: pistaElegida(pistas, pistaId), condiciones };
  }, [clubId, pistaId]);
  const club = lugar.data?.club;
  const antelacion = lugar.data?.condiciones.antelacionDias ?? 0;
  // Hasta que el usuario elige, se muestra el primer día que abre el club.
  const dia = diaElegido ?? (club ? primerDiaAbierto(days, club.horario, antelacion, duracion) : 0);
  const ocupacion = useAsync(() => reservasApi.ocupacion({ clubId, ...dayBounds(days[dia].date) }), [clubId, dia]);

  if (!clubId || !pistaId) {
    return (
      <div className="card">
        <EmptyState icon={MapPin} title="Elige primero una pista" actions={<Link className="btn btn-court" to="/clubes"><span className="lbl">Ver clubes</span></Link>}>
          Las reservas se hacen desde la ficha de cada club, eligiendo la pista.
        </EmptyState>
      </div>
    );
  }
  // Club o pista que no existen: la misma página 404 de la aplicación.
  if (lugar.error?.status === 404) return <NotFoundPage />;

  const back = (
    <Link className="back" to={`/clubes/${clubId}`}>
      <ChevronLeft className="ic ic-sm" aria-hidden="true" />{lugar.data?.club.nombre ?? 'Club'}
    </Link>
  );
  if (lugar.loading && !lugar.data) return (<>{back}<Skeleton height={320} /></>);
  if (lugar.error) return (<>{back}<ErrorNotice error={lugar.error} onRetry={lugar.reload} /></>);

  const { pista } = lugar.data;
  if (!pista) return <NotFoundPage />;
  const turf = turfFor(club.id);
  const franjas = franjasReservables(club.horario, days[dia].date, duracion);
  const abre = (date) => franjasReservables(club.horario, date, duracion).length > 0;

  async function confirmar() {
    setSaving(true);
    setSaveError(null);
    try {
      const { pista, inicio, fin } = seleccion;
      const jugadores = companeros.map((j) => j.id);
      await reservasApi.create({ clubId, pistaId: pista.id, inicio: inicio.toISOString(), fin: fin.toISOString(), jugadores });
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
    setCompaneros([]);
  };

  return (
    <>
      {back}
      <PageHeader title="Reservar pista">{club.nombre} · {club.direccion}</PageHeader>
      <section className="card pad section">
        <div className="section-head" style={{ flexWrap: 'wrap' }}><h2 className="h2">Elige día y hora</h2><Legend /></div>
        <PistaResumen pista={pista} turf={turf} />
        <DayPicker days={days} value={dia} antelacion={antelacion} abre={abre} onChange={setDia} />
        <div className="duracion">
          <span className="small muted">Duración</span>
          <Segmented label="Duración de la reserva" options={OPCIONES_DURACION} value={duracion} onChange={setDuracion} />
        </div>
        <p className="small muted" style={{ margin: '4px 0 18px' }}>
          Este club deja reservar con hasta {antelacion} días de antelación. Se reserva por horas completas.
        </p>
        {franjas.length === 0 ? (
          <EmptyState icon={CalendarX} title="No quedan horas para reservar este día">El club no abre o ya han pasado todas. Elige otro día.</EmptyState>
        ) : ocupacion.error ? (
          <ErrorNotice error={ocupacion.error} onRetry={ocupacion.reload} />
        ) : (
          <SlotGrid pista={pista} franjas={franjas} duracion={duracion} date={days[dia].date} ocupacion={ocupacion.data ?? []} onPick={elegir} />
        )}
      </section>
      <BookingDrawer
        club={club}
        cancelacionLluvia={lugar.data.condiciones.cancelacionLluvia}
        turf={turf}
        seleccion={seleccion}
        me={user}
        companeros={companeros}
        onCompaneros={setCompaneros}
        error={saveError}
        saving={saving}
        onConfirm={confirmar}
        onClose={() => setSeleccion(null)}
      />
    </>
  );
}
