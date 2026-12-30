import { useState } from 'react';
import { CloudSun, TriangleAlert, Umbrella, UserPlus, X } from 'lucide-react';
import Avatar from '../../../components/Avatar.jsx';
import Button from '../../../components/Button.jsx';
import CourtArt from '../../../components/CourtArt.jsx';
import Drawer from '../../../components/Drawer.jsx';
import ErrorNotice from '../../../components/ErrorNotice.jsx';
import Notice from '../../../components/Notice.jsx';
import { formatEur, formatTime } from '../../../utils/format.js';
import { diaLargo, duracionTexto, precioDe } from '../horario.js';
import BuscadorJugadores from './BuscadorJugadores.jsx';

const MAX_JUGADORES = 4;

/** `cancelacionLluvia`: si el plan del club la incluye (de GET /reservas/condiciones) */
function AvisoTiempo({ pista, cancelacionLluvia }) {
  if (!pista.exterior) return <Notice icon={Umbrella}>Pista cubierta: se juega aunque llueva.</Notice>;
  if (cancelacionLluvia) {
    return <Notice icon={CloudSun}>Pista exterior. Si la previsión de lluvia supera el 70 %, cancelamos la reserva sin coste y os avisamos por email.</Notice>;
  }
  return <Notice kind="warn" icon={TriangleAlert}>Pista exterior. Este club no cancela automáticamente por lluvia: si llueve, tendrás que cancelar tú.</Notice>;
}

/** Tú y los compañeros elegidos; los huecos libres abren el buscador. Se mandan al crear. */
function Jugadores({ me, companeros, onChange }) {
  const [buscando, setBuscando] = useState(false);
  const huecos = MAX_JUGADORES - 1 - companeros.length;
  const quitar = (id) => onChange(companeros.filter((j) => j.id !== id));
  function elegir(jugador) {
    onChange([...companeros, jugador]);
    if (huecos <= 1) setBuscando(false);
  }

  return (
    <div>
      <div className="section-head" style={{ marginBottom: 10 }}>
        <h3 className="h3">Jugadores</h3>
        <span className="small muted">{companeros.length + 1} de {MAX_JUGADORES}</span>
      </div>
      <div className="players">
        <div className="player-slot"><Avatar name={me.nombre} me size="sm" /><span>Tú</span></div>
        {companeros.map((j) => (
          <div className="player-slot" key={j.id}>
            <Avatar name={j.nombre} seed={j.id} size="sm" />
            <span className="name">{j.nombre}</span>
            <button type="button" className="icon-btn sm" onClick={() => quitar(j.id)} aria-label={`Quitar a ${j.nombre}`}>
              <X className="ic" aria-hidden="true" />
            </button>
          </div>
        ))}
        {Array.from({ length: huecos }, (_, i) => (
          <button type="button" className={`player-slot empty ${buscando ? 'on' : ''}`} key={i} onClick={() => setBuscando(true)}>
            <UserPlus className="ic" aria-hidden="true" />Añadir compañero
          </button>
        ))}
      </div>
      {buscando && huecos > 0 && (
        <div style={{ marginTop: 12 }}>
          <BuscadorJugadores excluir={[me.sub, ...companeros.map((j) => j.id)]} onElegir={elegir} />
        </div>
      )}
      <p className="tiny muted" style={{ marginTop: 8 }}>También puedes añadirlos después desde Mis reservas.</p>
    </div>
  );
}

/**
 * Confirmar reserva (como bookingDrawer del mockup). `seleccion` = { pista, inicio, fin };
 * `companeros` = [{ id, nombre }] elegidos para jugar, sin contar al que reserva.
 */
export default function BookingDrawer({ club, cancelacionLluvia, turf, seleccion, me, companeros, onCompaneros, error, saving, onConfirm, onClose }) {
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
          <AvisoTiempo pista={s.pista} cancelacionLluvia={cancelacionLluvia} />
          <Jugadores me={me} companeros={companeros} onChange={onCompaneros} />
          <ErrorNotice error={error} />
        </>
      )}
    </Drawer>
  );
}
