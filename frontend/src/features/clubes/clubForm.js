import { horarioSimple } from './horario.js';

/** Estado inicial del formulario del club a partir del club (o vacío, para el alta) */
export function clubForm(club) {
  const franja = club?.horario?.[0] || { apertura: '08:00', cierre: '23:00' };
  return { nombre: club?.nombre || '', direccion: club?.direccion || '', apertura: franja.apertura, cierre: franja.cierre };
}

/** Cuerpo de POST y PUT /clubes: PUT reemplaza el recurso, así que van todos los campos editables */
export const clubBody = (form) => ({ nombre: form.nombre.trim(), direccion: form.direccion.trim(), horario: horarioSimple(form.apertura, form.cierre) });
