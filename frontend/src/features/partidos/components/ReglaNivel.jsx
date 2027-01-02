import { Link } from 'react-router';
import { Info } from 'lucide-react';
import Notice from '../../../components/Notice.jsx';
import { formatNivel, NIVEL_MAX, NIVEL_MIN, rangoNivel, rangoTexto } from '../nivel.js';

const pct = (nivel) => ((nivel - NIVEL_MIN) / (NIVEL_MAX - NIVEL_MIN)) * 100;
const MARCAS = Array.from({ length: NIVEL_MAX - NIVEL_MIN + 1 }, (_, i) => NIVEL_MIN + i);

/** Mi nivel sobre la escala y qué partidos entran (y cuáles no) al filtrar por él */
export default function ReglaNivel({ nivel }) {
  const { min, max } = rangoNivel(nivel);
  return (
    <section className="card pad mb">
      <h2 className="h3">Tu nivel: {formatNivel(nivel)}</h2>
      <div className="level-ruler" aria-hidden="true">
        <div className="track" />
        <div className="range" style={{ left: `${pct(min)}%`, width: `${pct(max) - pct(min)}%` }} />
        <div className="marker" style={{ left: `${pct(nivel)}%` }} />
        <div className="ticks">{MARCAS.map((n) => <span key={n}>{n}</span>)}</div>
      </div>
      <Notice icon={Info}>
        Aquí solo salen los partidos que piden nivel {rangoTexto(nivel)}, en clubes que emparejan por nivel. Los que no piden nivel
        y los de los demás clubes están en <Link className="enlace" to="/partidos?ver=todos">Todos</Link>.
      </Notice>
    </section>
  );
}
