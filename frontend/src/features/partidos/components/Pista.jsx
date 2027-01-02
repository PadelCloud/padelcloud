import { Plus } from 'lucide-react';
import Avatar from '../../../components/Avatar.jsx';
import { turfFor } from '../../../components/CourtArt.jsx';
import { formatNivel } from '../nivel.js';
import { datosJugador, MAX_JUGADORES, nombreJugador } from '../partido.js';

function Plaza({ partido, id, yo }) {
  if (!id) return <div className="p free"><span className="av av-sm"><Plus className="ic ic-sm" aria-hidden="true" /></span>Libre</div>;
  const nombre = nombreJugador(partido, id);
  const { nivel } = datosJugador(partido, id);
  return (
    <div className="p">
      <Avatar name={nombre} me={yo} seed={id} size="sm" />
      <span className="n">{yo ? 'Tú' : nombre.split(' ')[0]}</span>
      {nivel != null && <span className="nv num">{formatNivel(nivel)}</span>}
    </div>
  );
}

/** Los 4 jugadores sobre la pista: [0] y [1] a un lado de la red, [2] y [3] al otro */
export default function Pista({ partido, userId }) {
  const plazas = Array.from({ length: MAX_JUGADORES }, (_, i) => partido.jugadores[i]);
  const plaza = (id, i) => <Plaza key={id ?? `libre-${i}`} partido={partido} id={id} yo={id === userId} />;
  return (
    <div className={`match-court ${turfFor(partido.clubId)}`}>
      <div className="side">{plazas.slice(0, 2).map(plaza)}</div>
      <div className="net" />
      <div className="side">{plazas.slice(2).map(plaza)}</div>
    </div>
  );
}
