const { Types } = require('mongoose');
const Partido = require('../../src/models/partido');
const { connectDb, disconnectDb, DB_TIMEOUT } = require('../helpers/db');

const id = () => new Types.ObjectId();
const jugadores = (n) => Array.from({ length: n }, id);
const resultado = [{ pareja1: 6, pareja2: 4 }, { pareja1: 7, pareja2: 5 }];

const datosValidos = (cambios = {}) => ({
  reservaId: id(),
  clubId: id(),
  inicio: new Date('2027-01-08T18:00:00Z'),
  organizadorId: id(),
  jugadores: jugadores(2),
  nivelObjetivo: 3.5,
  ...cambios,
});

/** Valida el partido y devuelve `{ campo: mensaje }` con los errores, o `{}` si es válido. */
async function erroresDe(datos) {
  try {
    await new Partido(datos).validate();
    return {};
  } catch (err) {
    return Object.fromEntries(Object.entries(err.errors).map(([campo, e]) => [campo, e.message]));
  }
}

describe('Modelo Partido', () => {
  describe('validación', () => {
    test('un partido válido empieza abierto, sin torneo y sin resultado', async () => {
      const partido = new Partido(datosValidos());

      await expect(partido.validate()).resolves.toBeUndefined();
      expect(partido.estado).toBe('abierto');
      expect(partido.torneoId).toBeNull();
      expect(partido.resultado).toHaveLength(0);
    });

    test('nivelObjetivo es opcional', async () => {
      expect(await erroresDe(datosValidos({ nivelObjetivo: undefined }))).toEqual({});
    });

    test('exige reservaId, clubId, inicio y organizadorId', async () => {
      const errores = await erroresDe({ jugadores: [] });

      expect(Object.keys(errores).sort()).toEqual(['clubId', 'inicio', 'organizadorId', 'reservaId']);
    });

    test('rechaza un inicio que no es una fecha', async () => {
      expect(await erroresDe(datosValidos({ inicio: 'mañana' }))).toHaveProperty('inicio');
    });

    test('rechaza un id que no es ObjectId', async () => {
      expect(await erroresDe(datosValidos({ reservaId: 'abc' }))).toHaveProperty('reservaId');
    });

    test('rechaza más de 4 jugadores', async () => {
      const errores = await erroresDe(datosValidos({ estado: 'aplazado', jugadores: jugadores(5) }));

      expect(errores.jugadores).toBe('Máximo 4 jugadores');
    });

    test.each([
      ['jugadores', 'Falta la lista de jugadores'],
      ['resultado', 'El resultado debe ser una lista de sets'],
    ])('%s: null es un error de validación, no un fallo interno', async (campo, mensaje) => {
      expect(await erroresDe(datosValidos({ [campo]: null }))).toEqual({ [campo]: mensaje });
    });

    test('rechaza un jugador repetido', async () => {
      const repetido = id();
      const errores = await erroresDe(datosValidos({ jugadores: [repetido, repetido] }));

      expect(errores.jugadores).toBe('Un jugador no puede estar dos veces');
    });

    test.each([0.5, 7.5])('rechaza nivelObjetivo %p fuera de 1–7', async (nivel) => {
      expect(await erroresDe(datosValidos({ nivelObjetivo: nivel }))).toHaveProperty('nivelObjetivo');
    });

    test('rechaza un estado que no existe', async () => {
      expect(await erroresDe(datosValidos({ estado: 'suspendido' }))).toHaveProperty('estado');
    });
  });

  describe('jugadores según el estado', () => {
    test('un partido abierto no puede tener 4 jugadores', async () => {
      const errores = await erroresDe(datosValidos({ jugadores: jugadores(4) }));

      expect(errores.jugadores).toMatch(/abierto/);
    });

    test('un partido completo necesita 4 jugadores', async () => {
      expect(await erroresDe(datosValidos({ estado: 'completo', jugadores: jugadores(4) }))).toEqual({});
      expect((await erroresDe(datosValidos({ estado: 'completo', jugadores: jugadores(3) }))).jugadores).toMatch(/completo/);
    });

    test.each(['aplazado', 'cancelado'])('un partido %s admite cualquier número de jugadores', async (estado) => {
      expect(await erroresDe(datosValidos({ estado, jugadores: jugadores(1) }))).toEqual({});
    });

    test('la regla se comprueba también al cambiar solo el estado', async () => {
      const partido = new Partido(datosValidos({ jugadores: jugadores(3) }));
      partido.estado = 'completo';

      await expect(partido.validate()).rejects.toThrow(/completo tiene 4 jugadores/);
    });
  });

  describe('resultado', () => {
    test('un partido jugado con 4 jugadores y resultado es válido', async () => {
      expect(await erroresDe(datosValidos({ estado: 'jugado', jugadores: jugadores(4), resultado }))).toEqual({});
    });

    test('admite un partido a un solo set', async () => {
      const unSet = [{ pareja1: 6, pareja2: 4 }];

      expect(await erroresDe(datosValidos({ estado: 'jugado', jugadores: jugadores(4), resultado: unSet }))).toEqual({});
    });

    test('un partido jugado necesita el resultado', async () => {
      const errores = await erroresDe(datosValidos({ estado: 'jugado', jugadores: jugadores(4) }));

      expect(errores.resultado).toBe('Un partido jugado necesita el resultado');
    });

    test('solo un partido jugado tiene resultado', async () => {
      const errores = await erroresDe(datosValidos({ resultado }));

      expect(errores.resultado).toBe('Solo un partido jugado tiene resultado');
    });

    const SIN_GANADORA = 'Ninguna pareja va ganando: el partido no se puede marcar como jugado';
    const A_MEDIAS = 'Solo el último set puede quedar a medias';
    const IMPOSIBLE = 'Hay un set con un marcador imposible';

    const erroresConSets = (...marcadores) =>
      erroresDe(
        datosValidos({
          estado: 'jugado',
          jugadores: jugadores(4),
          resultado: marcadores.map(([pareja1, pareja2]) => ({ pareja1, pareja2 })),
        }),
      );

    test.each([
      ['6-3, 3-5', [[6, 3], [3, 5]]],
      ['6-3, 3-6, 4-2', [[6, 3], [3, 6], [4, 2]]],
      ['4-2', [[4, 2]]],
      ['6-3, 2-2', [[6, 3], [2, 2]]],
    ])('admite %s: hay ganadora aunque el último set quede a medias', async (_caso, marcadores) => {
      expect(await erroresConSets(...marcadores)).toEqual({});
    });

    test.each([
      ['6-3, 3-6, 2-2', [[6, 3], [3, 6], [2, 2]], SIN_GANADORA],
      ['6-3, 3-6', [[6, 3], [3, 6]], SIN_GANADORA],
      ['6-6', [[6, 6]], SIN_GANADORA],
      ['4-2, 6-3', [[4, 2], [6, 3]], A_MEDIAS],
      ['6-3, 5-5, 6-2', [[6, 3], [5, 5], [6, 2]], A_MEDIAS],
      ['8-2', [[8, 2]], IMPOSIBLE],
      ['6-3, 7-3', [[6, 3], [7, 3]], IMPOSIBLE],
      ['8-6, 6-3', [[8, 6], [6, 3]], IMPOSIBLE],
    ])('rechaza %s', async (_caso, marcadores, mensaje) => {
      expect(await erroresConSets(...marcadores)).toEqual({ resultado: mensaje });
    });

    test('rechaza un set null sin enseñar el error interno', async () => {
      const errores = await erroresDe(datosValidos({ estado: 'jugado', jugadores: jugadores(4), resultado: [null] }));

      expect(errores).toEqual({ resultado: IMPOSIBLE });
    });

    test('rechaza juegos negativos o con decimales', async () => {
      const errores = await erroresDe(datosValidos({ estado: 'jugado', jugadores: jugadores(4), resultado: [{ pareja1: -1, pareja2: 2.5 }] }));

      expect(errores).toHaveProperty(['resultado.0.pareja1']);
      expect(errores).toHaveProperty(['resultado.0.pareja2']);
    });

    test('rechaza más de 3 sets', async () => {
      const cuatroSets = [...resultado, ...resultado];
      const errores = await erroresDe(datosValidos({ estado: 'jugado', jugadores: jugadores(4), resultado: cuatroSets }));

      expect(errores.resultado).toBe('Máximo 3 sets');
    });
  });

  describe('con Mongo', () => {
    beforeAll(async () => {
      await connectDb();
      await Partido.init();
    }, DB_TIMEOUT);
    afterAll(disconnectDb);

    test('una reserva solo puede tener un partido (índice único en reservaId)', async () => {
      const reservaId = id();
      await Partido.create(datosValidos({ reservaId }));

      await expect(Partido.create(datosValidos({ reservaId }))).rejects.toMatchObject({ code: 11000 });
    });

    test('uno ya guardado sin inicio (anterior a T49) se puede seguir modificando', async () => {
      const { id: partidoId } = await Partido.create(datosValidos());
      await Partido.updateOne({ _id: partidoId }, { $unset: { inicio: 1 } });
      const partido = await Partido.findById(partidoId);

      await expect(partido.set('estado', 'cancelado').save()).resolves.toMatchObject({ estado: 'cancelado' });
    });

    test('sin pareja ganadora no se guarda como jugado: sigue completo', async () => {
      const partido = await Partido.create(datosValidos({ estado: 'completo', jugadores: jugadores(4) }));
      partido.set({ estado: 'jugado', resultado: [{ pareja1: 6, pareja2: 3 }, { pareja1: 3, pareja2: 6 }] });

      await expect(partido.save()).rejects.toThrow(/Ninguna pareja va ganando/);
      expect(await Partido.findById(partido.id)).toMatchObject({ estado: 'completo', resultado: [] });
    });

    test('la regla se comprueba también al corregir un solo set ya guardado', async () => {
      const partido = await Partido.create(datosValidos({ estado: 'jugado', jugadores: jugadores(4), resultado }));
      partido.resultado[0].pareja1 = 8;

      await expect(partido.save()).rejects.toThrow(/marcador imposible/);
    });

    test('toJSON expone id y las fechas, sin _id ni __v', async () => {
      const partido = await Partido.create(datosValidos());

      const json = partido.toJSON();

      expect(json).toMatchObject({ id: partido.id, estado: 'abierto', creadoEn: expect.any(Date), actualizadoEn: expect.any(Date) });
      expect(json).not.toHaveProperty('_id');
      expect(json).not.toHaveProperty('__v');
    });
  });
});
