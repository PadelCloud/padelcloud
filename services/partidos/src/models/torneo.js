const { Schema, model } = require('mongoose');
const { sinRepetidos, opcionesEsquema } = require('./comun');

const { ObjectId } = Schema.Types;

const ESTADOS = ['pendiente', 'confirmado', 'rechazado'];
// Mismos tramos por nivel que el ranking (docs/partidos §2, docs/ranking §2).
const CATEGORIAS = ['1a', '2a', '3a', '4a', '5a'];
const PLAZAS = { min: 2, max: 64 };
// Un cuadro de eliminatoria con N parejas tiene N - 1 partidos.
const MAX_PARTIDOS = PLAZAS.max - 1;
const HORA_MS = 3_600_000;
const DURACIONES_HORAS = [1, 2];

/** Se reserva por horas completas: empieza en punto y dura 1 o 2 h (docs/partidos §2, acordado con P3). */
function esHoraCompleta(inicio, fin) {
  if (!inicio || !fin) return true; // Si falta una fecha, ya avisa `required`.
  const enPunto = inicio.getTime() % HORA_MS === 0;
  return enPunto && DURACIONES_HORAS.includes((fin - inicio) / HORA_MS);
}

/** Un partido del cuadro: lo manda el admin al crear el torneo. `reservaId` lo rellena la saga (T21). */
const partidoTorneoSchema = new Schema(
  {
    pistaId: { type: ObjectId, required: [true, 'Falta la pista'] },
    inicio: { type: Date, required: [true, 'Falta la hora de inicio'] },
    fin: {
      type: Date,
      required: [true, 'Falta la hora de fin'],
      validate: {
        validator(fin) {
          return esHoraCompleta(this.inicio, fin);
        },
        message: 'Se reserva por horas completas: empieza en punto y dura 1 o 2 h',
      },
    },
    reservaId: { type: ObjectId, default: null },
  },
  { _id: false },
);

const parejaSchema = new Schema(
  {
    jugador1: { type: ObjectId, required: [true, 'Falta el primer jugador'] },
    jugador2: { type: ObjectId, required: [true, 'Falta el segundo jugador'] },
  },
  { _id: false },
);

const conFechas = (partidos) => partidos.filter((p) => p?.inicio && p?.fin);

/** Dos partidos en la misma pista no pueden coincidir; uno puede empezar justo cuando acaba el anterior. */
const seSolapan = (a, b) => String(a.pistaId) === String(b.pistaId) && a.inicio < b.fin && b.inicio < a.fin;

function sinSolapes(partidos) {
  const validos = conFechas(partidos);
  return validos.every((a, i) => validos.slice(i + 1).every((b) => !seSolapan(a, b)));
}

const jugadoresInscritos = (parejas) => parejas.flatMap((p) => [p?.jugador1, p?.jugador2]).filter(Boolean);

const torneoSchema = new Schema(
  {
    clubId: { type: ObjectId, required: [true, 'Falta el club'] },
    nombre: {
      type: String,
      trim: true,
      required: [true, 'Falta el nombre'],
      maxlength: [100, 'Máximo 100 caracteres'],
    },
    categoria: {
      type: String,
      required: [true, 'Falta la categoría'],
      enum: { values: CATEGORIAS, message: `Debe ser una de: ${CATEGORIAS.join(', ')}` },
    },
    fechaInicio: { type: Date, required: [true, 'Falta la fecha de inicio'] },
    fechaFin: { type: Date, required: [true, 'Falta la fecha de fin'] },
    plazas: {
      type: Number,
      required: [true, 'Faltan las plazas (número de parejas)'],
      min: [PLAZAS.min, `Mínimo ${PLAZAS.min} parejas`],
      max: [PLAZAS.max, `Máximo ${PLAZAS.max} parejas`],
      validate: { validator: Number.isInteger, message: 'Debe ser un número entero' },
    },
    inscritos: {
      type: [parejaSchema],
      required: [true, 'Las parejas inscritas deben ser una lista'],
      validate: {
        validator: (parejas) => sinRepetidos(jugadoresInscritos(parejas)),
        message: 'Un jugador no puede estar inscrito dos veces',
      },
    },
    partidos: {
      type: [partidoTorneoSchema],
      validate: [
        { validator: (partidos) => partidos.length > 0, message: 'El torneo necesita al menos un partido' },
        { validator: (partidos) => partidos.length <= MAX_PARTIDOS, message: `Máximo ${MAX_PARTIDOS} partidos` },
        { validator: sinSolapes, message: 'Dos partidos se solapan en la misma pista' },
      ],
    },
    estado: {
      type: String,
      enum: { values: ESTADOS, message: `Debe ser uno de: ${ESTADOS.join(', ')}` },
      default: 'pendiente',
    },
    // Por qué la saga lo ha rechazado (qué partido no se pudo reservar y el error de Reservas).
    motivoRechazo: { type: String, default: null },
  },
  opcionesEsquema(),
);

// Reglas entre campos. Van en un hook para que se comprueben siempre, cambie el campo que cambie.
const DIA_MS = 24 * HORA_MS;

/** Medianoche (UTC) del día de la fecha: `fechaInicio` y `fechaFin` son días, venga o no la hora. */
const inicioDelDia = (fecha) => new Date(Math.floor(fecha.getTime() / DIA_MS) * DIA_MS);

function validarFechas(torneo) {
  const { fechaInicio, fechaFin, partidos } = torneo;
  if (!fechaInicio || !fechaFin) return;
  const desde = inicioDelDia(fechaInicio);
  const hasta = new Date(inicioDelDia(fechaFin).getTime() + DIA_MS); // incluye todo el último día
  if (hasta <= desde) {
    torneo.invalidate('fechaFin', 'La fecha de fin no puede ser anterior a la de inicio');
    return;
  }
  const dentro = (p) => p.inicio >= desde && p.fin <= hasta;
  if (partidos && !conFechas(partidos).every(dentro)) {
    torneo.invalidate('partidos', 'Todos los partidos tienen que estar dentro de las fechas del torneo');
  }
}

function validarPlazas(torneo) {
  if (torneo.inscritos && Number.isInteger(torneo.plazas) && torneo.inscritos.length > torneo.plazas) {
    torneo.invalidate('inscritos', 'Hay más parejas inscritas que plazas');
  }
}

torneoSchema.pre('validate', function validarEntreCampos() {
  validarFechas(this);
  validarPlazas(this);
});

module.exports = model('Torneo', torneoSchema);
