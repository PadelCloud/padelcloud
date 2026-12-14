const { Types } = require('mongoose');
const Partido = require('../../src/models/partido');
const { connectDb, disconnectDb, DB_TIMEOUT } = require('../helpers/db');

const id = () => new Types.ObjectId();
const jugadores = (n) => Array.from({ length: n }, id);
const resultado = [{ pareja1: 6, pareja2: 4 }, { pareja1: 7, pareja2: 5 }];

const datosValidos = (cambios = {}) => ({
  reservaId: id(),
  clubId: id(),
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

    test('exige reservaId, clubId y organizadorId', async () => {
      const errores = await erroresDe({ jugadores: [] });

      expect(Object.keys(errores).sort()).toEqual(['clubId', 'organizadorId', 'reservaId']);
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

    test('rechaza un partido jugado sin pareja ganadora (1-1 en sets)', async () => {
      const empate = [{ pareja1: 6, pareja2: 4 }, { pareja1: 4, pareja2: 6 }];
      const errores = await erroresDe(datosValidos({ estado: 'jugado', jugadores: jugadores(4), resultado: empate }));

      expect(errores).toEqual({ resultado: 'Una pareja tiene que ganar más sets que la otra' });
    });

    test('un set no puede acabar en empate', async () => {
      const errores = await erroresDe(datosValidos({ estado: 'jugado', jugadores: jugadores(4), resultado: [{ pareja1: 6, pareja2: 6 }] }));

      expect(errores['resultado.0.pareja2']).toBe('Un set no puede acabar en empate');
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

    test('toJSON expone id y las fechas, sin _id ni __v', async () => {
      const partido = await Partido.create(datosValidos());

      const json = partido.toJSON();

      expect(json).toMatchObject({ id: partido.id, estado: 'abierto', creadoEn: expect.any(Date), actualizadoEn: expect.any(Date) });
      expect(json).not.toHaveProperty('_id');
      expect(json).not.toHaveProperty('__v');
    });
  });
});
