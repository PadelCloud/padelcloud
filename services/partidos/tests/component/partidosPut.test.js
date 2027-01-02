const request = require('supertest');
const app = require('../../src/app');
const Partido = require('../../src/models/partido');
const JugadorMV = require('../../src/models/jugadorMV');
const AppError = require('../../src/errors/AppError');
const reservas = require('../../src/clients/reservas');
const ranking = require('../../src/clients/ranking');
const space = require('../../src/clients/space');
const { publicar } = require('../../src/events/publisher');
const { reintentarPendientes } = require('../../src/services/partidoElo');
const { register } = require('../../src/middlewares/metrics');
const { connectDb, disconnectDb, DB_TIMEOUT } = require('../helpers/db');
const { tokenJugador, tokenAdmin, newId } = require('../helpers/tokens');
const { reservaDe, guardarPartido, guardarPartidoSinFecha, reservasCaido, spaceCaido } = require('../helpers/partidos');

jest.mock('../../src/clients/reservas');
jest.mock('../../src/clients/ranking');
jest.mock('../../src/clients/space');
jest.mock('../../src/events/publisher');

const API = '/api/v1/partidos';
const CALCULADO_EN = '2026-12-16T18:00:00.000Z';
const RESULTADO = [{ pareja1: 6, pareja2: 4 }, { pareja1: 7, pareja2: 5 }];

const organizadorId = newId();
const token = tokenJugador(organizadorId);
const cuatro = [organizadorId, newId(), newId(), newId()];

const put = (quien, id, body) => request(app).put(`${API}/${id}`).set('Authorization', `Bearer ${quien}`).send(body);
const enBd = (id) => Partido.findById(id);
const estadoInvalido = () => new AppError(409, 'INVALID_STATE', 'La reserva está cancelada o ya ha empezado');
const eventos = (type) => publicar.mock.calls.filter(([t]) => t === type);

/** Lo que manda el frontend: la representación que devuelve el GET, con los cambios. */
const cuerpo = (partido, cambios = {}) => ({ ...JSON.parse(JSON.stringify(partido)), ...cambios });

const completo = (cambios = {}) =>
  guardarPartido({ organizadorId, jugadores: cuatro, jugadoresReserva: cuatro, estado: 'completo', ...cambios });

const reservaDel = (partido, cambios = {}) =>
  reservaDe(partido.organizadorId.toString(), {
    id: partido.reservaId.toString(),
    clubId: partido.clubId.toString(),
    jugadores: partido.jugadores.map(String),
    ...cambios,
  });

const HACE_UN_MINUTO = () => new Date(Date.now() - 60_000).toISOString();
/** Reservas devuelve la reserva pedida, confirmada y ya empezada: se puede registrar el resultado. */
const reservaEmpezada = () =>
  reservas.obtener.mockImplementation(async (id) => reservaDe(organizadorId, { id: String(id), inicio: HACE_UN_MINUTO() }));

/** Los cuatro jugadores en la vista materializada, como los dejarán los eventos `jugador.*` (T41). */
const guardarFichas = (ids = cuatro) =>
  JugadorMV.create(ids.map((jugadorId, i) => ({ jugadorId, nombre: `Jugador ${i}`, nivel: 3 + i / 2, elo: 1500 + i, ciudad: 'Sevilla' })));

beforeAll(async () => {
  await connectDb();
  await Partido.init();
}, DB_TIMEOUT);
afterAll(disconnectDb);

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  reservas.actualizar.mockImplementation(async (id, reserva) => reserva);
  space.tieneFuncionalidad.mockResolvedValue(true);
  ranking.calcularElo.mockImplementation(async ({ partidoId, parejas }) => ({
    partidoId,
    calculadoEn: CALCULADO_EN,
    elos: parejas.flat().map(({ jugadorId, elo }) => ({ jugadorId, elo: elo + 16 })),
  }));
});
afterEach(async () => {
  jest.resetAllMocks();
  jest.restoreAllMocks();
  await Promise.all([Partido.deleteMany({}), JugadorMV.deleteMany({})]);
});

describe('PUT /partidos/{id} · matchmaking según el plan del club', () => {
  const conNivel = (cambios = {}) => guardarPartido({ organizadorId, nivelObjetivo: 3, ...cambios });

  test.each([
    ['cambiar el nivel', 3],
    ['poner nivel a un partido que no lo tenía', undefined],
  ])('200 al %s si el plan lo incluye: pregunta por el club del partido', async (_caso, nivelObjetivo) => {
    const partido = await conNivel({ nivelObjetivo });

    const res = await put(token, partido.id, cuerpo(partido, { nivelObjetivo: 4 }));

    expect(res.status).toBe(200);
    expect(space.tieneFuncionalidad).toHaveBeenCalledTimes(1);
    expect(space.tieneFuncionalidad).toHaveBeenCalledWith(String(partido.clubId), 'matchmaking', expect.any(Object));
  });

  test('403 FEATURE_NOT_IN_PLAN si el plan no lo incluye, y el partido no cambia', async () => {
    space.tieneFuncionalidad.mockResolvedValue(false);
    const partido = await conNivel();

    const res = await put(token, partido.id, cuerpo(partido, { nivelObjetivo: 4 }));

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('FEATURE_NOT_IN_PLAN');
    expect((await enBd(partido.id)).nivelObjetivo).toBe(3);
  });

  test('503 si SPACE no responde: no cambia el partido ni su reserva', async () => {
    space.tieneFuncionalidad.mockRejectedValue(spaceCaido());
    const partido = await conNivel();

    const res = await put(token, partido.id, cuerpo(partido, { nivelObjetivo: 4, estado: 'cancelado' }));

    expect(res.status).toBe(503);
    expect(await enBd(partido.id)).toMatchObject({ nivelObjetivo: 3, estado: 'abierto' });
    expect(reservas.obtener).not.toHaveBeenCalled();
    expect(reservas.actualizar).not.toHaveBeenCalled();
  });

  describe('sin consultar SPACE, aunque el club haya bajado de plan o SPACE esté caído', () => {
    beforeEach(() => space.tieneFuncionalidad.mockRejectedValue(spaceCaido()));
    afterEach(() => expect(space.tieneFuncionalidad).not.toHaveBeenCalled());

    test('200 al repetir el mismo PUT', async () => {
      const partido = await conNivel();

      expect((await put(token, partido.id, cuerpo(partido))).status).toBe(200);
    });

    test('200 al quitar el nivel', async () => {
      const partido = await conNivel();

      const res = await put(token, partido.id, cuerpo(partido, { nivelObjetivo: null }));

      expect(res.status).toBe(200);
      expect((await enBd(partido.id)).nivelObjetivo ?? null).toBeNull();
    });

    test('200 al cancelar un partido con nivel', async () => {
      const partido = await conNivel();
      reservas.obtener.mockResolvedValue(reservaDel(partido));

      const res = await put(token, partido.id, cuerpo(partido, { estado: 'cancelado' }));

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ estado: 'cancelado', nivelObjetivo: 3 });
    });

    test('200 al registrar el resultado de un partido con nivel', async () => {
      const partido = await completo({ nivelObjetivo: 3 });
      reservaEmpezada();
      await guardarFichas();

      const res = await put(token, partido.id, cuerpo(partido, { estado: 'jugado', resultado: RESULTADO }));

      expect(res.status).toBe(200);
      expect(res.body.estado).toBe('jugado');
    });

    test('409 al cambiar el nivel de un partido cancelado', async () => {
      const partido = await conNivel({ estado: 'cancelado' });

      const res = await put(token, partido.id, cuerpo(partido, { nivelObjetivo: 4 }));

      expect(res.status).toBe(409);
      expect(res.body.error).toBe('INVALID_STATE');
    });
  });
});

describe('PUT /partidos/{id} · reemplazo', () => {
  test('200: cambia el nivel sin llamar a Reservas ni publicar nada', async () => {
    const partido = await guardarPartido({ organizadorId, nivelObjetivo: 3 });

    const res = await put(token, partido.id, cuerpo(partido, { nivelObjetivo: 4.5 }));

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: partido.id, nivelObjetivo: 4.5, estado: 'abierto' });
    expect((await enBd(partido.id)).nivelObjetivo).toBe(4.5);
    expect(reservas.obtener).not.toHaveBeenCalled();
    expect(publicar).not.toHaveBeenCalled();
  });

  test('es un reemplazo: sin nivelObjetivo, el partido se queda sin nivel', async () => {
    const partido = await guardarPartido({ organizadorId, nivelObjetivo: 3 });

    const res = await put(token, partido.id, cuerpo(partido, { nivelObjetivo: undefined }));

    expect(res.status).toBe(200);
    expect(res.body).not.toHaveProperty('nivelObjetivo');
  });

  test('ignora lo que pone el servidor: club, organizador, torneo, inicio y ELO pendiente', async () => {
    const partido = await guardarPartido({ organizadorId });

    const res = await put(
      token,
      partido.id,
      cuerpo(partido, {
        clubId: newId(),
        organizadorId: newId(),
        torneoId: newId(),
        inicio: HACE_UN_MINUTO(),
        eloPendiente: true,
      }),
    );

    expect(res.status).toBe(200);
    expect(res.body).toEqual(cuerpo(partido, { datosJugadores: [{ jugadorId: organizadorId, nombre: null, nivel: null }] }));
  });

  test('200: el organizador reordena a los jugadores para definir las parejas', async () => {
    const partido = await completo();
    const jugadores = [cuatro[0], cuatro[2], cuatro[1], cuatro[3]];

    const res = await put(token, partido.id, cuerpo(partido, { jugadores }));

    expect(res.status).toBe(200);
    expect(res.body.jugadores).toEqual(jugadores);
    expect(reservas.anadirJugador).not.toHaveBeenCalled();
  });

  test.each([
    ['añadir', [...cuatro.slice(0, 1), newId()]],
    ['quitar', []],
  ])('409 CONFLICT al %s jugadores en un partido normal: para eso está /jugadores', async (_caso, jugadores) => {
    const partido = await guardarPartido({ organizadorId });

    const res = await put(token, partido.id, cuerpo(partido, { jugadores }));

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('CONFLICT');
  });

  test.each([
    ['falta reservaId', { reservaId: undefined }, 'reservaId'],
    ['reservaId no es un ObjectId', { reservaId: 'abc' }, 'reservaId'],
    ['falta el estado', { estado: undefined }, 'estado'],
    ['el estado no existe', { estado: 'suspendido' }, 'estado'],
    ['faltan los jugadores', { jugadores: undefined }, 'jugadores'],
    ['falta el resultado', { resultado: undefined }, 'resultado'],
    ['el nivel no es un número', { nivelObjetivo: 'alto' }, 'nivelObjetivo'],
    ['hay resultado sin haberse jugado', { resultado: RESULTADO }, 'resultado'],
  ])('400 VALIDATION_ERROR si %s', async (_caso, cambios, campo) => {
    const partido = await completo();

    const res = await put(token, partido.id, cuerpo(partido, cambios));

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('VALIDATION_ERROR');
    expect(res.body.details.map((d) => d.field)).toContain(campo);
  });

  test('400 si no hay cuerpo', async () => {
    const partido = await guardarPartido({ organizadorId });

    const res = await request(app).put(`${API}/${partido.id}`).set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(400);
  });

  test('401 sin token, 404 si no existe y 400 INVALID_ID si el id no es válido', async () => {
    expect((await request(app).put(`${API}/${newId()}`).send({})).status).toBe(401);
    expect((await put(token, newId(), {})).status).toBe(404);
    expect((await put(token, 'abc', {})).body.error).toBe('INVALID_ID');
  });

  test.each([
    ['otro jugador del partido', () => tokenJugador(cuatro[1])],
    ['el admin de otro club', () => tokenAdmin()],
  ])('403 FORBIDDEN si lo intenta %s', async (_caso, quien) => {
    const partido = await completo();

    const res = await put(quien(), partido.id, cuerpo(partido, { estado: 'cancelado' }));

    expect(res.status).toBe(403);
    expect(reservas.obtener).not.toHaveBeenCalled();
  });
});

describe('PUT /partidos/{id} · registrar el resultado', () => {
  beforeEach(reservaEmpezada);

  test.each([
    ['aún no ha empezado', {}],
    ['está cancelada', { estado: 'cancelada_lluvia', inicio: HACE_UN_MINUTO() }],
  ])('409 INVALID_STATE si la reserva %s, y no se publica nada', async (_caso, cambios) => {
    const partido = await completo();
    reservas.obtener.mockResolvedValue(reservaDel(partido, cambios));

    const res = await put(token, partido.id, cuerpo(partido, { estado: 'jugado', resultado: RESULTADO }));

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('INVALID_STATE');
    expect((await enBd(partido.id)).estado).toBe('completo');
    expect(publicar).not.toHaveBeenCalled();
    expect(ranking.calcularElo).not.toHaveBeenCalled();
  });

  test('503 si Reservas no responde, y el partido no cambia', async () => {
    const partido = await completo();
    reservas.obtener.mockRejectedValue(reservasCaido());

    const res = await put(token, partido.id, cuerpo(partido, { estado: 'jugado', resultado: RESULTADO }));

    expect(res.status).toBe(503);
    expect((await enBd(partido.id)).estado).toBe('completo');
  });

  test('200: queda jugado, pide el ELO a Ranking y publica los dos eventos', async () => {
    const partido = await completo();
    await guardarFichas();

    const res = await put(token, partido.id, cuerpo(partido, { estado: 'jugado', resultado: RESULTADO }));

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ estado: 'jugado', resultado: RESULTADO, eloPendiente: false });
    const ficha = (i) => ({ jugadorId: cuatro[i], nombre: `Jugador ${i}`, nivel: 3 + i / 2, elo: 1500 + i, ciudad: 'Sevilla' });
    expect(ranking.calcularElo).toHaveBeenCalledWith(
      { partidoId: partido.id, clubId: partido.clubId.toString(), parejas: [[ficha(0), ficha(1)], [ficha(2), ficha(3)]], ganadora: 0 },
      expect.objectContaining({ requestId: expect.any(String) }),
    );
    expect(publicar).toHaveBeenCalledWith('partido.jugado', {
      partidoId: partido.id,
      clubId: partido.clubId.toString(),
      jugadores: cuatro,
      resultado: RESULTADO,
    });
    expect(publicar).toHaveBeenCalledWith(
      'elo.actualizado',
      { partidoId: partido.id, elos: cuatro.map((jugadorId, i) => ({ jugadorId, elo: 1516 + i })) },
      { occurredAt: CALCULADO_EN },
    );
    expect((await enBd(partido.id)).eloPendiente).toBe(false);
  });

  test('200 aunque el broker no conteste: no espera a que se publiquen los eventos', async () => {
    const partido = await completo();
    await guardarFichas();
    publicar.mockReturnValue(new Promise(() => {}));

    const res = await put(token, partido.id, cuerpo(partido, { estado: 'jugado', resultado: RESULTADO }));

    expect(res.status).toBe(200);
    expect(res.body.eloPendiente).toBe(false);
    expect(publicar).toHaveBeenCalledTimes(2);
  });

  test('200 también si lo registra el admin del club; gana la pareja 2', async () => {
    const partido = await completo();
    await guardarFichas();
    const resultado = [{ pareja1: 3, pareja2: 6 }];

    const res = await put(tokenAdmin(partido.clubId.toString()), partido.id, cuerpo(partido, { estado: 'jugado', resultado }));

    expect(res.status).toBe(200);
    expect(ranking.calcularElo.mock.calls[0][0].ganadora).toBe(1);
  });

  test('idempotente: repetir el mismo PUT da 200 sin volver a calcular ni a publicar', async () => {
    const partido = await completo();
    await guardarFichas();
    const body = cuerpo(partido, { estado: 'jugado', resultado: RESULTADO });
    const primera = await put(token, partido.id, body);

    const segunda = await put(token, partido.id, body);

    expect(segunda.status).toBe(200);
    expect(segunda.body).toEqual(primera.body);
    expect(ranking.calcularElo).toHaveBeenCalledTimes(1);
    expect(publicar).toHaveBeenCalledTimes(2);
  });

  test('dos PUT iguales a la vez: los dos 200 y los efectos una sola vez', async () => {
    const partido = await completo();
    await guardarFichas();
    const body = cuerpo(partido, { estado: 'jugado', resultado: RESULTADO });

    const respuestas = await Promise.all([put(token, partido.id, body), put(token, partido.id, body)]);

    expect(respuestas.map((r) => r.status)).toEqual([200, 200]);
    expect(eventos('partido.jugado')).toHaveLength(1);
    expect(eventos('elo.actualizado')).toHaveLength(1);
  });

  test('409 INVALID_STATE al cambiar algo de un partido jugado', async () => {
    const partido = await completo({ estado: 'jugado', resultado: RESULTADO });

    const res = await put(token, partido.id, cuerpo(partido, { resultado: [{ pareja1: 0, pareja2: 6 }] }));

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('INVALID_STATE');
    expect(ranking.calcularElo).not.toHaveBeenCalled();
  });

  test('409 INVALID_STATE si el partido está abierto', async () => {
    const partido = await guardarPartido({ organizadorId });

    const res = await put(token, partido.id, cuerpo(partido, { estado: 'jugado', resultado: RESULTADO }));

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('INVALID_STATE');
  });

  test.each([
    ['no hay resultado', []],
    ['no gana nadie', [{ pareja1: 6, pareja2: 3 }, { pareja1: 3, pareja2: 6 }]],
    ['el marcador es imposible', [{ pareja1: 8, pareja2: 2 }]],
    ['un set no es un objeto', [5]],
  ])('400 si %s, y el partido no cambia', async (_caso, resultado) => {
    const partido = await completo();

    const res = await put(token, partido.id, cuerpo(partido, { estado: 'jugado', resultado }));

    expect(res.status).toBe(400);
    expect((await enBd(partido.id)).estado).toBe('completo');
    expect(publicar).not.toHaveBeenCalled();
  });
});

describe('ELO pendiente', () => {
  beforeEach(reservaEmpezada);

  const jugar = (partido) => put(token, partido.id, cuerpo(partido, { estado: 'jugado', resultado: RESULTADO }));

  test('si Ranking no responde: 200, jugado con el ELO pendiente y sin elo.actualizado; el job lo completa', async () => {
    const partido = await completo();
    await guardarFichas();
    ranking.calcularElo.mockRejectedValueOnce(new AppError(503, 'SERVICE_UNAVAILABLE', 'Ranking no disponible'));

    const res = await jugar(partido);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ estado: 'jugado', eloPendiente: true });
    expect(eventos('partido.jugado')).toHaveLength(1);
    expect(eventos('elo.actualizado')).toHaveLength(0);

    await reintentarPendientes();

    expect((await enBd(partido.id)).eloPendiente).toBe(false);
    expect(eventos('partido.jugado')).toHaveLength(1);
    expect(eventos('elo.actualizado')[0][2]).toEqual({ occurredAt: CALCULADO_EN });
  });

  test('si falta un jugador en JugadorMV, queda pendiente sin llamar a Ranking', async () => {
    const partido = await completo();
    await guardarFichas(cuatro.slice(0, 3));

    const res = await jugar(partido);

    expect(res.status).toBe(200);
    expect(res.body.eloPendiente).toBe(true);
    expect(ranking.calcularElo).not.toHaveBeenCalled();
  });

  test('un jugador eliminado cuenta como que falta: queda pendiente sin llamar a Ranking', async () => {
    const partido = await completo();
    await guardarFichas();
    await JugadorMV.updateOne({ jugadorId: cuatro[3] }, { $set: { eliminado: true } });

    const res = await jugar(partido);

    expect(res.body.eloPendiente).toBe(true);
    expect(ranking.calcularElo).not.toHaveBeenCalled();
  });

  test('métricas: el resultado cuenta pendiente si Ranking falla y el job cuenta calculado al reintentar', async () => {
    const calculos = async () => {
      const { values } = await register.getSingleMetric('elo_calculos_total').get();
      return Object.fromEntries(values.map(({ labels, value }) => [`${labels.origen}/${labels.resultado}`, value]));
    };
    const partido = await completo();
    await guardarFichas();
    ranking.calcularElo.mockRejectedValueOnce(new AppError(503, 'SERVICE_UNAVAILABLE', 'Ranking no disponible'));
    const antes = await calculos();

    await jugar(partido);
    await reintentarPendientes();

    const despues = await calculos();
    const subida = (serie) => despues[serie] - antes[serie];
    expect(subida('resultado/pendiente')).toBe(1);
    expect(subida('resultado/calculado')).toBe(0);
    expect(subida('reintento/calculado')).toBe(1);
    expect(subida('reintento/pendiente')).toBe(0);
  });

  test('el job reintenta del más antiguo al más nuevo, sigue si uno falla y no toca los ya calculados', async () => {
    await guardarFichas();
    const jugado = (eloPendiente) => completo({ estado: 'jugado', resultado: RESULTADO, eloPendiente });
    const primero = await jugado(true);
    const segundo = await jugado(true);
    await jugado(false);
    ranking.calcularElo.mockRejectedValueOnce(new Error('caído'));

    await reintentarPendientes();

    expect(ranking.calcularElo.mock.calls.map(([datos]) => datos.partidoId)).toEqual([primero.id, segundo.id]);
    expect((await enBd(primero.id)).eloPendiente).toBe(true);
    expect((await enBd(segundo.id)).eloPendiente).toBe(false);
  });
});

describe('PUT /partidos/{id} · cancelar', () => {
  const cancelar = (partido, quien = token) => put(quien, partido.id, cuerpo(partido, { estado: 'cancelado' }));

  test('200: cancela primero la reserva y después el partido', async () => {
    const partido = await completo();
    const reserva = reservaDel(partido, { abierta: true });
    reservas.obtener.mockResolvedValue(reserva);

    const res = await cancelar(partido);

    expect(res.status).toBe(200);
    expect(res.body.estado).toBe('cancelado');
    expect(reservas.actualizar).toHaveBeenCalledWith(
      reserva.id,
      { ...reserva, estado: 'cancelada' },
      expect.objectContaining({ authorization: `Bearer ${token}` }),
    );
    expect(publicar).not.toHaveBeenCalled();
  });

  test('idempotente: repetirlo da 200 sin volver a llamar a Reservas', async () => {
    const partido = await guardarPartido({ organizadorId, estado: 'cancelado' });

    const res = await cancelar(partido);

    expect(res.status).toBe(200);
    expect(reservas.obtener).not.toHaveBeenCalled();
  });

  test('200 si la reserva ya no existe', async () => {
    const partido = await completo();
    reservas.obtener.mockRejectedValue(new AppError(404, 'NOT_FOUND', 'La reserva no existe'));

    expect((await cancelar(partido)).status).toBe(200);
  });

  test('200 si la reserva ya estaba cancelada, por ejemplo por lluvia', async () => {
    const partido = await completo();
    reservas.obtener.mockResolvedValue(reservaDel(partido, { estado: 'cancelada_lluvia' }));

    expect((await cancelar(partido)).status).toBe(200);
    expect(reservas.actualizar).not.toHaveBeenCalled();
  });

  test('200 si Reservas da 409 porque se ha cancelado entre medias', async () => {
    const partido = await completo();
    reservas.obtener
      .mockResolvedValueOnce(reservaDel(partido))
      .mockResolvedValueOnce(reservaDel(partido, { estado: 'cancelada' }));
    reservas.actualizar.mockRejectedValue(estadoInvalido());

    expect((await cancelar(partido)).status).toBe(200);
  });

  test('409 INVALID_STATE si la reserva ya ha empezado, y el partido no cambia', async () => {
    const partido = await completo();
    reservas.obtener.mockResolvedValue(reservaDel(partido, { inicio: HACE_UN_MINUTO() }));
    reservas.actualizar.mockRejectedValue(estadoInvalido());

    const res = await cancelar(partido);

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('INVALID_STATE');
    expect((await enBd(partido.id)).estado).toBe('completo');
  });

  test('503 si Reservas no responde, y el partido no cambia', async () => {
    const partido = await completo();
    reservas.obtener.mockResolvedValue(reservaDel(partido));
    reservas.actualizar.mockRejectedValue(reservasCaido());

    expect((await cancelar(partido)).status).toBe(503);
    expect((await enBd(partido.id)).estado).toBe('completo');
  });

  test('un partido aplazado se cancela sin llamar a Reservas', async () => {
    const partido = await completo({ estado: 'aplazado' });

    expect((await cancelar(partido)).status).toBe(200);
    expect(reservas.obtener).not.toHaveBeenCalled();
  });

  test('200 también en uno guardado sin inicio (anterior a T49)', async () => {
    const partido = await guardarPartidoSinFecha({ organizadorId });
    reservas.obtener.mockResolvedValue(reservaDel(partido));

    const res = await cancelar(partido);

    expect(res.status).toBe(200);
    expect(res.body.estado).toBe('cancelado');
  });

  test.each(['completo', 'jugado', 'aplazado'])('409 INVALID_STATE: un cancelado no puede pasar a %s', async (estado) => {
    const partido = await completo({ estado: 'cancelado' });

    const res = await put(token, partido.id, cuerpo(partido, { estado }));

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('INVALID_STATE');
  });

  test('409 INVALID_STATE si un usuario intenta aplazarlo: eso lo hace el evento reserva.cancelada', async () => {
    const partido = await completo();

    expect((await put(token, partido.id, cuerpo(partido, { estado: 'aplazado' }))).status).toBe(409);
  });
});

describe('PUT /partidos/{id} · reprogramar un aplazado', () => {
  const [, amigo, unido, otro] = cuatro;

  /** Reserva nueva del organizador en el club del partido, solo con él. */
  const nuevaPara = (partido, cambios = {}) =>
    reservaDe(organizadorId, { clubId: partido.clubId.toString(), ...cambios });
  const reprogramar = (partido, reservaId, cambios = {}) =>
    put(token, partido.id, cuerpo(partido, { reservaId, estado: 'completo', ...cambios }));

  test('200: mete a los jugadores en la reserva nueva, la abre y el partido vuelve a completo', async () => {
    const partido = await completo({ estado: 'aplazado' });
    const nueva = nuevaPara(partido, { jugadores: [organizadorId, amigo] });
    reservas.obtener.mockResolvedValue(nueva);

    const res = await reprogramar(partido, nueva.id);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: partido.id, reservaId: nueva.id, estado: 'completo', jugadores: cuatro });
    expect(reservas.anadirJugador.mock.calls.map(([id, jugador]) => [id, jugador])).toEqual([[nueva.id, unido], [nueva.id, otro]]);
    expect(reservas.actualizar).toHaveBeenCalledWith(nueva.id, { ...nueva, abierta: true }, expect.any(Object));
    expect((await enBd(partido.id)).jugadoresReserva.map(String)).toEqual([organizadorId, amigo]);
  });

  test('200 abierto si aún faltaban jugadores, con el inicio de la reserva nueva', async () => {
    const partido = await guardarPartido({ organizadorId, estado: 'aplazado', inicio: HACE_UN_MINUTO() });
    const nueva = nuevaPara(partido);
    reservas.obtener.mockResolvedValue(nueva);

    const res = await reprogramar(partido, nueva.id, { estado: 'abierto' });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ estado: 'abierto', inicio: nueva.inicio });
    expect((await enBd(partido.id)).inicio.toISOString()).toBe(nueva.inicio);
  });

  test('200 en un torneo: lo hace el admin y la reserva no se abre', async () => {
    const adminId = newId();
    const partido = await completo({ estado: 'aplazado', torneoId: newId(), organizadorId: adminId });
    const nueva = reservaDe(adminId, { clubId: partido.clubId.toString(), jugadores: [] });
    reservas.obtener.mockResolvedValue(nueva);
    const admin = tokenAdmin(partido.clubId.toString(), adminId);

    const res = await put(admin, partido.id, cuerpo(partido, { reservaId: nueva.id, estado: 'completo' }));

    expect(res.status).toBe(200);
    expect(res.body.inicio).toBe(nueva.inicio);
    expect(reservas.anadirJugador).toHaveBeenCalledTimes(4);
    expect(reservas.actualizar).not.toHaveBeenCalled();
  });

  test('409 INVALID_STATE sin una reserva nueva', async () => {
    const partido = await completo({ estado: 'aplazado' });

    const res = await reprogramar(partido, partido.reservaId.toString());

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('INVALID_STATE');
  });

  test('409 INVALID_STATE al cambiar la reserva de un partido que no está aplazado', async () => {
    const partido = await completo();

    const res = await reprogramar(partido, newId());

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('INVALID_STATE');
    expect(reservas.obtener).not.toHaveBeenCalled();
  });

  test('409 CONFLICT si la reserva nueva ya tiene otro partido', async () => {
    const partido = await completo({ estado: 'aplazado' });
    const existente = await guardarPartido();

    const res = await reprogramar(partido, existente.reservaId.toString());

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('CONFLICT');
    expect(reservas.obtener).not.toHaveBeenCalled();
  });

  test.each([
    ['403 si la reserva nueva es de otro', { jugadorId: newId() }, 403, 'FORBIDDEN'],
    ['400 si es de otro club', { clubId: newId() }, 400, 'VALIDATION_ERROR'],
    ['409 si está cancelada', { estado: 'cancelada' }, 409, 'INVALID_STATE'],
    ['409 si tiene a alguien que no es del partido', { jugadores: [organizadorId, newId()] }, 409, 'CONFLICT'],
  ])('%s, y no se toca nada', async (_caso, cambios, status, error) => {
    const partido = await completo({ estado: 'aplazado' });
    const nueva = nuevaPara(partido, cambios);
    reservas.obtener.mockResolvedValue(nueva);

    const res = await reprogramar(partido, nueva.id);

    expect(res.status).toBe(status);
    expect(res.body.error).toBe(error);
    expect(reservas.anadirJugador).not.toHaveBeenCalled();
    expect((await enBd(partido.id)).estado).toBe('aplazado');
  });

  test('si un jugador no puede a esa hora (409), se quita a los ya añadidos y el partido sigue aplazado', async () => {
    const inicio = HACE_UN_MINUTO();
    const partido = await completo({ estado: 'aplazado', inicio });
    const nueva = nuevaPara(partido);
    reservas.obtener.mockResolvedValue(nueva);
    reservas.anadirJugador
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new AppError(409, 'CONFLICT', 'El jugador tiene otra reserva a esa hora'));

    const res = await reprogramar(partido, nueva.id);

    expect(res.status).toBe(409);
    expect(reservas.quitarJugador.mock.calls.map(([, jugador]) => jugador)).toEqual([amigo]);
    expect(await enBd(partido.id)).toMatchObject({ estado: 'aplazado', inicio: new Date(inicio) });
  });

  test('si falla el guardado, cierra la reserva nueva y quita a los añadidos', async () => {
    const partido = await completo({ estado: 'aplazado' });
    const nueva = nuevaPara(partido);
    reservas.obtener.mockResolvedValue(nueva);
    jest.spyOn(Partido.prototype, 'save').mockRejectedValueOnce(new Error('Mongo caído'));

    const res = await reprogramar(partido, nueva.id);

    expect(res.status).toBe(500);
    expect(reservas.actualizar).toHaveBeenLastCalledWith(nueva.id, { ...nueva, abierta: false }, expect.any(Object));
    expect(reservas.quitarJugador).toHaveBeenCalledTimes(3);
  });
});

describe('PUT /partidos/{id} · jugadores de un partido de torneo', () => {
  const adminId = newId();
  const clubId = newId();
  const admin = tokenAdmin(clubId, adminId);

  const deTorneo = (cambios = {}) =>
    guardarPartido({ organizadorId: adminId, clubId, torneoId: newId(), jugadores: [], jugadoresReserva: [], ...cambios });
  const anadidos = () => reservas.anadirJugador.mock.calls.map(([, jugador]) => jugador);
  const quitados = () => reservas.quitarJugador.mock.calls.map(([, jugador]) => jugador);

  test('200: los mete en la reserva con el JWT del admin y el partido queda completo', async () => {
    const partido = await deTorneo();
    reservas.obtener.mockResolvedValue(reservaDel(partido));

    const res = await put(admin, partido.id, cuerpo(partido, { jugadores: cuatro, estado: 'completo' }));

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ estado: 'completo', jugadores: cuatro });
    expect(anadidos()).toEqual(cuatro);
    expect(reservas.anadirJugador).toHaveBeenCalledWith(
      partido.reservaId.toString(),
      cuatro[0],
      expect.objectContaining({ authorization: `Bearer ${admin}` }),
    );
    expect(reservas.unirJugador).not.toHaveBeenCalled();
  });

  test('200 al cambiar a uno: primero sale el anterior y después entra el nuevo', async () => {
    const suplente = newId();
    const partido = await deTorneo({ jugadores: cuatro, estado: 'completo' });
    reservas.obtener.mockResolvedValue(reservaDel(partido));

    const res = await put(admin, partido.id, cuerpo(partido, { jugadores: [...cuatro.slice(0, 3), suplente] }));

    expect(res.status).toBe(200);
    expect(quitados()).toEqual([cuatro[3]]);
    expect(anadidos()).toEqual([suplente]);
  });

  test('solo añade a los que faltan en la reserva (un intento anterior cortado a medias)', async () => {
    const partido = await deTorneo();
    reservas.obtener.mockResolvedValue(reservaDel(partido, { jugadores: cuatro.slice(0, 2) }));

    await put(admin, partido.id, cuerpo(partido, { jugadores: cuatro, estado: 'completo' }));

    expect(anadidos()).toEqual(cuatro.slice(2));
  });

  test('503 si Reservas cae a medias: se deshace lo hecho y el partido no cambia', async () => {
    const partido = await deTorneo();
    reservas.obtener.mockResolvedValue(reservaDel(partido));
    reservas.anadirJugador.mockResolvedValueOnce(undefined).mockRejectedValueOnce(reservasCaido());

    const res = await put(admin, partido.id, cuerpo(partido, { jugadores: cuatro, estado: 'completo' }));

    expect(res.status).toBe(503);
    // El segundo dio timeout y pudo guardarse: también se quita.
    expect(quitados()).toEqual([cuatro[1], cuatro[0]]);
    expect((await enBd(partido.id)).jugadores).toHaveLength(0);
  });

  test('200 si la reserva ya ha empezado: cambia el partido sin tocar la reserva', async () => {
    const partido = await deTorneo();
    reservas.obtener.mockResolvedValue(reservaDel(partido, { inicio: HACE_UN_MINUTO() }));

    const res = await put(admin, partido.id, cuerpo(partido, { jugadores: cuatro, estado: 'completo' }));

    expect(res.status).toBe(200);
    expect(reservas.anadirJugador).not.toHaveBeenCalled();
  });

  test('400 si el estado no cuadra con el número de jugadores, sin llamar a Reservas', async () => {
    const partido = await deTorneo();

    const res = await put(admin, partido.id, cuerpo(partido, { jugadores: cuatro, estado: 'abierto' }));

    expect(res.status).toBe(400);
    expect(reservas.obtener).not.toHaveBeenCalled();
  });
});
