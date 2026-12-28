import { useState } from 'react';
import { Link } from 'react-router';
import { CalendarDays, CalendarPlus } from 'lucide-react';
import EmptyState from '../../../components/EmptyState.jsx';
import ErrorNotice from '../../../components/ErrorNotice.jsx';
import PageHeader from '../../../components/PageHeader.jsx';
import Segmented from '../../../components/Segmented.jsx';
import Skeleton from '../../../components/Skeleton.jsx';
import { useToast } from '../../../components/Toaster.jsx';
import { useAuth } from '../../../auth/AuthProvider.jsx';
import useAsync from '../../../hooks/useAsync.js';
import { clubesLectura, jugadoresLectura, reservasApi } from '../api.js';
import JugadoresDrawer from '../components/JugadoresDrawer.jsx';
import BookingRow from '../components/BookingRow.jsx';

const byInicio = (a, b) => new Date(a.inicio) - new Date(b.inicio);

/** Reparte las reservas en las tres pestañas del mockup */
function agrupar(reservas, now = new Date()) {
  const confirmadas = reservas.filter((r) => r.estado === 'confirmada');
  return {
    proximas: confirmadas.filter((r) => new Date(r.fin) > now).sort(byInicio),
    pasadas: confirmadas.filter((r) => new Date(r.fin) <= now).sort(byInicio).reverse(),
    canceladas: reservas.filter((r) => r.estado !== 'confirmada').sort(byInicio).reverse(),
  };
}

/** Mis reservas: GET /reservas (las mías), cancelar con PUT estado=cancelada y gestionar los jugadores */
export default function MisReservasPage() {
  const { user } = useAuth();
  const toast = useToast();
  const [tab, setTab] = useState('proximas');
  const [cancelError, setCancelError] = useState(null);
  const { data, error, loading, reload, setData } = useAsync(async () => {
    const { items } = await reservasApi.listMine();
    const otros = items.flatMap((r) => r.jugadores).filter((id) => id !== user.sub);
    const [lugares, nombres] = await Promise.all([
      clubesLectura.varios(items.map((r) => r.clubId)),
      jugadoresLectura.nombres(otros),
    ]);
    return { reservas: items, lugares, nombres };
  }, [user.sub]);
  const [gestionando, setGestionando] = useState(null); // id de la reserva con el panel de jugadores abierto

  const reemplazar = (actualizada) =>
    setData((d) => ({ ...d, reservas: d.reservas.map((r) => (r.id === actualizada.id ? actualizada : r)) }));

  // Las dos las llama el panel de jugadores; si fallan, el error se queda en el panel.
  async function anadirJugador(jugador) {
    const actualizada = await reservasApi.anadirJugador(gestionando, jugador.id);
    reemplazar(actualizada);
    setData((d) => ({ ...d, nombres: { ...d.nombres, [jugador.id]: jugador.nombre } }));
    toast('Jugador añadido', `${jugador.nombre} ya está en la reserva`, 'ok');
  }

  async function quitarJugador(jugadorId, nombre) {
    await reservasApi.quitarJugador(gestionando, jugadorId);
    setData((d) => ({
      ...d,
      reservas: d.reservas.map((r) => (r.id === gestionando ? { ...r, jugadores: r.jugadores.filter((id) => id !== jugadorId) } : r)),
    }));
    toast('Jugador quitado', `${nombre} ya no está en la reserva`, 'ok');
  }

  // Me salgo de una reserva a la que me añadieron: deja de ser mía y desaparece de la lista.
  async function salir(reserva) {
    setCancelError(null);
    try {
      await reservasApi.quitarJugador(reserva.id, user.sub);
      setData((d) => ({ ...d, reservas: d.reservas.filter((r) => r.id !== reserva.id) }));
      toast('Te has salido de la reserva', 'Ya no aparece en Mis reservas', 'ok');
    } catch (err) {
      setCancelError(err);
    }
  }

  async function cancelar(reserva) {
    setCancelError(null);
    try {
      reemplazar(await reservasApi.cancel(reserva));
      toast('Reserva cancelada', 'La tienes en Canceladas', 'ok');
    } catch (err) {
      setCancelError(err);
    }
  }

  const header = (
    <PageHeader
      title="Mis reservas"
      actions={<Link className="btn btn-court" to="/clubes"><span className="lbl"><CalendarPlus className="ic" aria-hidden="true" />Nueva reserva</span></Link>}
    >
      Para cancelar una reserva, mantén pulsado el botón. La reserva no se borra: queda en Canceladas.
    </PageHeader>
  );

  if (loading && !data) return (<>{header}<Skeleton height={120} /></>);
  if (error) return (<>{header}<ErrorNotice error={error} onRetry={reload} /></>);

  const grupos = agrupar(data.reservas);
  const enPanel = data.reservas.find((r) => r.id === gestionando);
  const lista = grupos[tab];
  return (
    <>
      {header}
      <div style={{ marginBottom: 18 }}>
        <Segmented
          label="Filtrar reservas"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'proximas', label: `Próximas · ${grupos.proximas.length}` },
            { value: 'pasadas', label: `Pasadas · ${grupos.pasadas.length}` },
            { value: 'canceladas', label: `Canceladas · ${grupos.canceladas.length}` },
          ]}
        />
      </div>
      <ErrorNotice error={cancelError} className="section" />
      <div className="booking-list stagger" key={tab}>
        {lista.length === 0 ? (
          <div className="card"><EmptyState icon={CalendarDays} title="No hay reservas aquí" /></div>
        ) : (
          lista.map((r, i) => (
            <BookingRow
              key={r.id}
              reserva={r}
              lugar={data.lugares[r.clubId]}
              me={user}
              nombres={data.nombres}
              index={i}
              onCancel={() => cancelar(r)}
              onGestionar={() => setGestionando(r.id)}
              onSalir={() => salir(r)}
            />
          ))
        )}
      </div>
      <JugadoresDrawer
        reserva={enPanel}
        lugar={data.lugares[enPanel?.clubId]}
        me={user}
        nombres={data.nombres}
        onClose={() => setGestionando(null)}
        onAnadir={anadirJugador}
        onQuitar={quitarJugador}
      />
    </>
  );
}
