// Escenarios de P1: Jugadores con el gateway y con los eventos de otros servicios.
const { api, expectApi, registrarJugador, registrarAdmin, PASSWORD } = require('../helpers/api');
const { waitFor } = require('../helpers/waitFor');

const JUGADORES_URL = process.env.JUGADORES_URL || 'http://localhost:3000';
const PARTIDOS_URL = process.env.PARTIDOS_URL || 'http://localhost:3004';
const HORA_MS = 3_600_000;

describe('registro → login → perfil a través del gateway', () => {
  test('el token del login sirve para leer y editar el perfil', async () => {
    const jugador = await registrarJugador();
    const ruta = `/api/v1/jugadores/${jugador.id}`;

    const perfil = await api('GET', ruta, { token: jugador.token });
    expect(perfil.status).toBe(200);
    expect(perfil.body).toMatchObject({ id: jugador.id, email: jugador.email, rol: 'jugador' });

    const { nombre, email, nivel } = perfil.body;
    const editado = await api('PUT', ruta, { token: jugador.token, body: { nombre, email, nivel, ciudad: 'Cádiz' } });
    expect(editado.status).toBe(200);
    expect(editado.body.ciudad).toBe('Cádiz');
  });

  test('sin token: 401 y no se llega al perfil', async () => {
    const jugador = await registrarJugador();
    const res = await api('GET', `/api/v1/jugadores/${jugador.id}`);
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('UNAUTHORIZED');
  });

  test('un jugador no puede editar el perfil de otro: 403', async () => {
    const [ana, otro] = [await registrarJugador(), await registrarJugador()];
    const body = { nombre: 'Intruso', email: ana.email, nivel: 7, ciudad: 'Cádiz' };
    const res = await api('PUT', `/api/v1/jugadores/${ana.id}`, { token: otro.token, body });
    expect(res.status).toBe(403);
  });

  test('contraseña incorrecta: 401', async () => {
    const { email } = await registrarJugador();
    const res = await api('POST', '/api/v1/auth/login', { body: { email, password: `${PASSWORD}-no` } });
    expect(res.status).toBe(401);
  });
});

// Club y pista de verdad, para que siga valiendo cuando Reservas compruebe que la pista existe.
async function crearPista() {
  const { token } = await registrarAdmin();
  const horario = [{ dias: [1, 2, 3, 4, 5, 6, 7], apertura: '00:00', cierre: '23:59' }];
  const club = await expectApi(201, 'POST', '/api/v1/clubes', {
    token,
    body: { nombre: 'Club de integración', direccion: 'Calle Betis 41, Sevilla', horario },
  });
  return expectApi(201, 'POST', `/api/v1/clubes/${club.id}/pistas`, {
    token,
    body: { nombre: 'Pista 1', tipo: 'cristal', exterior: false, precioHora: 16 },
  });
}

// Mañana a las 10:00 UTC: dentro de la antelación máxima del plan Básico (3 días).
function manana() {
  const inicio = new Date(Date.now() + 24 * HORA_MS);
  inicio.setUTCHours(10, 0, 0, 0);
  return { inicio: inicio.toISOString(), fin: new Date(inicio.getTime() + HORA_MS).toISOString() };
}

// Valor de una serie en el /metrics de un servicio; 0 si todavía no existe.
async function metrica(url, serie) {
  const text = await (await fetch(`${url}/metrics`)).text();
  const linea = text.split('\n').find((l) => l.startsWith(`${serie} `));
  return linea ? Number(linea.slice(serie.length + 1)) : 0;
}

const procesados = (url, type) => metrica(url, `eventos_consumidos_total{type="${type}",resultado="procesado"}`);
// En los tests SendGrid no tiene clave: cada aviso se cuenta como «desactivado» en vez de enviarse.
const avisosPorEmail = () => metrica(JUGADORES_URL, 'emails_total{resultado="desactivado"}');

describe('reserva.cancelada → Jugadores', () => {
  test('al cancelar una reserva se avisa por email al otro jugador, no a quien la cancela', async () => {
    const [jugador, otro, pista] = [await registrarJugador(), await registrarJugador(), await crearPista()];
    const horas = manana();
    const reserva = await expectApi(201, 'POST', '/api/v1/reservas', {
      token: jugador.token,
      body: { clubId: pista.clubId, pistaId: pista.id, ...horas, jugadores: [otro.id] },
    });
    const [emailsAntes, eventosAntes] = [await avisosPorEmail(), await procesados(JUGADORES_URL, 'reserva.cancelada')];

    const cancelada = await api('PUT', `/api/v1/reservas/${reserva.id}`, {
      token: jugador.token,
      body: { ...horas, estado: 'cancelada', abierta: false },
    });
    expect(cancelada.status).toBe(200);
    expect(cancelada.body.estado).toBe('cancelada');

    // El evento cuenta como procesado después de los avisos: entonces ya no puede llegar otro.
    await waitFor(
      async () => (await procesados(JUGADORES_URL, 'reserva.cancelada')) > eventosAntes,
      'Jugadores procesa reserva.cancelada'
    );
    expect(await avisosPorEmail()).toBe(emailsAntes + 1);
  });
});

describe('jugador.creado → Partidos', () => {
  test('Partidos guarda en JugadorMV al jugador nuevo', async () => {
    const antes = await procesados(PARTIDOS_URL, 'jugador.creado');
    await registrarJugador();
    // «procesado» se cuenta después de guardar la ficha en JugadorMV.
    await waitFor(async () => (await procesados(PARTIDOS_URL, 'jugador.creado')) > antes, 'Partidos procesa jugador.creado');
  });
});
