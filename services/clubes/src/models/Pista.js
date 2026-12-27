const mongoose = require('mongoose');

const REQUIRED = [true, 'Es obligatorio'];
const MAX_NOMBRE = 50;
const MAX_PRECIO = 1000;
// El nombre es único dentro del club sin distinguir mayúsculas: «Pista 1» y «pista 1» chocan.
const NOMBRE_UNICO = { locale: 'es', strength: 2 };

const hasTwoDecimals = (value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;

// cast: false para no convertir "true" o "16": un tipo equivocado es un 400, no un valor adivinado.
const pistaSchema = new mongoose.Schema(
  {
    clubId: { type: mongoose.Schema.Types.ObjectId, required: REQUIRED },
    nombre: {
      type: String,
      cast: false,
      trim: true,
      required: REQUIRED,
      maxlength: [MAX_NOMBRE, `Tiene como mucho ${MAX_NOMBRE} caracteres`],
    },
    tipo: { type: String, cast: false, required: REQUIRED, enum: { values: ['cristal', 'muro'], message: 'Debe ser cristal o muro' } },
    exterior: { type: Boolean, cast: false, required: REQUIRED },
    precioHora: {
      type: Number,
      cast: false,
      required: REQUIRED,
      min: [0.01, 'Tiene que ser mayor que 0'],
      max: [MAX_PRECIO, `Tiene que ser como mucho ${MAX_PRECIO} €`],
      validate: { validator: hasTwoDecimals, message: 'Tiene como mucho 2 decimales' },
    },
  },
  { collection: 'pistas', timestamps: { createdAt: 'creadoEn', updatedAt: 'actualizadoEn' }, versionKey: false },
);

pistaSchema.index({ clubId: 1, nombre: 1 }, { unique: true, collation: NOMBRE_UNICO });

module.exports = mongoose.model('Pista', pistaSchema);
