// Escenarios de P4: Partidos con Reservas, Ranking, SPACE y Jugadores, a través del gateway (issue #55).
const { api, expectApi, registrarJugador, registrarAdmin, PASSWORD } = require('../helpers/api');
const { waitFor } = require('../helpers/waitFor');

const PARTIDOS_URL = process.env.PARTIDOS_URL || 'http://localhost:3004';
const HORA_MS = 3_600_000;
const ELO_INICIAL = 1500;

// Payload del JWT, para saber si ya lleva el clubId del admin.
const claims = (token) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());

// Valor de una serie en el /metrics de Partidos; 0 si todavía no existe.
async function metrica(serie) {
  const text = await (await fetch(`${PARTIDOS_URL}/metrics`)).text();
  const linea = text.split('\n').find((l) => l.startsWith(`${serie} `));
  return linea ? Number(linea.slice(serie.length + 1)) : 0;
}
const jugadoresEnMV = () => metrica('eventos_consumidos_total{type="jugador.creado",resultado="procesado"}');

/**
 * Club con una pista y un admin cuyo token ya lleva el clubId. Jugadores se lo asigna al recibir club.creado,
 * y solo aparece en el JWT del siguiente login (CLAUDE.md §6.5, «Alta de club»).
 */
async function crearClub({ plan } = {}) {
  const admin = await registrarAdmin();
  const horario = [{ dias: [1, 2, 3, 4, 5, 6, 7], apertura: '00:00', cierre: '23:59' }];
  const club = await expectApi(201, 'POST', '/api/v1/clubes', {
    token: admin.token,
    body: { nombre: 'Club de integración P4', direccion: 'Calle Betis 41, Sevilla', horario },
  });
  const pista = await expectApi(201, 'POST', `/api/v1/clubes/${club.id}/pistas`, {
    token: admin.token,
    body: { nombre: 'Pista 1', tipo: 'cristal', exterior: false, precioHora: 16 },
  });
  if (plan) {
    await expectApi(200, 'PUT', `/api/v1/clubes/${club.id}/suscripcion`, { token: admin.token, body: { plan } });
  }
  const login = { email: admin.email, password: PASSWORD };
  const token = await waitFor(async () => {
    const res = await expectApi(200, 'POST', '/api/v1/auth/login', { body: login });
    return claims(res.token).clubId === club.id && res.token;
    // Cada login cuenta para el límite del gateway sin token (120 por minuto e IP): sin prisa.
  }, 'Jugadores asigna el club al admin (club.creado)', { intervalMs: 500 });
  return { admin: { ...admin, token }, club, pista };
}

// Mañana a la hora (UTC) indicada, con la duración en horas.
function manana(hora, horas = 1) {
  const inicio = new Date(Date.now() + 24 * HORA_MS);
  inicio.setUTCHours(hora, 0, 0, 0);
  return { inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + horas * HORA_MS).toISOString() };
}

const reservar = (jugador, pista, horas, jugadores = []) =>
  expectApi(201, 'POST', '/api/v1/reservas', {
    token: jugador.token,
    body: { clubId: pista.clubId, pistaId: pista.id, ...horas, jugadores },
  });

describe('abrir un partido desde una reserva y unirse', () => {
  test('la reserva queda abierta y quien se une entra también en ella', async () => {
    const { pista } = await crearClub();
    const [organizador, otro] = [await registrarJugador(), await registrarJugador()];
    const reserva = await reservar(organizador, pista, manana(9));

    const partido = await api('POST', '/api/v1/partidos', { token: organizador.token, body: { reservaId: reserva.id } });
    expect(partido.status).toBe(201);
    expect(partido.headers.get('location')).toBe(`/api/v1/partidos/${partido.body.id}`);
    expect(partido.body).toMatchObject({ reservaId: reserva.id, clubId: pista.clubId, estado: 'abierto' });
    const abierta = await expectApi(200, 'GET', `/api/v1/reservas/${reserva.id}`, { token: organizador.token });
    expect(abierta.abierta).toBe(true);

    // Partidos le une en Reservas con su JWT y la x-internal-key, que Reservas comprueba.
    const union = await api('POST', `/api/v1/partidos/${partido.body.id}/jugadores`, { token: otro.token });
    expect(union.status).toBe(201);
    expect(union.body.jugadores).toEqual([organizador.id, otro.id]);
    const conElOtro = await expectApi(200, 'GET', `/api/v1/reservas/${reserva.id}`, { token: otro.token });
    expect(conElOtro.jugadores).toEqual(expect.arrayContaining([organizador.id, otro.id]));
  });

  test('una reserva que ya tiene partido: 409', async () => {
    const { pista } = await crearClub();
    const organizador = await registrarJugador();
    const reserva = await reservar(organizador, pista, manana(9));
    await expectApi(201, 'POST', '/api/v1/partidos', { token: organizador.token, body: { reservaId: reserva.id } });

    const repetido = await api('POST', '/api/v1/partidos', { token: organizador.token, body: { reservaId: reserva.id } });
    expect(repetido.status).toBe(409);
  });
});

describe('matchmaking por nivel según el plan del club', () => {
  // Un nivel que no piden los demás escenarios, para encontrar el partido en el listado.
  const NIVEL = 6.8;

  test('club Pro: el partido con nivel sale al buscar ese nivel', async () => {
    const { pista } = await crearClub({ plan: 'pro' });
    const organizador = await registrarJugador();
    const reserva = await reservar(organizador, pista, manana(12));

    const partido = await expectApi(201, 'POST', '/api/v1/partidos', {
      token: organizador.token,
      body: { reservaId: reserva.id, nivelObjetivo: NIVEL },
    });
    expect(partido.nivelObjetivo).toBe(NIVEL);

    const deSuNivel = await expectApi(200, 'GET', `/api/v1/partidos?abiertos=true&nivel=${NIVEL}&limit=100`, {
      token: organizador.token,
    });
    expect(deSuNivel.map((p) => p.id)).toContain(partido.id);
    const deOtroNivel = await expectApi(200, 'GET', '/api/v1/partidos?abiertos=true&nivel=1&limit=100', {
      token: organizador.token,
    });
    expect(deOtroNivel.map((p) => p.id)).not.toContain(partido.id);
  });

  test('club Básico: pedir un nivel da 403 y la reserva sigue cerrada', async () => {
    const { pista } = await crearClub();
    const organizador = await registrarJugador();
    const reserva = await reservar(organizador, pista, manana(13));

    const res = await api('POST', '/api/v1/partidos', {
      token: organizador.token,
      body: { reservaId: reserva.id, nivelObjetivo: NIVEL },
    });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('FEATURE_NOT_IN_PLAN');
    const cerrada = await expectApi(200, 'GET', `/api/v1/reservas/${reserva.id}`, { token: organizador.token });
    expect(cerrada.abierta).toBe(false);
  });
});

describe('registrar el resultado → Ranking → elo.actualizado → Jugadores', () => {
  test('los ganadores suben y los perdedores bajan, en Partidos y en el perfil', async () => {
    const { pista } = await crearClub();
    const antes = await jugadoresEnMV();
    const jugadores = [];
    for (let i = 0; i < 4; i += 1) jugadores.push(await registrarJugador());
    const [organizador, ...otros] = jugadores;

    // Solo se registra el resultado de una reserva que ya ha empezado, y Reservas solo crea reservas futuras.
    const inicio = new Date(Date.now() + 6_000);
    // Basta con 1 minuto: con 1 h no cabría en el horario del club (cierra a las 23:59) entre las 23:00 y las 24:00.
    const horas = { inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + 60_000).toISOString() };
    const reserva = await reservar(organizador, pista, horas, otros.map((j) => j.id));
    const partido = await expectApi(201, 'POST', '/api/v1/partidos', {
      token: organizador.token,
      body: { reservaId: reserva.id },
    });
    expect(partido.estado).toBe('completo');

    // Sin los 4 en JugadorMV, Partidos no puede pedir el ELO y lo deja pendiente.
    await waitFor(async () => (await jugadoresEnMV()) >= antes + 4, 'Partidos guarda a los 4 jugadores en JugadorMV');
    await waitFor(async () => Date.now() > inicio.getTime(), 'empieza la reserva');

    const resultado = [{ pareja1: 6, pareja2: 3 }, { pareja1: 6, pareja2: 4 }];
    const jugado = await api('PUT', `/api/v1/partidos/${partido.id}`, {
      token: organizador.token,
      body: { ...partido, estado: 'jugado', resultado },
    });
    expect(jugado.status).toBe(200);
    expect(jugado.body).toMatchObject({ estado: 'jugado', eloPendiente: false });

    // Pareja 1 (jugadores[0] y [1]) gana a la 2; todos empiezan en 1500 y K = 32 (docs/ranking §2).
    const esperado = [ELO_INICIAL + 16, ELO_INICIAL + 16, ELO_INICIAL - 16, ELO_INICIAL - 16];
    for (const [i, jugador] of jugadores.entries()) {
      await waitFor(async () => {
        const perfil = await expectApi(200, 'GET', `/api/v1/jugadores/${jugador.id}`, { token: jugador.token });
        return perfil.elo === esperado[i];
      }, `Jugadores actualiza el ELO de ${jugador.id} a ${esperado[i]}`);
    }
  });
});

describe('saga de crear torneo', () => {
  const torneo = (pista, partidos) => {
    const dia = partidos[0].inicio.slice(0, 10);
    return {
      nombre: 'Torneo de integración',
      categoria: '3a',
      fechaInicio: dia,
      fechaFin: dia,
      plazas: 4,
      partidos: partidos.map((horas) => ({ pistaId: pista.id, ...horas })),
    };
  };

  test('todas las reservas van bien: confirmado, con un partido por reserva', async () => {
    const { admin, pista } = await crearClub({ plan: 'pro' });

    const res = await api('POST', '/api/v1/torneos', {
      token: admin.token,
      body: torneo(pista, [manana(15), manana(16)]),
    });
    expect(res.status).toBe(201);
    expect(res.body.estado).toBe('confirmado');
    for (const { reservaId } of res.body.partidos) {
      const reserva = await expectApi(200, 'GET', `/api/v1/reservas/${reservaId}`, { token: admin.token });
      expect(reserva.estado).toBe('confirmada');
    }
  });

  test('una pista ocupada: se borran las reservas ya hechas y el torneo queda rechazado', async () => {
    const { admin, pista } = await crearClub({ plan: 'pro' });
    const jugador = await registrarJugador();
    const ocupada = await reservar(jugador, pista, manana(11));

    const res = await api('POST', '/api/v1/torneos', {
      token: admin.token,
      body: torneo(pista, [manana(10), manana(11)]),
    });
    expect(res.status).toBe(201);
    expect(res.body.estado).toBe('rechazado');
    expect(res.body.motivoRechazo).toContain('PISTA_OCUPADA');

    // Al compensar, Partidos borra (DELETE) la reserva de las 10:00: en el club solo queda la del jugador.
    const fecha = ocupada.inicio.slice(0, 10);
    const delClub = await expectApi(200, 'GET', `/api/v1/reservas?fecha=${fecha}`, { token: admin.token });
    expect(delClub.map((r) => r.id)).toEqual([ocupada.id]);
    const guardado = await expectApi(200, 'GET', `/api/v1/torneos/${res.body.id}`, { token: admin.token });
    expect(guardado.estado).toBe('rechazado');
  });

  test('un club Básico no tiene torneos: 403 FEATURE_NOT_IN_PLAN', async () => {
    const { admin, pista } = await crearClub();
    const res = await api('POST', '/api/v1/torneos', { token: admin.token, body: torneo(pista, [manana(12)]) });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('FEATURE_NOT_IN_PLAN');
  });
});
