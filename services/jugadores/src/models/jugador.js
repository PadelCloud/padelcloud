const mongoose = require('mongoose');

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const franjaSchema = new mongoose.Schema(
  {
    dias: {
      type: [Number],
      validate: {
        validator: (dias) => dias.length > 0 && dias.every((d) => Number.isInteger(d) && d >= 1 && d <= 7),
        message: 'Debe ser una lista no vacía de días del 1 (lunes) al 7 (domingo)',
      },
    },
    apertura: { type: String, required: true, match: [HORA, 'Debe tener el formato HH:MM'] },
    cierre: {
      type: String,
      required: true,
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
    nombre: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      match: [EMAIL, 'No es un email válido'],
    },
    passwordHash: { type: String, select: false },
    nivel: { type: Number, required: esJugador, min: 1, max: 7 },
    elo: { type: Number, default: soloJugador(() => 1500) },
    posicion: { type: String, enum: ['drive', 'reves', 'indiferente'], default: soloJugador(() => 'indiferente') },
    ciudad: { type: String, required: esJugador, trim: true, maxlength: 80 },
    disponibilidad: { type: [franjaSchema], default: soloJugador(() => []) },
    rol: { type: String, enum: ['jugador', 'admin_club'], default: 'jugador' },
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
