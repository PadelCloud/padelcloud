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
import { clubesLectura, reservasApi } from '../api.js';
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

/** Mis reservas: GET /reservas (las mías) y cancelar con PUT estado=cancelada */
export default function MisReservasPage() {
  const { user } = useAuth();
  const toast = useToast();
  const [tab, setTab] = useState('proximas');
  const [cancelError, setCancelError] = useState(null);
  const { data, error, loading, reload, setData } = useAsync(async () => {
    const { items } = await reservasApi.listMine();
    const lugares = await clubesLectura.varios(items.map((r) => r.clubId));
    return { reservas: items, lugares };
  }, [user.sub]);

  async function cancelar(reserva) {
    setCancelError(null);
    try {
      const actualizada = await reservasApi.cancel(reserva);
      setData((d) => ({ ...d, reservas: d.reservas.map((r) => (r.id === actualizada.id ? actualizada : r)) }));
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
            <BookingRow key={r.id} reserva={r} lugar={data.lugares[r.clubId]} me={user} index={i} onCancel={() => cancelar(r)} />
          ))
        )}
      </div>
    </>
  );
}
