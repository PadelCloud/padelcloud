import { useState } from 'react';
import { UserMinus, UserPlus } from 'lucide-react';
import Avatar from '../../../components/Avatar.jsx';
import Button from '../../../components/Button.jsx';
import Drawer from '../../../components/Drawer.jsx';
import EmptyState from '../../../components/EmptyState.jsx';
import ErrorNotice from '../../../components/ErrorNotice.jsx';
import { franjaTexto } from '../horario.js';
import BuscadorJugadores from './BuscadorJugadores.jsx';

const MAX_JUGADORES = 4;

/** Quién juega; el creador (yo) puede quitar a los demás */
function Actuales({ reserva, me, nombres, quitando, onQuitar }) {
  return (
    <ul className="player-results">
      {reserva.jugadores.map((id) => {
        const soyYo = id === me.sub;
        const nombre = soyYo ? me.nombre : nombres[id] ?? 'Jugador';
        return (
          <li className="player-result" key={id}>
            <Avatar name={nombre} me={soyYo} seed={id} size="sm" />
            <span className="who"><span className="t">{soyYo ? 'Tú' : nombre}</span>{soyYo && <span className="tiny muted">Has creado la reserva</span>}</span>
            {!soyYo && (
              <Button size="sm" variant="quiet" icon={UserMinus} loading={quitando === id} onClick={() => onQuitar(id, nombre)}>Quitar</Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Jugadores de una reserva mía: POST y DELETE /reservas/{id}/jugadores, uno a uno */
export default function JugadoresDrawer({ reserva, lugar, me, nombres, onClose, onAnadir, onQuitar }) {
  const [ocupado, setOcupado] = useState(null); // id del jugador que se está añadiendo o quitando
  const [error, setError] = useState(null);
  const jugadores = reserva?.jugadores ?? [];
  const huecos = MAX_JUGADORES - jugadores.length;

  async function hacer(id, accion) {
    setError(null);
    setOcupado(id);
    try {
      await accion();
    } catch (err) {
      setError(err);
    } finally {
      setOcupado(null);
    }
  }

  return (
    <Drawer open={Boolean(reserva)} onClose={onClose} title="Jugadores de la reserva">
      {reserva && (
        <div className="add-players">
          <p className="small muted num">
            {lugar?.club.nombre ?? 'Club'} · {franjaTexto(reserva.inicio, reserva.fin)} · {jugadores.length} de {MAX_JUGADORES}
          </p>
          <ErrorNotice error={error} />
          <Actuales reserva={reserva} me={me} nombres={nombres} quitando={ocupado} onQuitar={(id, nombre) => hacer(id, () => onQuitar(id, nombre))} />
          <h3 className="h3">Añadir</h3>
          {huecos <= 0 ? (
            <EmptyState icon={UserPlus} title="La reserva ya está completa" />
          ) : (
            <BuscadorJugadores excluir={jugadores} ocupadoId={ocupado} onElegir={(j) => hacer(j.id, () => onAnadir(j))} />
          )}
        </div>
      )}
    </Drawer>
  );
}
