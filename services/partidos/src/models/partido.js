const { Schema, model } = require('mongoose');
const { ESTADOS } = require('./partidoEstados');
const { estaTerminado, esPosible, ganadora } = require('./partidoResultado');
const { NIVEL_MIN, NIVEL_MAX } = require('./partidoNivel');
const { sinRepetidos, opcionesEsquema } = require('./comun');

const { ObjectId } = Schema.Types;

const MAX_JUGADORES = 4;
const MAX_SETS = 3;

const juegos = {
  type: Number,
  required: [true, 'Faltan los juegos del set'],
  min: [0, 'No puede ser negativo'],
  validate: { validator: Number.isInteger, message: 'Debe ser un número entero' },
};

/** Un set con los juegos de cada pareja, como en el evento `partido.jugado` (comunicacion.md §8). */
const setSchema = new Schema({ pareja1: juegos, pareja2: juegos }, { _id: false });

const todosPosibles = (sets) => sets.every((set) => set !== null && esPosible(set));
const soloUltimoAMedias = (sets) => sets.slice(0, -1).every(estaTerminado);
// Sin sets no se comprueba: que falte el resultado depende del estado (validarResultadoSegunEstado).
const hayGanadora = (sets) => sets.length === 0 || ganadora(sets) !== null;

function esNuevo() {
  return this.isNew;
}

const partidoSchema = new Schema(
  {
    reservaId: { type: ObjectId, required: [true, 'Falta la reserva'], unique: true },
    clubId: { type: ObjectId, required: [true, 'Falta el club'] },
    organizadorId: { type: ObjectId, required: [true, 'Falta el organizador'] },
    torneoId: { type: ObjectId, default: null },
    // Cuándo empieza su reserva. Solo es obligatorio al crear: los partidos anteriores a T49 no lo tienen y se
    // tienen que poder seguir guardando (docs/partidos §2).
    inicio: { type: Date, required: [esNuevo, 'Falta la hora de inicio'] },
    // El orden define las parejas del resultado: [0] y [1] son la pareja1; [2] y [3], la pareja2.
    jugadores: {
      type: [ObjectId],
      required: [true, 'Falta la lista de jugadores'],
      validate: [
        { validator: (ids) => ids.length <= MAX_JUGADORES, message: `Máximo ${MAX_JUGADORES} jugadores` },
        { validator: sinRepetidos, message: 'Un jugador no puede estar dos veces' },
      ],
    },
    // Los que ya venían en la reserva al abrir el partido. Al borrarlo solo se quita de la reserva a los demás,
    // los que se unieron por el partido. Es interno: no sale en el JSON.
    jugadoresReserva: { type: [ObjectId], default: [] },
    nivelObjetivo: {
      type: Number,
      min: [NIVEL_MIN, `El nivel mínimo es ${NIVEL_MIN}`],
      max: [NIVEL_MAX, `El nivel máximo es ${NIVEL_MAX}`],
    },
    estado: {
      type: String,
      required: [true, 'Falta el estado'],
      enum: { values: ESTADOS, message: `Debe ser uno de: ${ESTADOS.join(', ')}` },
      default: 'abierto',
    },
    resultado: {
      type: [setSchema],
      required: [true, 'El resultado debe ser una lista de sets'],
      validate: [
        { validator: (sets) => sets.length <= MAX_SETS, message: `Máximo ${MAX_SETS} sets` },
        { validator: todosPosibles, message: 'Hay un set con un marcador imposible' },
        { validator: soloUltimoAMedias, message: 'Solo el último set puede quedar a medias' },
        { validator: hayGanadora, message: 'Ninguna pareja va ganando: el partido no se puede marcar como jugado' },
      ],
    },
    // Jugado, pero Ranking aún no ha calculado su ELO: lo reintenta el job (src/jobs/eloPendiente.js).
    eloPendiente: { type: Boolean, default: false },
  },
  // jugadoresReserva es interno: no sale en el JSON. Con optimisticConcurrency, dos cambios a la vez no se pisan:
  // el segundo save() lanza VersionError.
  { ...opcionesEsquema(['jugadoresReserva']), optimisticConcurrency: true },
);

// Reglas entre campos. Van en un hook para que se comprueben siempre, cambie el campo que cambie.
const JUGADORES_POR_ESTADO = {
  abierto: { cumple: (n) => n < MAX_JUGADORES, message: `Un partido abierto tiene menos de ${MAX_JUGADORES} jugadores` },
  completo: { cumple: (n) => n === MAX_JUGADORES, message: `Un partido completo tiene ${MAX_JUGADORES} jugadores` },
  jugado: { cumple: (n) => n === MAX_JUGADORES, message: `Un partido jugado tiene ${MAX_JUGADORES} jugadores` },
};

function validarJugadoresSegunEstado(partido) {
  const regla = JUGADORES_POR_ESTADO[partido.estado];
  if (regla && !regla.cumple(partido.jugadores.length)) partido.invalidate('jugadores', regla.message);
}

function validarResultadoSegunEstado(partido) {
  const tieneResultado = partido.resultado.length > 0;
  if (partido.estado === 'jugado' && !tieneResultado) {
    partido.invalidate('resultado', 'Un partido jugado necesita el resultado');
  }
  if (partido.estado !== 'jugado' && tieneResultado) {
    partido.invalidate('resultado', 'Solo un partido jugado tiene resultado');
  }
}

// Una lista a null ya la rechaza `required`: aquí no se comprueba.
partidoSchema.pre('validate', function validarEntreCampos() {
  if (this.jugadores) validarJugadoresSegunEstado(this);
  if (this.resultado) validarResultadoSegunEstado(this);
});

module.exports = model('Partido', partidoSchema);
module.exports.MAX_JUGADORES = MAX_JUGADORES;
