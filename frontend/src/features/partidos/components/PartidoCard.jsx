import { Link } from 'react-router';
import { ArrowDown, ArrowUp, Check, Info, Sparkles } from 'lucide-react';
import { ajusteNivel } from '../nivel.js';
import { juega, plazasLibres, puedeRegistrarResultado } from '../partido.js';
import { resultadoTexto } from '../resultado.js';
import Cabecera from './Cabecera.jsx';
import { EstadoChip, NivelChip } from './Chips.jsx';
import Pista from './Pista.jsx';

const AJUSTES = {
  libre: { icon: Check, texto: 'Entra cualquier nivel' },
  encaja: { icon: Sparkles, texto: 'Encaja con tu nivel', good: true },
  encima: { icon: ArrowUp, texto: 'Por encima de tu nivel' },
  debajo: { icon: ArrowDown, texto: 'Por debajo de tu nivel' },
};

function Ajuste({ partido, userId, nivel }) {
  if (juega(partido, userId)) return <span className="fit good"><Check className="ic ic-sm" aria-hidden="true" />Estás dentro</span>;
  const ajuste = AJUSTES[ajusteNivel(partido.nivelObjetivo, nivel)];
  if (!ajuste) return <span className="fit"><Info className="ic ic-sm" aria-hidden="true" />{plazasLibres(partido)} libres</span>;
  return <span className={`fit ${ajuste.good ? 'good' : ''}`}><ajuste.icon className="ic ic-sm" aria-hidden="true" />{ajuste.texto}</span>;
}

/** Un partido en la lista. Con `mio` enseña el estado y el resultado en vez del nivel. */
export default function PartidoCard({ partido, club, jugadores, user, nivel, mio = false, index }) {
  const ruta = `/partidos/${partido.id}`;
  const registrar = mio && puedeRegistrarResultado(partido, user);
  return (
    <article className="card match" style={{ '--i': index }}>
      <Cabecera inicio={partido.inicio} lugar={club?.nombre ?? 'Club'}>
        {mio ? <EstadoChip partido={partido} /> : <NivelChip nivel={partido.nivelObjetivo} />}
      </Cabecera>
      <Pista partido={partido} jugadores={jugadores} userId={user.sub} />
      <div className="match-foot">
        {mio ? <span className="fit num">{resultadoTexto(partido.resultado)}</span> : <Ajuste partido={partido} userId={user.sub} nivel={nivel} />}
        <Link className={`btn btn-sm ${registrar ? 'btn-court' : 'btn-ghost'}`} to={registrar ? `${ruta}/resultado` : ruta}>
          <span className="lbl">{registrar ? 'Registrar resultado' : 'Ver partido'}</span>
        </Link>
      </div>
    </article>
  );
}
