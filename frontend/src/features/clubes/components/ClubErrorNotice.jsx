import ErrorNotice from '../../../components/ErrorNotice.jsx';
import { sinDetallesInternos } from '../errores.js';

/** ErrorNotice sin los detalles internos de clubes (qué dependencia ha fallado en un 503) */
export default function ClubErrorNotice({ error, ...rest }) {
  return <ErrorNotice error={sinDetallesInternos(error)} {...rest} />;
}
