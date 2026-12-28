import ErrorNotice from '../../../components/ErrorNotice.jsx';
import { paraMostrar } from '../errores.js';

/** ErrorNotice de clubes: sin los detalles internos (qué dependencia ha fallado en un 503) y con los límites del plan en una frase */
export default function ClubErrorNotice({ error, ...rest }) {
  return <ErrorNotice error={paraMostrar(error)} {...rest} />;
}
