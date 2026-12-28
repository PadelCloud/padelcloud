import { Check, CloudRain, LogOut, Users, UserPlus, X } from 'lucide-react';
import Avatar from '../../../components/Avatar.jsx';
import Button from '../../../components/Button.jsx';
import HoldButton from '../../../components/HoldButton.jsx';
import Notice from '../../../components/Notice.jsx';
import { formatEur } from '../../../utils/format.js';
import { franjaTexto, precioDe } from '../horario.js';
import { quienJuega } from '../jugadores.js';

function StateChip({ reserva, pasada }) {
  if (reserva.estado === 'cancelada_lluvia') return <span className="chip chip-rain"><CloudRain className="ic" aria-hidden="true" />Cancelada por lluvia</span>;
  if (reserva.estado === 'cancelada') return <span className="chip"><X className="ic" aria-hidden="true" />Cancelada</span>;
  if (pasada) return <span className="chip"><Check className="ic" aria-hidden="true" />Jugada</span>;
  return <span className="chip chip-ok"><Check className="ic" aria-hidden="true" />Confirmada</span>;
}

const MAX_JUGADORES = 4;

function Jugadores({ jugadores, me, nombres, onGestionar }) {
  const otros = jugadores.filter((id) => id !== me.sub);
  return (
    <div className="extra">
      <div className="avs">
        <Avatar name={me.nombre} me size="sm" />
        {otros.map((id) => <Avatar key={id} name={nombres[id] ?? 'Jugador'} seed={id} size="sm" />)}
      </div>
      <span className="small muted">{quienJuega(otros, nombres)}</span>
      {onGestionar && (
        <Button size="sm" variant="quiet" icon={jugadores.length < MAX_JUGADORES ? UserPlus : Users} onClick={onGestionar}>
          {jugadores.length < MAX_JUGADORES ? 'Añadir jugador' : 'Jugadores'}
        </Button>
      )}
    </div>
  );
}

function Side({ reserva, precio, pasada, esMia, onCancel, onSalir }) {
  if (reserva.estado === 'cancelada_lluvia') return <span className="small muted">Sin coste</span>;
  if (reserva.estado === 'cancelada') return <span className="small muted">Cancelada</span>;
  const total = precio == null ? null : formatEur(precio);
  if (pasada) return total && <span className="small muted num">{total}</span>;
  // Solo el creador cancela; a quien le han añadido no le sale el botón.
  // A quien le han añadido no le sale cancelar: si no puede ir, se sale.
  if (!esMia) {
    return (
      <>
        <HoldButton icon={LogOut} onConfirm={onSalir} holdingLabel="Saliendo…">Mantén para salirte</HoldButton>
        <span className="tiny muted">Te añadió otro jugador{total && ` · ${total} en el club`}</span>
      </>
    );
  }
  return (
    <>
      <HoldButton icon={X} onConfirm={onCancel} holdingLabel="Cancelando…">Mantén para cancelar</HoldButton>
      {total && <span className="tiny muted num">{total} en el club · {formatEur(precio / reserva.jugadores.length)} por jugador</span>}
    </>
  );
}

/** Una reserva en Mis reservas (como bookingRow del mockup). `lugar` = { club, pistas } o null */
export default function BookingRow({ reserva, lugar, me, nombres = {}, index, onCancel, onGestionar, onSalir }) {
  const pista = lugar?.pistas.find((p) => p.id === reserva.pistaId);
  const pasada = new Date(reserva.fin) <= new Date();
  const cancelada = reserva.estado !== 'confirmada';
  const precio = reserva.precio ?? (pista ? precioDe(pista, reserva.inicio, reserva.fin) : null);
  const inicio = new Date(reserva.inicio);
  // Solo el creador gestiona los jugadores, y solo de una reserva confirmada que aún no ha empezado.
  const puedeGestionar = !cancelada && inicio > new Date() && reserva.jugadorId === me.sub;

  return (
    <article className={`card booking ${cancelada ? 'cancelled' : ''}`} style={{ '--i': index }}>
      <div className={`score ${pasada && !cancelada ? 'past' : ''}`}>
        <span className="d">{inicio.getDate()}</span>
        <span className="m">{inicio.toLocaleDateString('es-ES', { month: 'short' }).replace('.', '')}</span>
      </div>
      <div className="info">
        <h3 className="h3"><span className="t">{lugar?.club.nombre ?? 'Club'}</span><StateChip reserva={reserva} pasada={pasada} /></h3>
        <div className="sub num">
          {franjaTexto(reserva.inicio, reserva.fin)} · {pista?.nombre ?? 'Pista'}{pista && ` · ${pista.exterior ? 'Exterior' : 'Cubierta'}`}
        </div>
        <Jugadores jugadores={reserva.jugadores} me={me} nombres={nombres} onGestionar={puedeGestionar ? onGestionar : undefined} />
        {reserva.estado === 'cancelada_lluvia' && (
          <Notice kind="rain" icon={CloudRain}>
            Cancelada automáticamente por la previsión de lluvia. Os avisamos a los {reserva.jugadores.length} por email.
          </Notice>
        )}
      </div>
      <div className="side"><Side reserva={reserva} precio={precio} pasada={pasada} esMia={reserva.jugadorId === me.sub} onCancel={onCancel} onSalir={onSalir} /></div>
    </article>
  );
}
