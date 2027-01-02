import { Plus } from 'lucide-react';
import Avatar from '../../../components/Avatar.jsx';
import { turfFor } from '../../../components/CourtArt.jsx';
import { formatNivel } from '../nivel.js';
import { MAX_JUGADORES } from '../partido.js';

function Plaza({ id, jugador, yo }) {
  if (!id) return <div className="p free"><span className="av av-sm"><Plus className="ic ic-sm" aria-hidden="true" /></span>Libre</div>;
  const nombre = jugador?.nombre ?? 'Jugador';
  return (
    <div className="p">
      <Avatar name={nombre} me={yo} seed={id} size="sm" />
      <span className="n">{yo ? 'Tú' : nombre.split(' ')[0]}</span>
      {jugador?.nivel != null && <span className="nv num">{formatNivel(jugador.nivel)}</span>}
    </div>
  );
}

/** Los 4 jugadores sobre la pista: [0] y [1] a un lado de la red, [2] y [3] al otro */
export default function Pista({ partido, jugadores, userId }) {
  const plazas = Array.from({ length: MAX_JUGADORES }, (_, i) => partido.jugadores[i]);
  const plaza = (id, i) => <Plaza key={id ?? `libre-${i}`} id={id} jugador={jugadores[id]} yo={id === userId} />;
  return (
    <div className={`match-court ${turfFor(partido.clubId)}`}>
      <div className="side">{plazas.slice(0, 2).map(plaza)}</div>
      <div className="net" />
      <div className="side">{plazas.slice(2).map(plaza)}</div>
    </div>
  );
}
