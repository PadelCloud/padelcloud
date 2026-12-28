import { useState } from 'react';
import Drawer from '../../../components/Drawer.jsx';
import Button from '../../../components/Button.jsx';
import ClubFields from './ClubFields.jsx';
import { clubBody, clubForm } from '../clubForm.js';

/** Editar los datos del club (PUT /clubes/{id} reemplaza el recurso: se envían todos los campos editables) */
export default function ClubFormDrawer({ open, club, onClose, onSave }) {
  const [form, setForm] = useState(() => clubForm(club));
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await onSave(clubBody(form));
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Datos del club"
      footer={<Button type="submit" form="club-form" variant="court" block loading={saving}>Guardar cambios</Button>}
    >
      <form id="club-form" className="form" onSubmit={submit} noValidate>
        <ClubFields form={form} setForm={setForm} error={error} />
      </form>
    </Drawer>
  );
}
