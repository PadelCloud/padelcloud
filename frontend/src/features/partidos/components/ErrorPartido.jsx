import ErrorNotice from '../../../components/ErrorNotice.jsx';
import { traducir } from '../errores.js';

/** ErrorNotice con los mensajes de Partidos. Un error ya traducido por su acción se queda como está. */
export default function ErrorPartido({ error, ...rest }) {
  return <ErrorNotice error={error && traducir(error)} {...rest} />;
}
