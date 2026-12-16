import { CloudSun, TriangleAlert, Umbrella, UserPlus } from 'lucide-react';
import Avatar from '../../../components/Avatar.jsx';
import Button from '../../../components/Button.jsx';
import CourtArt from '../../../components/CourtArt.jsx';
import Drawer from '../../../components/Drawer.jsx';
import ErrorNotice from '../../../components/ErrorNotice.jsx';
import Notice from '../../../components/Notice.jsx';
import { hasFeature } from '../../../plan/plans.js';
import { formatEur, formatTime } from '../../../utils/format.js';
import { diaLargo, duracionTexto, precioDe } from '../horario.js';

const MAX_JUGADORES = 4;

function AvisoTiempo({ pista, plan }) {
  if (!pista.exterior) return <Notice icon={Umbrella}>Pista cubierta: se juega aunque llueva.</Notice>;
  if (hasFeature(plan, 'cancelacionLluvia')) {
    return <Notice icon={CloudSun}>Pista exterior. Si la previsión de lluvia supera el 70 %, cancelamos la reserva sin coste y os avisamos por email.</Notice>;
  }
  return <Notice kind="warn" icon={TriangleAlert}>Pista exterior. Este club no cancela automáticamente por lluvia: si llueve, tendrás que cancelar tú.</Notice>;
}

function Jugadores({ me }) {
  return (
    <div>
      <div className="section-head" style={{ marginBottom: 10 }}>
        <h3 className="h3">Jugadores</h3>
        <span className="small muted">1 de {MAX_JUGADORES}</span>
      </div>
      <div className="players">
        <div className="player-slot"><Avatar name={me.nombre} me size="sm" /><span>Tú</span></div>
        {Array.from({ length: MAX_JUGADORES - 1 }, (_, i) => (
          <div className="player-slot empty" key={i}><UserPlus className="ic" aria-hidden="true" />Hueco libre</div>
        ))}
      </div>
      <p className="tiny muted" style={{ marginTop: 8 }}>Pronto podrás añadir a tus compañeros desde aquí.</p>
    </div>
  );
}

/** Confirmar reserva (como bookingDrawer del mockup). `seleccion` = { pista, inicio, fin } */
export default function BookingDrawer({ club, turf, seleccion, me, error, saving, onConfirm, onClose }) {
  const s = seleccion;
  const precio = s && precioDe(s.pista, s.inicio, s.fin);
  return (
    <Drawer
      open={Boolean(s)}
      onClose={onClose}
      title="Confirmar reserva"
      footer={s && (
        <>
          <Button variant="court" block loading={saving} onClick={onConfirm}>Confirmar · {formatEur(precio)}</Button>
          <p className="tiny muted" style={{ textAlign: 'center' }}>Se paga en el club. Puedes cancelarla desde Mis reservas.</p>
        </>
      )}
    >
      {s && (
        <>
          <div style={{ borderRadius: 12, overflow: 'hidden' }}><CourtArt turf={turf} tipo={s.pista.tipo} /></div>
          <div>
            <h3 className="h3">{s.pista.nombre}</h3>
            <p className="small muted">{club.nombre} · {s.pista.tipo === 'muro' ? 'Muro' : 'Cristal'} · {s.pista.exterior ? 'Exterior' : 'Cubierta'}</p>
          </div>
          <dl className="kv num">
            <dt>Día</dt><dd>{diaLargo(s.inicio)}</dd>
            <dt>Hora</dt><dd>{formatTime(s.inicio)} – {formatTime(s.fin)}</dd>
            <dt>Precio en el club</dt>
            <dd>
              {formatEur(precio)}<br />
              <span className="tiny muted" style={{ fontWeight: 500 }}>
                {duracionTexto(s.inicio, s.fin)} × {formatEur(s.pista.precioHora)}/h · {formatEur(precio / MAX_JUGADORES)} por jugador
              </span>
            </dd>
          </dl>
          <AvisoTiempo pista={s.pista} plan={club.plan} />
          <Jugadores me={me} />
          <ErrorNotice error={error} />
        </>
      )}
    </Drawer>
  );
}
