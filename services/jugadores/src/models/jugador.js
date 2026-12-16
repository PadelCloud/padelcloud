const mongoose = require('mongoose');

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TEXTO = /^\p{L}[\p{L}\p{M}'’. -]*$/u;
const SOLO_TEXTO = 'Solo puede tener letras, espacios, guiones, apóstrofos y puntos';

const OBLIGATORIO = 'Es obligatorio';
const minimo = (n) => [n, `Debe tener al menos ${n} caracteres`];
const maximo = (n) => [n, `Debe tener como máximo ${n} caracteres`];

const franjaSchema = new mongoose.Schema(
  {
    dias: {
      type: [Number],
      validate: {
        validator: (dias) => dias.length > 0 && dias.every((d) => Number.isInteger(d) && d >= 1 && d <= 7),
        message: 'Debe ser una lista no vacía de días del 1 (lunes) al 7 (domingo)',
      },
    },
    apertura: { type: String, required: [true, 'Es obligatoria'], match: [HORA, 'Debe tener el formato HH:MM'] },
    cierre: {
      type: String,
      required: [true, 'Es obligatoria'],
      match: [HORA, 'Debe tener el formato HH:MM'],
      validate: {
        validator(cierre) {
          return !HORA.test(this.apertura) || cierre > this.apertura;
        },
        message: 'Debe ser posterior a la apertura',
      },
    },
  },
  { _id: false }
);

function esJugador() {
  return this.rol === 'jugador';
}
const soloJugador = (make) =>
  function () {
    return this.rol === 'jugador' ? make() : undefined;
  };

const jugadorSchema = new mongoose.Schema(
  {
    nombre: {
      type: String,
      required: [true, OBLIGATORIO],
      trim: true,
      minlength: minimo(2),
      maxlength: maximo(30),
      match: [TEXTO, SOLO_TEXTO],
    },
    email: {
      type: String,
      required: [true, OBLIGATORIO],
      unique: true,
      trim: true,
      lowercase: true,
      maxlength: maximo(254),
      match: [EMAIL, 'No es un email válido'],
    },
    passwordHash: { type: String, select: false },
    nivel: { type: Number, required: [esJugador, OBLIGATORIO], min: [1, 'Debe estar entre 1 y 7'], max: [7, 'Debe estar entre 1 y 7'] },
    elo: { type: Number, default: soloJugador(() => 1500) },
    // occurredAt del último elo.actualizado aplicado: los eventos pueden llegar desordenados.
    eloActualizadoEn: { type: Date, select: false },
    posicion: {
      type: String,
      enum: { values: ['drive', 'reves', 'indiferente'], message: 'Debe ser drive, reves o indiferente' },
      default: soloJugador(() => 'indiferente'),
    },
    ciudad: {
      type: String,
      required: [esJugador, 'Es obligatoria'],
      trim: true,
      minlength: minimo(2),
      maxlength: maximo(30),
      match: [TEXTO, SOLO_TEXTO],
    },
    disponibilidad: { type: [franjaSchema], default: soloJugador(() => []) },
    rol: { type: String, enum: { values: ['jugador', 'admin_club'], message: 'Debe ser jugador o admin_club' }, default: 'jugador' },
    clubId: { type: mongoose.Schema.Types.ObjectId, default: null },
  },
  {
    timestamps: { createdAt: 'creadoEn', updatedAt: 'actualizadoEn' },
    toJSON: {
      versionKey: false,
      transform(_doc, { _id, passwordHash: _hash, ...rest }) {
        return { id: String(_id), ...rest };
      },
    },
  }
);

module.exports = mongoose.model('Jugador', jugadorSchema);
