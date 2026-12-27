/** Reglas y opciones que comparten los modelos de Partidos. */

/** `true` si ningún id aparece dos veces (compara ObjectId y texto por igual). */
const sinRepetidos = (ids) => new Set(ids.map(String)).size === ids.length;

/**
 * Opciones de esquema comunes: fechas `creadoEn`/`actualizadoEn` y `id` en el JSON en vez de `_id`
 * (comunicacion.md §3). `ocultos` son campos internos que no salen en el JSON.
 */
const opcionesEsquema = (ocultos = []) => ({
  timestamps: { createdAt: 'creadoEn', updatedAt: 'actualizadoEn' },
  toJSON: {
    virtuals: true,
    versionKey: false,
    transform: (doc, ret) => {
      delete ret._id;
      ocultos.forEach((campo) => delete ret[campo]);
      return ret;
    },
  },
});

module.exports = { sinRepetidos, opcionesEsquema };
