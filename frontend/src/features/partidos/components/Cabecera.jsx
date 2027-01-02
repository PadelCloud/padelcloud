import { formatTime } from '../../../utils/format.js';

const texto = (fecha, opts) => fecha.toLocaleDateString('es-ES', opts).replace('.', '');

/** Día y mes en grande, como un marcador */
export function Fecha({ inicio }) {
  if (!inicio) return <div className="match-date"><span className="d">–</span></div>;
  const fecha = new Date(inicio);
  return (
    <div className="match-date">
      <span className="d">{fecha.getDate()}</span>
      <span className="m">{texto(fecha, { month: 'short' })}</span>
    </div>
  );
}

/** Fecha, hora y club. `inicio` sale del partido: quien busca partido no puede leer la reserva. */
export default function Cabecera({ inicio, fin, lugar, children }) {
  const dia = inicio ? texto(new Date(inicio), { weekday: 'long' }) : 'Sin fecha';
  return (
    <div className="match-top">
      <Fecha inicio={inicio} />
      <div className="grow">
        <div className="h3 num match-when">{dia}{inicio && ` · ${formatTime(inicio)}`}{fin && ` – ${formatTime(fin)}`}</div>
        <div className="small muted">{lugar}</div>
      </div>
      {children}
    </div>
  );
}
