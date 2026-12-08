import { TriangleAlert } from 'lucide-react';
import Notice from '../../../components/Notice.jsx';
import ErrorNotice from '../../../components/ErrorNotice.jsx';

export default function FormError({ error }) {
  if (error?.code === 'VALIDATION_ERROR' && error.details.length) {
    return (
      <Notice kind="bad" icon={TriangleAlert}>
        <b>Revisa los campos marcados en rojo.</b>
      </Notice>
    );
  }
  return <ErrorNotice error={error} />;
}
