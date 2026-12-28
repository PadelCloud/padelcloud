import { useState } from 'react';
import { UserPlus } from 'lucide-react';
import Drawer from '../../../components/Drawer.jsx';
import EmptyState from '../../../components/EmptyState.jsx';
import { franjaTexto } from '../horario.js';
import BuscadorJugadores from './BuscadorJugadores.jsx';

const MAX_JUGADORES = 4;

/** Añadir jugadores a una reserva mía: POST /reservas/{id}/jugadores, uno a uno */
export default function AnadirJugadorDrawer({ reserva, lugar, onClose, onAnadido }) {
  const [anadiendo, setAnadiendo] = useState(null);
  const [error, setError] = useState(null);
  const jugadores = reserva?.jugadores ?? [];
  const huecos = MAX_JUGADORES - jugadores.length;

  async function anadir(jugador) {
    setError(null);
    setAnadiendo(jugador.id);
    try {
      await onAnadido(jugador);
    } catch (err) {
      setError(err);
    } finally {
      setAnadiendo(null);
    }
  }

  return (
    <Drawer open={Boolean(reserva)} onClose={onClose} title="Añadir jugadores">
      {reserva && (
        <div className="add-players">
          <p className="small muted num">
            {lugar?.club.nombre ?? 'Club'} · {franjaTexto(reserva.inicio, reserva.fin)} · {huecos === 1 ? 'Queda 1 hueco' : `Quedan ${huecos} huecos`}
          </p>
          {huecos <= 0 ? (
            <EmptyState icon={UserPlus} title="La reserva ya está completa" />
          ) : (
            <BuscadorJugadores excluir={jugadores} ocupadoId={anadiendo} error={error} onElegir={anadir} />
          )}
        </div>
      )}
    </Drawer>
  );
}
