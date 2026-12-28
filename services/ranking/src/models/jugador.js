const { Schema, model } = require('mongoose');
const { CATEGORIAS } = require('../elo/categoria');

/**
 * Jugador del ranking (comunicacion.md §7.5). Un único ELO por jugador; nombre, ciudad y nivel se refrescan con cada
 * `POST /elo`. Los contadores solo se crean con `$inc` al registrar un partido.
 */
const jugadorSchema = new Schema(
  {
    jugadorId: { type: Schema.Types.ObjectId, required: true, unique: true },
    nombre: { type: String, required: true, trim: true },
    ciudad: { type: String, required: true, trim: true },
    nivel: { type: Number, required: true, min: 1, max: 7 },
    categoria: { type: String, required: true, enum: CATEGORIAS },
    elo: { type: Number, required: true },
    partidosJugados: { type: Number, min: 0 },
    victorias: { type: Number, min: 0 },
  },
  { collection: 'jugadores', timestamps: { createdAt: false, updatedAt: 'actualizadoEn' }, versionKey: false },
);

module.exports = model('Jugador', jugadorSchema);
