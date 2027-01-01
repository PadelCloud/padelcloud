const request = require('supertest');
const app = require('../../src/app');
const Partido = require('../../src/models/partido');
const JugadorMV = require('../../src/models/jugadorMV');
const AppError = require('../../src/errors/AppError');
const reservas = require('../../src/clients/reservas');
const { connectDb, disconnectDb, DB_TIMEOUT } = require('../helpers/db');
const { tokenJugador, tokenAdmin, newId } = require('../helpers/tokens');
const { reservaDe, guardarPartido, reservasCaido } = require('../helpers/partidos');

// Reservas se mockea entero: el cliente HTTP (x-internal-key, 404 como hecho…) se prueba en tests/unit/clientes.
jest.mock('../../src/clients/reservas');

const API = '/api/v1/partidos';
const organizadorId = newId();
const jugadorId = newId();
const token = tokenJugador(jugadorId);
const HACE_UN_MINUTO = () => new Date(Date.now() - 60_000).toISOString();

const unirse = (quien, id, body) => request(app).post(`${API}/${id}/jugadores`).set('Authorization', `Bearer ${quien}`).send(body);
const salir = (quien, id, quienSale) =>
  request(app).delete(`${API}/${id}/jugadores/${quienSale}`).set('Authorization', `Bearer ${quien}`);

const enBd = (partido) => Partido.findById(partido.id);
const idsEnBd = async (partido) => (await enBd(partido)).jugadores.map(String);
const error = (status, code) => new AppError(status, code, `Error ${code} de Reservas`);
const conJwtDe = (quien) => expect.objectContaining({ authorization: `Bearer ${quien}` });

/** Partido del organizador con los jugadores que se pidan además de él. */
const partidoCon = (otros = [], cambios = {}) => {
  const jugadores = [organizadorId, ...otros];
  return guardarPartido({ organizadorId, jugadores, estado: jugadores.length === 4 ? 'completo' : 'abierto', ...cambios });
};
const ficha = (cambios = {}) => JugadorMV.create({ jugadorId, nombre: 'Ana', nivel: 3.5, elo: 1500, ciudad: 'Sevilla', ...cambios });

/** Reservas con memoria: como la de verdad, nunca pasa de 4 jugadores ni repite a nadie. */
function reservasConMemoria(iniciales) {
  const dentro = new Set(iniciales);
  reservas.unirJugador.mockImplementation(async (reservaId, id) => {
    if (dentro.has(id) || dentro.size >= 4) throw error(409, 'CONFLICT');
    dentro.add(id);
  });
  reservas.quitarJugador.mockImplementation(async (reservaId, id) => void dentro.delete(id));
  reservas.obtener.mockImplementation(async (id) => reservaDe(organizadorId, { id: String(id), jugadores: [...dentro] }));
  return dentro;
}

/** Hace que el primer save() se encuentre con que `cambio` ya ha pasado, como si otra petición se adelantara. */
function justoAntesDeGuardar(cambio) {
  const save = Partido.prototype.save;
  jest.spyOn(Partido.prototype, 'save').mockImplementationOnce(async function guardar(...args) {
    await cambio();
    return save.apply(this, args);
  });
}

beforeAll(async () => {
  await connectDb();
  await Partido.init();
}, DB_TIMEOUT);
afterAll(disconnectDb);

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  reservas.unirJugador.mockResolvedValue({});
  reservas.quitarJugador.mockResolvedValue(undefined);
  reservas.obtener.mockImplementation(async (id) => reservaDe(organizadorId, { id: String(id) }));
});
afterEach(async () => {
  jest.resetAllMocks();
  jest.restoreAllMocks();
  await Promise.all([Partido.deleteMany({}), JugadorMV.deleteMany({})]);
});

describe('POST /partidos/{id}/jugadores · unirse', () => {
  test('201 + Location: entra en la reserva con su JWT y en el partido', async () => {
    const partido = await partidoCon();

    const res = await unirse(token, partido.id);

    expect(res.status).toBe(201);
    expect(res.headers.location).toBe(`${API}/${partido.id}/jugadores/${jugadorId}`);
    expect(res.body).toMatchObject({ id: partido.id, estado: 'abierto', jugadores: [organizadorId, jugadorId] });
    expect(res.body).not.toHaveProperty('jugadoresReserva');
    expect(reservas.unirJugador).toHaveBeenCalledTimes(1);
    expect(reservas.unirJugador.mock.calls[0].slice(0, 2).map(String)).toEqual([String(partido.reservaId), jugadorId]);
    expect(reservas.unirJugador.mock.calls[0][2]).toEqual(conJwtDe(token));
    expect(await idsEnBd(partido)).toEqual([organizadorId, jugadorId]);
    expect(reservas.quitarJugador).not.toHaveBeenCalled();
  });

  test('201: el cuarto jugador deja el partido completo', async () => {
    const partido = await partidoCon([newId(), newId()]);

    const res = await unirse(token, partido.id);

    expect(res.status).toBe(201);
    expect(res.body.estado).toBe('completo');
    expect((await enBd(partido)).estado).toBe('completo');
  });

  test('401 sin token', async () => {
    const res = await request(app).post(`${API}/${newId()}/jugadores`);

    expect(res.status).toBe(401);
  });

  test('403 si es un admin_club', async () => {
    const partido = await partidoCon();

    const res = await unirse(tokenAdmin(String(partido.clubId)), partido.id);

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('FORBIDDEN');
    expect(reservas.unirJugador).not.toHaveBeenCalled();
  });

  test.each([[42], [true], [{ id: 'x' }], [['a', 'b']]])(
    '400 VALIDATION_ERROR si el jugadorId del cuerpo no es texto (%j), sin llamar a Reservas',
    async (noEsTexto) => {
      const partido = await partidoCon();

      const res = await unirse(token, partido.id, { jugadorId: noEsTexto });

      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ error: 'VALIDATION_ERROR', details: [expect.objectContaining({ field: 'jugadorId' })] });
      expect(reservas.unirJugador).not.toHaveBeenCalled();
    },
  );

  test('201 si el cuerpo trae su propio jugadorId y 403 si trae el de otro', async () => {
    const partido = await partidoCon();

    const deOtro = await unirse(token, partido.id, { jugadorId: newId() });
    expect(deOtro.status).toBe(403);
    expect(reservas.unirJugador).not.toHaveBeenCalled();

    expect((await unirse(token, partido.id, { jugadorId })).status).toBe(201);
  });

  test('400 INVALID_ID si el id del partido no es válido y 404 si no existe', async () => {
    const invalido = await unirse(token, 'no-es-un-id');
    const inexistente = await unirse(token, newId());

    expect([invalido.status, invalido.body.error]).toEqual([400, 'INVALID_ID']);
    expect([inexistente.status, inexistente.body.error]).toEqual([404, 'NOT_FOUND']);
    expect(reservas.unirJugador).not.toHaveBeenCalled();
  });

  test('409 CONFLICT si está completo, sin llamar a Reservas', async () => {
    const partido = await partidoCon([newId(), newId(), newId()]);

    const res = await unirse(token, partido.id);

    expect([res.status, res.body.error]).toEqual([409, 'CONFLICT']);
    expect(reservas.unirJugador).not.toHaveBeenCalled();
  });

  test('409 CONFLICT si ya estaba en el partido', async () => {
    const partido = await partidoCon([jugadorId]);

    const res = await unirse(token, partido.id);

    expect([res.status, res.body.error]).toEqual([409, 'CONFLICT']);
    expect(reservas.unirJugador).not.toHaveBeenCalled();
    expect(await idsEnBd(partido)).toEqual([organizadorId, jugadorId]);
  });

  test.each(['aplazado', 'cancelado', 'jugado'])('409 INVALID_STATE si está %s', async (estado) => {
    const jugado = estado === 'jugado';
    const partido = await partidoCon(jugado ? [newId(), newId(), newId()] : [], {
      estado,
      ...(jugado && { resultado: [{ pareja1: 6, pareja2: 2 }] }),
    });

    const res = await unirse(token, partido.id);

    expect([res.status, res.body.error]).toEqual([409, 'INVALID_STATE']);
    expect(reservas.unirJugador).not.toHaveBeenCalled();
  });

  test('403 en un partido de torneo: a esos jugadores los pone el club', async () => {
    const partido = await guardarPartido({ torneoId: newId(), jugadores: [], jugadoresReserva: [] });

    const res = await unirse(token, partido.id);

    expect([res.status, res.body.error]).toEqual([403, 'FORBIDDEN']);
    expect(reservas.unirJugador).not.toHaveBeenCalled();
  });

  describe('nivel', () => {
    test.each([3, 4])('201 en el extremo del rango (partido 3.5, jugador %d)', async (nivel) => {
      const partido = await partidoCon([], { nivelObjetivo: 3.5 });
      await ficha({ nivel });

      expect((await unirse(token, partido.id)).status).toBe(201);
    });

    test.each([2.5, 4.5])('403 fuera del rango (partido 3.5, jugador %d), sin llamar a Reservas', async (nivel) => {
      const partido = await partidoCon([], { nivelObjetivo: 3.5 });
      await ficha({ nivel });

      const res = await unirse(token, partido.id);

      expect([res.status, res.body.error]).toEqual([403, 'FORBIDDEN']);
      expect(reservas.unirJugador).not.toHaveBeenCalled();
    });

    test('503 si el partido pide nivel y el jugador aún no está en JugadorMV', async () => {
      const partido = await partidoCon([], { nivelObjetivo: 3.5 });

      const res = await unirse(token, partido.id);

      expect([res.status, res.body.error]).toEqual([503, 'SERVICE_UNAVAILABLE']);
      expect(reservas.unirJugador).not.toHaveBeenCalled();
    });

    test('503 si su ficha está eliminada: cuenta como que no está', async () => {
      const partido = await partidoCon([], { nivelObjetivo: 3.5 });
      await JugadorMV.create({ jugadorId, eliminado: true });

      expect((await unirse(token, partido.id)).status).toBe(503);
    });
  });

  describe('errores de Reservas', () => {
    test.each([
      [403, 'FORBIDDEN'],
      [404, 'NOT_FOUND'],
      [409, 'INVALID_STATE'],
    ])('%d %s se devuelve tal cual y el partido no cambia', async (status, code) => {
      const partido = await partidoCon();
      reservas.unirJugador.mockRejectedValue(error(status, code));

      const res = await unirse(token, partido.id);

      expect([res.status, res.body.error]).toEqual([status, code]);
      expect(await idsEnBd(partido)).toEqual([organizadorId]);
      expect(reservas.quitarJugador).not.toHaveBeenCalled();
    });

    test('503 si Reservas no responde: se deshace el alta por si la había guardado', async () => {
      const partido = await partidoCon();
      reservas.unirJugador.mockRejectedValue(reservasCaido());

      const res = await unirse(token, partido.id);

      expect([res.status, res.body.error]).toEqual([503, 'SERVICE_UNAVAILABLE']);
      expect(reservas.quitarJugador).toHaveBeenCalledWith(partido.reservaId, jugadorId, conJwtDe(token));
      expect(await idsEnBd(partido)).toEqual([organizadorId]);
    });

    test('503 también si no se puede deshacer', async () => {
      const partido = await partidoCon();
      reservas.unirJugador.mockRejectedValue(reservasCaido());
      reservas.quitarJugador.mockRejectedValue(reservasCaido());

      expect((await unirse(token, partido.id)).status).toBe(503);
    });

    test('409 CONFLICT y ya estaba en la reserva: 201 como si el alta hubiera ido bien', async () => {
      const partido = await partidoCon();
      reservas.unirJugador.mockRejectedValue(error(409, 'CONFLICT'));
      reservas.obtener.mockResolvedValue(reservaDe(organizadorId, { jugadores: [organizadorId, jugadorId] }));

      const res = await unirse(token, partido.id);

      expect(res.status).toBe(201);
      expect(reservas.obtener).toHaveBeenCalledWith(partido.reservaId, conJwtDe(token));
      expect(await idsEnBd(partido)).toEqual([organizadorId, jugadorId]);
    });

    test.each([
      ['no aparece en la reserva', () => reservas.obtener.mockResolvedValue(reservaDe(organizadorId))],
      ['no puede ver la reserva (403)', () => reservas.obtener.mockRejectedValue(error(403, 'FORBIDDEN'))],
    ])('409 CONFLICT si %s: está llena o tiene otra reserva a esa hora', async (caso, prepara) => {
      const partido = await partidoCon();
      reservas.unirJugador.mockRejectedValue(error(409, 'CONFLICT'));
      prepara();

      const res = await unirse(token, partido.id);

      expect(res.status).toBe(409);
      expect(res.body).toMatchObject({ error: 'CONFLICT', message: 'Error CONFLICT de Reservas' });
      expect(await idsEnBd(partido)).toEqual([organizadorId]);
    });

    test('503 si da 409 CONFLICT y después no responde al GET', async () => {
      const partido = await partidoCon();
      reservas.unirJugador.mockRejectedValue(error(409, 'CONFLICT'));
      reservas.obtener.mockRejectedValue(reservasCaido());

      expect((await unirse(token, partido.id)).status).toBe(503);
    });
  });

  describe('si falla al guardar el partido', () => {
    test('500 y se deshace el alta en Reservas', async () => {
      const partido = await partidoCon();
      jest.spyOn(Partido.prototype, 'save').mockRejectedValueOnce(new Error('Mongo caído'));

      const res = await unirse(token, partido.id);

      expect(res.status).toBe(500);
      expect(reservas.quitarJugador).toHaveBeenCalledWith(partido.reservaId, jugadorId, conJwtDe(token));
      expect(await idsEnBd(partido)).toEqual([organizadorId]);
    });

    test('no se le echa de la reserva si ya estaba antes de esta petición', async () => {
      const partido = await partidoCon();
      reservas.unirJugador.mockRejectedValue(error(409, 'CONFLICT'));
      reservas.obtener.mockResolvedValue(reservaDe(organizadorId, { jugadores: [organizadorId, jugadorId] }));
      jest.spyOn(Partido.prototype, 'save').mockRejectedValueOnce(new Error('Mongo caído'));

      expect((await unirse(token, partido.id)).status).toBe(500);
      expect(reservas.quitarJugador).not.toHaveBeenCalled();
    });

    test('409 y se deshace si el partido se cancela mientras tanto', async () => {
      const partido = await partidoCon();
      justoAntesDeGuardar(() => Partido.updateOne({ _id: partido.id }, { $set: { estado: 'cancelado' }, $inc: { __v: 1 } }));

      const res = await unirse(token, partido.id);

      expect([res.status, res.body.error]).toEqual([409, 'INVALID_STATE']);
      expect(reservas.quitarJugador).toHaveBeenCalledTimes(1);
      expect(await idsEnBd(partido)).toEqual([organizadorId]);
    });

    test('404 y se deshace si el partido se borra mientras tanto', async () => {
      const partido = await partidoCon();
      justoAntesDeGuardar(() => Partido.deleteOne({ _id: partido.id }));

      const res = await unirse(token, partido.id);

      expect(res.status).toBe(404);
      expect(reservas.quitarJugador).toHaveBeenCalledTimes(1);
      expect(await enBd(partido)).toBeNull();
    });
  });

  describe('varios a la vez', () => {
    test('tres jugadores distintos llenan el partido sin pisarse', async () => {
      const partido = await partidoCon();
      const dentro = reservasConMemoria([organizadorId]);
      const nuevos = [newId(), newId(), newId()];

      const respuestas = await Promise.all(nuevos.map((id) => unirse(tokenJugador(id), partido.id)));

      expect(respuestas.map((r) => r.status)).toEqual([201, 201, 201]);
      const guardado = await enBd(partido);
      expect(guardado.estado).toBe('completo');
      expect(guardado.jugadores.map(String).sort()).toEqual([organizadorId, ...nuevos].sort());
      expect(dentro.size).toBe(4);
    });

    test('cinco jugadores para un solo hueco: entra uno y los demás 409', async () => {
      const otros = [newId(), newId()];
      const partido = await partidoCon(otros);
      const dentro = reservasConMemoria([organizadorId, ...otros]);

      const respuestas = await Promise.all(Array.from({ length: 5 }, () => unirse(tokenJugador(), partido.id)));

      expect(respuestas.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409]);
      const guardado = await enBd(partido);
      expect(guardado.estado).toBe('completo');
      expect(guardado.jugadores.map(String).sort()).toEqual([...dentro].sort());
    });

    test('nunca pasa de 4 aunque Reservas dejara entrar a todos: a quien sobra se le quita de la reserva', async () => {
      const partido = await partidoCon([newId(), newId()]);

      const respuestas = await Promise.all([unirse(tokenJugador(), partido.id), unirse(tokenJugador(), partido.id)]);

      expect(respuestas.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(await idsEnBd(partido)).toHaveLength(4);
    });

    test('doble clic: el jugador entra una sola vez y no se le quita de la reserva', async () => {
      const partido = await partidoCon();
      const dentro = reservasConMemoria([organizadorId]);

      const respuestas = await Promise.all([unirse(token, partido.id), unirse(token, partido.id)]);

      respuestas.forEach((r) => expect([201, 409]).toContain(r.status));
      expect(respuestas.map((r) => r.status)).toContain(201);
      expect(await idsEnBd(partido)).toEqual([organizadorId, jugadorId]);
      expect(dentro.has(jugadorId)).toBe(true);
    });

    test('un timeout no echa de la reserva a quien ya ha entrado con otra petición', async () => {
      const partido = await partidoCon();
      reservas.unirJugador.mockImplementation(async () => {
        await Partido.updateOne({ _id: partido.id }, { $push: { jugadores: jugadorId }, $inc: { __v: 1 } });
        throw reservasCaido();
      });

      expect((await unirse(token, partido.id)).status).toBe(503);
      expect(reservas.quitarJugador).not.toHaveBeenCalled();
    });

    test('uno se une y otro sale: los dos cambios quedan', async () => {
      const sale = newId();
      const otro = newId();
      const partido = await partidoCon([sale, otro]);
      reservasConMemoria([organizadorId, sale, otro]);

      const [alta, baja] = await Promise.all([unirse(token, partido.id), salir(tokenJugador(sale), partido.id, sale)]);

      expect([alta.status, baja.status]).toEqual([201, 204]);
      const guardado = await enBd(partido);
      expect(guardado.jugadores.map(String).sort()).toEqual([organizadorId, otro, jugadorId].sort());
      expect(guardado.estado).toBe('abierto');
    });
  });
});

describe('DELETE /partidos/{id}/jugadores/{jugadorId} · salir', () => {
  test('204: sale de la reserva con su JWT y del partido', async () => {
    const partido = await partidoCon([jugadorId]);

    const res = await salir(token, partido.id, jugadorId);

    expect(res.status).toBe(204);
    expect(res.body).toEqual({});
    expect(reservas.quitarJugador).toHaveBeenCalledWith(partido.reservaId, jugadorId, conJwtDe(token));
    expect(await idsEnBd(partido)).toEqual([organizadorId]);
  });

  test('204: un partido completo vuelve a abierto', async () => {
    const partido = await partidoCon([jugadorId, newId(), newId()]);

    expect((await salir(token, partido.id, jugadorId)).status).toBe(204);

    const guardado = await enBd(partido);
    expect(guardado.estado).toBe('abierto');
    expect(guardado.jugadores).toHaveLength(3);
  });

  test('204: uno aplazado sigue aplazado, sin mirar la reserva cancelada', async () => {
    const partido = await partidoCon([jugadorId], { estado: 'aplazado' });

    expect((await salir(token, partido.id, jugadorId)).status).toBe(204);

    expect((await enBd(partido)).estado).toBe('aplazado');
    expect(reservas.obtener).not.toHaveBeenCalled();
    expect(reservas.quitarJugador).toHaveBeenCalledTimes(1);
  });

  test('204: quien ya venía en la reserva deja de contar como suyo', async () => {
    const partido = await partidoCon([jugadorId], { jugadoresReserva: [organizadorId, jugadorId] });

    expect((await salir(token, partido.id, jugadorId)).status).toBe(204);

    expect((await enBd(partido)).jugadoresReserva.map(String)).toEqual([organizadorId]);
  });

  test('204 si lo quita el organizador o el admin del club', async () => {
    const otro = newId();
    const partido = await partidoCon([jugadorId, otro]);

    expect((await salir(tokenJugador(organizadorId), partido.id, jugadorId)).status).toBe(204);
    expect((await salir(tokenAdmin(String(partido.clubId)), partido.id, otro)).status).toBe(204);
    expect(await idsEnBd(partido)).toEqual([organizadorId]);
  });

  test('403 si lo quita otro jugador, aunque sea del partido, o el admin de otro club', async () => {
    const otro = newId();
    const partido = await partidoCon([jugadorId, otro]);

    for (const quien of [tokenJugador(otro), tokenJugador(), tokenAdmin()]) {
      const res = await salir(quien, partido.id, jugadorId);
      expect([res.status, res.body.error]).toEqual([403, 'FORBIDDEN']);
    }
    expect(reservas.quitarJugador).not.toHaveBeenCalled();
    expect(await idsEnBd(partido)).toHaveLength(3);
  });

  test('409 CONFLICT si es el organizador, lo pida él o el admin del club', async () => {
    const partido = await partidoCon([jugadorId]);

    for (const quien of [tokenJugador(organizadorId), tokenAdmin(String(partido.clubId))]) {
      const res = await salir(quien, partido.id, organizadorId);
      expect([res.status, res.body.error]).toEqual([409, 'CONFLICT']);
    }
    expect(reservas.quitarJugador).not.toHaveBeenCalled();
  });

  test('401 sin token, 400 si un id no es válido y 404 si no existe el partido o no está en él', async () => {
    const partido = await partidoCon();

    expect((await request(app).delete(`${API}/${partido.id}/jugadores/${jugadorId}`)).status).toBe(401);
    for (const res of [await salir(token, 'no-es-un-id', jugadorId), await salir(token, partido.id, 'no-es-un-id')]) {
      expect([res.status, res.body.error]).toEqual([400, 'INVALID_ID']);
    }
    for (const res of [await salir(token, newId(), jugadorId), await salir(token, partido.id, jugadorId)]) {
      expect([res.status, res.body.error]).toEqual([404, 'NOT_FOUND']);
    }
    expect(reservas.quitarJugador).not.toHaveBeenCalled();
  });

  test.each(['jugado', 'cancelado'])('409 INVALID_STATE si el partido está %s', async (estado) => {
    const partido = await partidoCon([jugadorId, newId(), newId()], {
      estado,
      ...(estado === 'jugado' && { resultado: [{ pareja1: 6, pareja2: 2 }] }),
    });

    const res = await salir(token, partido.id, jugadorId);

    expect([res.status, res.body.error]).toEqual([409, 'INVALID_STATE']);
    expect(reservas.quitarJugador).not.toHaveBeenCalled();
  });

  test('409 INVALID_STATE si el partido ya ha empezado: quien pierde no puede evitar el resultado', async () => {
    const partido = await partidoCon([jugadorId, newId(), newId()]);
    reservas.obtener.mockResolvedValue(reservaDe(organizadorId, { inicio: HACE_UN_MINUTO() }));

    const res = await salir(token, partido.id, jugadorId);

    expect([res.status, res.body.error]).toEqual([409, 'INVALID_STATE']);
    expect(reservas.quitarJugador).not.toHaveBeenCalled();
    expect((await enBd(partido)).estado).toBe('completo');
  });

  test('204 si la reserva empezada estaba cancelada (el evento aún no ha llegado)', async () => {
    const partido = await partidoCon([jugadorId]);
    reservas.obtener.mockResolvedValue(reservaDe(organizadorId, { inicio: HACE_UN_MINUTO(), estado: 'cancelada_lluvia' }));

    expect((await salir(token, partido.id, jugadorId)).status).toBe(204);
  });

  test.each([
    ['ya no está en la reserva (403), por ejemplo en un segundo intento', 403, 'FORBIDDEN'],
    ['la reserva ya no existe (404)', 404, 'NOT_FOUND'],
  ])('204 si %s', async (caso, status, code) => {
    const partido = await partidoCon([jugadorId]);
    reservas.obtener.mockRejectedValue(error(status, code));

    expect((await salir(token, partido.id, jugadorId)).status).toBe(204);
    expect(await idsEnBd(partido)).toEqual([organizadorId]);
  });

  test.each(['obtener', 'quitarJugador'])('503 si Reservas no responde (%s) y el partido no cambia', async (llamada) => {
    const partido = await partidoCon([jugadorId]);
    reservas[llamada].mockRejectedValue(reservasCaido());

    const res = await salir(token, partido.id, jugadorId);

    expect([res.status, res.body.error]).toEqual([503, 'SERVICE_UNAVAILABLE']);
    expect(await idsEnBd(partido)).toEqual([organizadorId, jugadorId]);
  });

  test('si falla al guardar, repetir el DELETE lo termina', async () => {
    const partido = await partidoCon([jugadorId]);
    jest.spyOn(Partido.prototype, 'save').mockRejectedValueOnce(new Error('Mongo caído'));

    expect((await salir(token, partido.id, jugadorId)).status).toBe(500);
    expect((await salir(token, partido.id, jugadorId)).status).toBe(204);
    expect(await idsEnBd(partido)).toEqual([organizadorId]);
  });

  test('dos que salen a la vez no se pisan', async () => {
    const otro = newId();
    const partido = await partidoCon([jugadorId, otro, newId()]);

    const respuestas = await Promise.all([salir(token, partido.id, jugadorId), salir(tokenJugador(otro), partido.id, otro)]);

    expect(respuestas.map((r) => r.status)).toEqual([204, 204]);
    const guardado = await enBd(partido);
    expect(guardado.jugadores).toHaveLength(2);
    expect(guardado.estado).toBe('abierto');
  });
});
