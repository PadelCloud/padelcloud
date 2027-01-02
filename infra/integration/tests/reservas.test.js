// Escenarios de P3: Reservas con Clubes (PistaMV y sus eventos), SPACE y Partidos.
const { api, expectApi, registrarJugador, registrarAdmin } = require('../helpers/api');
const { waitFor } = require('../helpers/waitFor');

const PARTIDOS_URL = process.env.PARTIDOS_URL || 'http://localhost:3004';
const HORA_MS = 3_600_000;
const DIA_MS = 24 * HORA_MS;
const PRECIO_HORA = 16;

// Club nuevo (plan Básico en SPACE) con una pista; el admin lo necesita para borrarla después.
async function clubConPista() {
  const admin = await registrarAdmin();
  const horario = [{ dias: [1, 2, 3, 4, 5, 6, 7], apertura: '00:00', cierre: '23:59' }];
  const club = await expectApi(201, 'POST', '/api/v1/clubes', {
    token: admin.token,
    body: { nombre: 'Club de integración de Reservas', direccion: 'Calle Betis 41, Sevilla', horario },
  });
  const pista = await expectApi(201, 'POST', `/api/v1/clubes/${club.id}/pistas`, {
    token: admin.token,
    body: { nombre: 'Pista 1', tipo: 'cristal', exterior: true, precioHora: PRECIO_HORA },
  });
  return { admin, club, pista };
}

// Hora en punto de dentro de `dias` días, a las 10:00 UTC (12:00 o 11:00 en España).
function horas(dias, duracionHoras = 1) {
  const inicio = new Date(Date.now() + dias * DIA_MS);
  inicio.setUTCHours(10, 0, 0, 0);
  return { inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + duracionHoras * HORA_MS).toISOString() };
}

function reservar(jugador, pista, franja, extra = {}) {
  return api('POST', '/api/v1/reservas', {
    token: jugador.token,
    body: { clubId: pista.clubId, pistaId: pista.id, ...franja, ...extra },
  });
}

async function metrica(url, serie) {
  const text = await (await fetch(`${url}/metrics`)).text();
  const linea = text.split('\n').find((l) => l.startsWith(`${serie} `));
  return linea ? Number(linea.slice(serie.length + 1)) : 0;
}

describe('Clubes → Reservas: la pista llega a Reservas', () => {
  test('se reserva una pista recién creada en Clubes y el precio sale de su precioHora', async () => {
    const [{ pista }, jugador] = [await clubConPista(), await registrarJugador()];

    const res = await reservar(jugador, pista, horas(1, 2));

    expect(res.status).toBe(201);
    expect(res.headers.get('location')).toBe(`/api/v1/reservas/${res.body.id}`);
    expect(res.body).toMatchObject({ pistaId: pista.id, clubId: pista.clubId, estado: 'confirmada', precio: 2 * PRECIO_HORA });
  });

  test('una pista de otro club: 404', async () => {
    const [{ pista }, otro, jugador] = [await clubConPista(), await clubConPista(), await registrarJugador()];

    const res = await reservar(jugador, { ...pista, clubId: otro.club.id }, horas(1));

    expect(res.status).toBe(404);
  });
});

describe('pista.eliminada → Reservas', () => {
  test('al borrar la pista en Clubes se cancelan sus reservas futuras y ya no se puede reservar', async () => {
    const [{ admin, club, pista }, jugador] = [await clubConPista(), await registrarJugador()];
    const reserva = await expectApi(201, 'POST', '/api/v1/reservas', {
      token: jugador.token,
      body: { clubId: club.id, pistaId: pista.id, ...horas(1) },
    });

    await expectApi(204, 'DELETE', `/api/v1/clubes/${club.id}/pistas/${pista.id}`, { token: admin.token });

    await waitFor(async () => {
      const res = await api('GET', `/api/v1/reservas/${reserva.id}`, { token: jugador.token });
      return res.body?.estado === 'cancelada';
    }, 'Reservas cancela la reserva de la pista eliminada');
    expect((await reservar(jugador, pista, horas(2))).status).toBe(404);
  });
});

describe('SPACE → Reservas: el plan del club de la pista', () => {
  test('un club Básico ofrece 3 días de antelación y sin cancelación por lluvia', async () => {
    const [{ club }, jugador] = [await clubConPista(), await registrarJugador()];

    const res = await api('GET', `/api/v1/reservas/condiciones?clubId=${club.id}`, { token: jugador.token });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ clubId: club.id, antelacionDias: 3, cancelacionLluvia: false });
  });

  test('más allá de la antelación del plan Básico: 403 PLAN_LIMIT_EXCEEDED', async () => {
    const [{ pista }, jugador] = [await clubConPista(), await registrarJugador()];

    const res = await reservar(jugador, pista, horas(5));

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('PLAN_LIMIT_EXCEEDED');
  });
});

describe('reserva.cancelada → Partidos', () => {
  test('Partidos procesa la cancelación de una reserva', async () => {
    const [{ pista }, jugador] = [await clubConPista(), await registrarJugador()];
    const franja = horas(1);
    const reserva = await expectApi(201, 'POST', '/api/v1/reservas', {
      token: jugador.token,
      body: { clubId: pista.clubId, pistaId: pista.id, ...franja },
    });
    const serie = 'eventos_consumidos_total{type="reserva.cancelada",resultado="procesado"}';
    const antes = await metrica(PARTIDOS_URL, serie);

    await expectApi(200, 'PUT', `/api/v1/reservas/${reserva.id}`, {
      token: jugador.token,
      body: { ...franja, estado: 'cancelada', abierta: false },
    });

    await waitFor(async () => (await metrica(PARTIDOS_URL, serie)) > antes, 'Partidos procesa reserva.cancelada');
  });
});
