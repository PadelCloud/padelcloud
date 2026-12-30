jest.mock('../../src/events/publisher', () => ({ publicar: jest.fn() }));
jest.mock('../../src/clients/space', () => ({ tieneCancelacionLluvia: jest.fn() }));
jest.mock('../../src/clients/clubes', () => ({ obtenerPista: jest.fn() }));

const { publicar } = require('../../src/events/publisher');
const space = require('../../src/clients/space');
const clubes = require('../../src/clients/clubes');
const { openWeather, OpenWeatherError } = require('../../src/clients/openWeather');
const { Reserva } = require('../../src/models/Reserva');
const pistasMV = require('../../src/services/pistasMV');
const { revisarReservas } = require('../../src/jobs/lluvia');
const { register } = require('../../src/middlewares/metrics');
const db = require('../helpers/db');
const { IDS, insertar } = require('../helpers/reservas');

const HORA = 60 * 60 * 1000;
const enHoras = (h) => new Date(Date.now() + h * HORA);
const PISTA = { pistaId: IDS.PISTA, clubId: IDS.CLUB, nombre: 'Pista 1', exterior: true, precioHora: 16, geo: { lat: 37.38, lng: -5.97 } };

const reservar = (cambios = {}) => insertar({ inicio: enHoras(5), fin: enHoras(6), ...cambios });
const estadoDe = async ({ id }) => (await Reserva.findById(id)).estado;
const conLluvia = (probabilidad) =>
  jest.spyOn(openWeather, 'prevision').mockResolvedValue([{ hora: enHoras(6), probabilidad }]);

beforeAll(db.connect);
afterAll(db.disconnect);
beforeEach(async () => {
  await db.clear();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  publicar.mockReset().mockResolvedValue(true);
  space.tieneCancelacionLluvia.mockReset().mockResolvedValue(true);
  clubes.obtenerPista.mockReset().mockResolvedValue(null);
  conLluvia(0.9);
  await pistasMV.guardar(PISTA, '2026-12-01T00:00:00Z');
});
afterEach(() => jest.restoreAllMocks());

describe('Job de lluvia', () => {
  it('cancela la reserva y publica reserva.cancelada con motivo lluvia', async () => {
    const reserva = await reservar();

    await expect(revisarReservas()).resolves.toBe(1);

    expect(await estadoDe(reserva)).toBe('cancelada_lluvia');
    expect(publicar).toHaveBeenCalledTimes(1);
    expect(publicar).toHaveBeenCalledWith('reserva.cancelada', {
      reservaId: reserva.id,
      pistaId: IDS.PISTA,
      clubId: IDS.CLUB,
      jugadores: [IDS.LUCIA, IDS.PABLO],
      inicio: reserva.inicio.toISOString(),
      motivo: 'lluvia',
    });
  });

  it('una segunda pasada no la vuelve a cancelar ni a avisar', async () => {
    await reservar();
    await revisarReservas();

    await expect(revisarReservas()).resolves.toBe(0);
    expect(publicar).toHaveBeenCalledTimes(1);
  });

  it('no cancela si la probabilidad no llega al 70 %', async () => {
    conLluvia(0.69);
    const reserva = await reservar();

    await revisarReservas();

    expect(await estadoDe(reserva)).toBe('confirmada');
    expect(publicar).not.toHaveBeenCalled();
  });

  it.each([
    ['empieza dentro de más de 24 h', { inicio: enHoras(25), fin: enHoras(26) }],
    ['ya ha empezado', { inicio: enHoras(-0.5), fin: enHoras(1) }],
  ])('no mira una reserva que %s', async (_caso, cambios) => {
    const reserva = await reservar(cambios);

    await revisarReservas();

    expect(await estadoDe(reserva)).toBe('confirmada');
    expect(openWeather.prevision).not.toHaveBeenCalled();
  });

  it('no consulta el tiempo de una pista cubierta', async () => {
    await pistasMV.guardar({ ...PISTA, exterior: false }, '2026-12-02T00:00:00Z');
    const reserva = await reservar();

    await revisarReservas();

    expect(await estadoDe(reserva)).toBe('confirmada');
    expect(openWeather.prevision).not.toHaveBeenCalled();
  });

  it('no consulta el tiempo si el plan del club no lo incluye', async () => {
    space.tieneCancelacionLluvia.mockResolvedValue(false);
    const reserva = await reservar();

    await revisarReservas();

    expect(await estadoDe(reserva)).toBe('confirmada');
    expect(openWeather.prevision).not.toHaveBeenCalled();
  });

  it('no cancela nada si OpenWeather no responde', async () => {
    openWeather.prevision.mockRejectedValue(new OpenWeatherError('caído'));
    const reserva = await reservar();

    await revisarReservas();

    expect(await estadoDe(reserva)).toBe('confirmada');
  });

  it('si SPACE falla para un club, sigue con las reservas de los demás', async () => {
    await pistasMV.guardar({ ...PISTA, pistaId: IDS.OTRA_PISTA, clubId: IDS.OTRO_CLUB }, '2026-12-01T00:00:00Z');
    space.tieneCancelacionLluvia.mockImplementation(async (clubId) => {
      if (clubId === IDS.CLUB) throw new Error('SPACE caído');
      return true;
    });
    const sinPlan = await reservar({ inicio: enHoras(4) , fin: enHoras(5) });
    const conPlan = await reservar({ clubId: IDS.OTRO_CLUB, pistaId: IDS.OTRA_PISTA });

    await expect(revisarReservas()).resolves.toBe(1);

    expect(await estadoDe(sinPlan)).toBe('confirmada');
    expect(await estadoDe(conPlan)).toBe('cancelada_lluvia');
  });

  it('pregunta el plan una sola vez por club', async () => {
    await reservar();
    await reservar({ inicio: enHoras(8), fin: enHoras(9) });

    await revisarReservas();

    expect(space.tieneCancelacionLluvia).toHaveBeenCalledTimes(1);
  });

  it('si el usuario cambia la hora mientras se consulta el tiempo, no la cancela', async () => {
    const reserva = await reservar();
    openWeather.prevision.mockImplementation(async () => {
      await Reserva.updateOne({ _id: reserva._id }, { inicio: enHoras(20), fin: enHoras(21) });
      return [{ hora: enHoras(6), probabilidad: 1 }];
    });

    await expect(revisarReservas()).resolves.toBe(0);
    expect(await estadoDe(reserva)).toBe('confirmada');
  });

  describe('métricas', () => {
    beforeEach(() => register.resetMetrics());

    const revisadas = async () => {
      const { values } = await register.getSingleMetric('lluvia_reservas_revisadas_total').get();
      return Object.fromEntries(values.map(({ labels, value }) => [labels.resultado, value]));
    };
    const ultimaPasada = async () =>
      (await register.getSingleMetric('lluvia_job_ultima_pasada_timestamp_seconds').get()).values[0].value;

    it('cuenta las revisadas por resultado y apunta cuándo ha terminado', async () => {
      await pistasMV.guardar({ ...PISTA, pistaId: IDS.OTRA_PISTA, clubId: IDS.OTRO_CLUB }, '2026-12-01T00:00:00Z');
      space.tieneCancelacionLluvia.mockImplementation(async (clubId) => {
        if (clubId === IDS.OTRO_CLUB) throw new Error('SPACE caído');
        return true;
      });
      await reservar(); // llueve
      await reservar({ inicio: enHoras(12), fin: enHoras(13) }); // fuera del tramo con lluvia
      await reservar({ clubId: IDS.OTRO_CLUB, pistaId: IDS.OTRA_PISTA }); // sin saber el plan

      await revisarReservas();

      expect(await revisadas()).toEqual({ cancelada: 1, mantenida: 1, error: 1 });
      expect(Math.abs((await ultimaPasada()) - Date.now() / 1000)).toBeLessThan(5);
    });

    it('una pasada que falla no cuenta como terminada', async () => {
      jest.spyOn(Reserva, 'find').mockImplementation(() => { throw new Error('Mongo caído'); });

      await expect(revisarReservas()).rejects.toThrow('Mongo caído');

      expect(await ultimaPasada()).toBe(0);
    });
  });

  describe('si el evento no se puede publicar', () => {
    const envejecer = ({ _id }) =>
      Reserva.updateOne({ _id }, { actualizadoEn: enHoras(-1) }, { timestamps: false });

    it('la reserva queda cancelada y la siguiente pasada repite el aviso', async () => {
      publicar.mockResolvedValueOnce(false);
      const reserva = await reservar();
      await revisarReservas();
      expect(await estadoDe(reserva)).toBe('cancelada_lluvia');
      await envejecer(reserva);

      await revisarReservas();
      await envejecer(reserva);
      await revisarReservas();

      expect(publicar).toHaveBeenCalledTimes(2);
      expect(publicar).toHaveBeenLastCalledWith('reserva.cancelada', expect.objectContaining({ reservaId: reserva.id, motivo: 'lluvia' }));
    });

    it('el aviso pendiente no sale en la API', async () => {
      publicar.mockResolvedValue(false);
      const { id } = await reservar();
      await revisarReservas();

      const reserva = await Reserva.findById(id);

      expect(reserva.avisoPendiente).toBe('lluvia');
      expect(reserva.toJSON()).not.toHaveProperty('avisoPendiente');
    });
  });

  describe('pista que falta en la vista', () => {
    const EN_OTRA = { pistaId: IDS.OTRA_PISTA };

    it('la pide a Clubes una vez y la guarda', async () => {
      clubes.obtenerPista.mockResolvedValue({ ...PISTA, pistaId: undefined, id: IDS.OTRA_PISTA });
      const reserva = await reservar(EN_OTRA);

      await revisarReservas();
      await reservar({ ...EN_OTRA, inicio: enHoras(8), fin: enHoras(9) });
      await revisarReservas();

      expect(await estadoDe(reserva)).toBe('cancelada_lluvia');
      expect(clubes.obtenerPista).toHaveBeenCalledTimes(1);
      expect(clubes.obtenerPista).toHaveBeenCalledWith(IDS.CLUB, IDS.OTRA_PISTA);
    });

    it.each([
      ['no existe', () => clubes.obtenerPista.mockResolvedValue(null)],
      ['Clubes está caído', () => clubes.obtenerPista.mockRejectedValue(new Error('caído'))],
    ])('no cancela si %s', async (_caso, preparar) => {
      preparar();
      const reserva = await reservar(EN_OTRA);

      await revisarReservas();

      expect(await estadoDe(reserva)).toBe('confirmada');
    });
  });
});
