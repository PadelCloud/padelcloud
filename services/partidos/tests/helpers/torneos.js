const { newId } = require('./tokens');

const HORA = 3_600_000;
const DIA = 24 * HORA;

/** Una hora en punto dentro de `dias` días, en UTC. */
function enPunto(dias, hora = 10) {
  const fecha = new Date(Date.now() + dias * DIA);
  fecha.setUTCHours(hora, 0, 0, 0);
  return fecha;
}

/** Un partido del cuadro, de 1 h, dentro de 3 días a la hora dada. */
const partidoDelCuadro = (hora, cambios = {}) => ({
  pistaId: newId(),
  inicio: enPunto(3, hora).toISOString(),
  fin: enPunto(3, hora + 1).toISOString(),
  ...cambios,
});

/** Cuerpo de `POST /torneos` como lo manda el panel del club: 3 partidos seguidos. */
const nuevoTorneo = (cambios = {}) => ({
  nombre: 'Torneo de Reyes',
  categoria: '3a',
  fechaInicio: enPunto(3, 0).toISOString(),
  fechaFin: enPunto(4, 0).toISOString(),
  plazas: 4,
  partidos: [partidoDelCuadro(10), partidoDelCuadro(11), partidoDelCuadro(12)],
  ...cambios,
});

const pareja = () => ({ jugador1: newId(), jugador2: newId() });

module.exports = { enPunto, partidoDelCuadro, nuevoTorneo, pareja };
