import { describe, expect, it } from 'vitest';
import { clubBody, clubForm } from '../src/features/clubes/clubForm.js';

// El alta y la edición del club comparten formulario: una franja para todos los días.
describe('formulario del club (clubes)', () => {
  it('vacío para el alta, de 08:00 a 23:00', () => {
    expect(clubForm()).toEqual({ nombre: '', direccion: '', apertura: '08:00', cierre: '23:00' });
  });

  it('con los datos del club y su primera franja para editar', () => {
    const club = { nombre: 'Club Norte', direccion: 'Calle Feria 3, Sevilla', horario: [{ dias: [1, 2, 3, 4, 5], apertura: '09:00', cierre: '22:00' }] };
    expect(clubForm(club)).toEqual({ nombre: 'Club Norte', direccion: 'Calle Feria 3, Sevilla', apertura: '09:00', cierre: '22:00' });
  });

  it('el cuerpo lleva todos los campos editables, sin espacios en los extremos', () => {
    expect(clubBody({ nombre: ' Club Norte ', direccion: ' Calle Feria 3 ', apertura: '09:00', cierre: '22:00' })).toEqual({
      nombre: 'Club Norte',
      direccion: 'Calle Feria 3',
      horario: [{ dias: [1, 2, 3, 4, 5, 6, 7], apertura: '09:00', cierre: '22:00' }],
    });
  });
});
