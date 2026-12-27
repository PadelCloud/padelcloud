const { Types } = require('mongoose');
const Torneo = require('../../src/models/torneo');

const id = () => new Types.ObjectId();
const fecha = (iso) => new Date(iso);

/** Partido de torneo de `horas` horas en una pista, empezando a la hora dada (UTC). */
const partido = (inicio, { horas = 1, pistaId = id() } = {}) => {
  const comienzo = fecha(inicio);
  return { pistaId, inicio: comienzo, fin: new Date(comienzo.getTime() + horas * 3_600_000) };
};

const pareja = () => ({ jugador1: id(), jugador2: id() });

const datosValidos = (cambios = {}) => ({
  clubId: id(),
  nombre: 'Torneo de Reyes',
  categoria: '3a',
  fechaInicio: fecha('2027-01-09T00:00:00Z'),
  fechaFin: fecha('2027-01-10T23:59:59Z'),
  plazas: 8,
  partidos: [partido('2027-01-09T10:00:00Z'), partido('2027-01-09T11:00:00Z', { horas: 2 })],
  ...cambios,
});

/** Valida el torneo y devuelve `{ campo: mensaje }` con los errores, o `{}` si es válido. */
async function erroresDe(datos) {
  try {
    await new Torneo(datos).validate();
    return {};
  } catch (err) {
    return Object.fromEntries(Object.entries(err.errors).map(([campo, e]) => [campo, e.message]));
  }
}

describe('Modelo Torneo', () => {
  describe('campos', () => {
    test('un torneo válido empieza pendiente y sin parejas inscritas', async () => {
      const torneo = new Torneo(datosValidos());

      await expect(torneo.validate()).resolves.toBeUndefined();
      expect(torneo.estado).toBe('pendiente');
      expect(torneo.inscritos).toHaveLength(0);
    });

    test('sin motivo de rechazo hasta que la saga lo rechaza', () => {
      expect(new Torneo(datosValidos()).motivoRechazo).toBeNull();
      expect(new Torneo(datosValidos({ estado: 'rechazado', motivoRechazo: 'Pista ocupada' })).motivoRechazo).toBe('Pista ocupada');
    });

    test('exige club, nombre, categoría, fechas, plazas y partidos', async () => {
      const errores = await erroresDe({});

      expect(Object.keys(errores).sort()).toEqual(
        ['categoria', 'clubId', 'fechaFin', 'fechaInicio', 'nombre', 'partidos', 'plazas'].sort(),
      );
    });

    test('quita los espacios del nombre y no admite uno vacío', async () => {
      expect(new Torneo(datosValidos({ nombre: '  Open  ' })).nombre).toBe('Open');
      expect(await erroresDe(datosValidos({ nombre: '   ' }))).toHaveProperty('nombre');
    });

    test.each(['1a', '2a', '3a', '4a', '5a'])('admite la categoría %s', async (categoria) => {
      expect(await erroresDe(datosValidos({ categoria }))).toEqual({});
    });

    test.each(['6a', '3ª', ''])('rechaza la categoría %p', async (categoria) => {
      expect(await erroresDe(datosValidos({ categoria }))).toHaveProperty('categoria');
    });

    test('rechaza un estado que no existe', async () => {
      expect(await erroresDe(datosValidos({ estado: 'cancelado' }))).toHaveProperty('estado');
    });

    test('la fecha de fin no puede ser anterior a la de inicio', async () => {
      const errores = await erroresDe(
        datosValidos({ fechaInicio: fecha('2027-01-10T00:00:00Z'), fechaFin: fecha('2027-01-09T00:00:00Z'), partidos: [] }),
      );

      expect(errores.fechaFin).toBe('La fecha de fin no puede ser anterior a la de inicio');
    });

    test.each([1, 2.5, 65])('rechaza %p plazas (entero entre 2 y 64)', async (plazas) => {
      expect(await erroresDe(datosValidos({ plazas }))).toHaveProperty('plazas');
    });

    test('el JSON lleva id y no _id', () => {
      const json = new Torneo(datosValidos()).toJSON();

      expect(json.id).toEqual(expect.any(String));
      expect(json).not.toHaveProperty('_id');
    });
  });

  describe('partidos', () => {
    test('necesita al menos un partido', async () => {
      expect((await erroresDe(datosValidos({ partidos: [] }))).partidos).toBe('El torneo necesita al menos un partido');
    });

    test('rechaza más de 63 partidos', async () => {
      const partidos = Array.from({ length: 64 }, () => partido('2027-01-09T10:00:00Z'));

      expect((await erroresDe(datosValidos({ partidos }))).partidos).toBe('Máximo 63 partidos');
    });

    test('cada partido necesita pista, inicio y fin', async () => {
      const errores = await erroresDe(datosValidos({ partidos: [{}] }));

      expect(Object.keys(errores).sort()).toEqual(['partidos.0.fin', 'partidos.0.inicio', 'partidos.0.pistaId']);
    });

    test.each([
      ['empieza a y media', '2027-01-09T10:30:00Z', 1],
      ['dura 3 horas', '2027-01-09T10:00:00Z', 3],
    ])('rechaza un partido que %s: se reserva por horas completas, 1 o 2 h', async (_caso, inicio, horas) => {
      const errores = await erroresDe(datosValidos({ partidos: [partido(inicio, { horas })] }));

      expect(errores['partidos.0.fin'] ?? errores['partidos.0.inicio']).toBe(
        'Se reserva por horas completas: empieza en punto y dura 1 o 2 h',
      );
    });

    test('rechaza un partido fuera de las fechas del torneo', async () => {
      const errores = await erroresDe(datosValidos({ partidos: [partido('2027-01-11T10:00:00Z')] }));

      expect(errores.partidos).toBe('Todos los partidos tienen que estar dentro de las fechas del torneo');
    });

    describe('las fechas del torneo son días (como las da un <input type="date">)', () => {
      const porDias = (fechaInicio, fechaFin, partidos) => datosValidos({ fechaInicio, fechaFin, partidos });

      test('un partido del último día entra aunque fechaFin venga sin hora', async () => {
        expect(await erroresDe(porDias('2027-01-09', '2027-01-10', [partido('2027-01-10T17:00:00Z')]))).toEqual({});
      });

      test('un torneo de un solo día admite partidos ese día', async () => {
        expect(await erroresDe(porDias('2027-01-09', '2027-01-09', [partido('2027-01-09T10:00:00Z')]))).toEqual({});
      });

      test('un partido que acaba pasada la medianoche del último día queda fuera', async () => {
        const errores = await erroresDe(porDias('2027-01-09', '2027-01-10', [partido('2027-01-10T23:00:00Z', { horas: 2 })]));

        expect(errores.partidos).toBe('Todos los partidos tienen que estar dentro de las fechas del torneo');
      });

      test('un partido del día anterior al inicio queda fuera', async () => {
        const errores = await erroresDe(porDias('2027-01-09', '2027-01-10', [partido('2027-01-08T22:00:00Z')]));

        expect(errores.partidos).toBe('Todos los partidos tienen que estar dentro de las fechas del torneo');
      });

      test('inicio y fin el mismo día no es un error aunque fechaFin lleve una hora anterior', async () => {
        const errores = await erroresDe(
          porDias('2027-01-09T18:00:00Z', '2027-01-09T08:00:00Z', [partido('2027-01-09T10:00:00Z')]),
        );

        expect(errores).toEqual({});
      });
    });

    test('rechaza dos partidos que se solapan en la misma pista', async () => {
      const pistaId = id();
      const partidos = [partido('2027-01-09T10:00:00Z', { horas: 2, pistaId }), partido('2027-01-09T11:00:00Z', { pistaId })];

      expect((await erroresDe(datosValidos({ partidos }))).partidos).toBe('Dos partidos se solapan en la misma pista');
    });

    test('admite partidos a la misma hora en pistas distintas y seguidos en la misma pista', async () => {
      const pistaId = id();
      const partidos = [
        partido('2027-01-09T10:00:00Z', { pistaId }),
        partido('2027-01-09T11:00:00Z', { pistaId }),
        partido('2027-01-09T10:00:00Z'),
      ];

      expect(await erroresDe(datosValidos({ partidos }))).toEqual({});
    });

    test('reservaId es opcional: lo pone la saga', async () => {
      const conReserva = { ...partido('2027-01-09T10:00:00Z'), reservaId: id() };

      expect(await erroresDe(datosValidos({ partidos: [conReserva] }))).toEqual({});
      expect(new Torneo(datosValidos()).partidos[0].reservaId).toBeNull();
    });
  });

  describe('inscritos', () => {
    test('admite parejas hasta llenar las plazas', async () => {
      expect(await erroresDe(datosValidos({ plazas: 2, inscritos: [pareja(), pareja()] }))).toEqual({});
    });

    test('no admite más parejas que plazas', async () => {
      const errores = await erroresDe(datosValidos({ plazas: 2, inscritos: [pareja(), pareja(), pareja()] }));

      expect(errores.inscritos).toBe('Hay más parejas inscritas que plazas');
    });

    test('cada pareja necesita sus dos jugadores', async () => {
      const errores = await erroresDe(datosValidos({ inscritos: [{ jugador1: id() }] }));

      expect(errores).toHaveProperty(['inscritos.0.jugador2']);
    });

    test('un jugador no puede estar dos veces, ni en la misma pareja ni en dos', async () => {
      const repetido = id();

      expect((await erroresDe(datosValidos({ inscritos: [{ jugador1: repetido, jugador2: repetido }] }))).inscritos).toBe(
        'Un jugador no puede estar inscrito dos veces',
      );
      expect(
        (await erroresDe(datosValidos({ inscritos: [{ jugador1: repetido, jugador2: id() }, { jugador1: id(), jugador2: repetido }] })))
          .inscritos,
      ).toBe('Un jugador no puede estar inscrito dos veces');
    });

    test('inscritos a null es un error de validación, no un fallo interno', async () => {
      expect(await erroresDe(datosValidos({ inscritos: null }))).toHaveProperty('inscritos');
    });
  });
});
