const mongoose = require('mongoose');

const { ObjectId } = mongoose.Schema.Types;
const REQUIRED = [true, 'Es obligatorio'];
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const DIAS_SEMANA = [1, 7]; // 1 = lunes … 7 = domingo

// Sin conversión de tipos: un número donde va un texto es un error, no "123".
const text = (options) => ({ type: String, cast: false, trim: true, ...options });
const hora = (extra = []) => text({ required: REQUIRED, validate: [{ validator: (v) => HORA.test(v), message: 'Debe tener el formato HH:MM' }, ...extra] });

// Una lista no vacía; el resto de comprobaciones solo tienen sentido si lo es.
const nonEmptyList = (message) => ({ validator: (list) => Array.isArray(list) && list.length > 0, message });
const ifList = (check) => (list) => !Array.isArray(list) || check(list);

const isDiaSemana = (d) => Number.isInteger(d) && d >= DIAS_SEMANA[0] && d <= DIAS_SEMANA[1];
const diasValidator = [
  nonEmptyList('Indica al menos un día'),
  { validator: ifList((dias) => dias.every(isDiaSemana)), message: 'Los días van de 1 (lunes) a 7 (domingo)' },
  { validator: ifList((dias) => new Set(dias).size === dias.length), message: 'Hay días repetidos' },
];

// `this` es la franja: las horas HH:MM se comparan bien como texto.
function cierraDespues(cierre) {
  return !HORA.test(this.apertura) || cierre > this.apertura;
}

const franjaSchema = new mongoose.Schema(
  {
    dias: { type: [{ type: Number, cast: false }], validate: diasValidator },
    apertura: hora(),
    cierre: hora([{ validator: cierraDespues, message: 'Debe ser posterior a la apertura' }]),
  },
  { _id: false },
);

const geoSchema = new mongoose.Schema(
  {
    lat: { type: Number, required: REQUIRED, min: -90, max: 90 },
    lng: { type: Number, required: REQUIRED, min: -180, max: 180 },
  },
  { _id: false },
);

// Fotos del club en S3 (B8). `key` es la clave del objeto en el bucket: la usa el borrado y no sale por la API.
const fotoSchema = new mongoose.Schema({
  url: { type: String, required: REQUIRED },
  key: { type: String, required: REQUIRED },
  nombre: text({ maxlength: [200, 'Máximo 200 caracteres'] }),
});

// Punto GeoJSON con el mismo sitio que `geo`, para el índice 2dsphere de ?cerca= (A6). Mongo pide
// [lng, lat] y `geo` va como { lat, lng }, así que no sirve para el índice. Lo calcula el modelo.
const ubicacionSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ['Point'], required: true },
    coordinates: { type: [Number], required: true },
  },
  { _id: false },
);

const toUbicacion = ({ lat, lng }) => ({ type: 'Point', coordinates: [lng, lat] });

// Recurso tal cual sale por la API (comunicacion.md §3): el id como `id`, sin `_id`, `__v` ni `ubicacion`.
function toApi(_doc, { _id, __v, ubicacion: _ubicacion, ...rest }) {
  return { id: String(_id), ...rest };
}

function fotoToApi(doc, ret) {
  const foto = toApi(doc, ret);
  delete foto.key;
  return foto;
}

fotoSchema.set('toJSON', { transform: fotoToApi });

// Bajada de plan o retirada de packs que espera a la renovación del contrato (B7). SPACE no sabe nada
// de ella hasta que el job la aplica.
const cambioPendienteSchema = new mongoose.Schema(
  {
    plan: { type: String, required: REQUIRED },
    addOns: { packPistas: { type: Number, default: 0 }, packReservas: { type: Number, default: 0 } },
    efectivoEn: { type: Date, required: REQUIRED },
  },
  { _id: false },
);

// El cambio pendiente solo lo ve el admin, en /suscripcion: no sale en la ficha pública del club.
function clubToApi(doc, ret) {
  const club = toApi(doc, ret);
  delete club.cambioPendiente;
  return club;
}

const clubSchema = new mongoose.Schema(
  {
    nombre: text({ required: REQUIRED, minlength: [3, 'Debe tener al menos 3 caracteres'], maxlength: [100, 'Máximo 100 caracteres'] }),
    direccion: text({ required: REQUIRED, minlength: [5, 'Debe tener al menos 5 caracteres'], maxlength: [200, 'Máximo 200 caracteres'] }),
    geo: { type: geoSchema, required: REQUIRED },
    horario: {
      type: [franjaSchema],
      required: REQUIRED,
      validate: [
        nonEmptyList('Indica al menos una franja'),
        { validator: ifList((franjas) => franjas.every(Boolean)), message: 'Hay franjas vacías' },
      ],
    },
    ubicacion: ubicacionSchema,
    fotos: { type: [fotoSchema], default: [] },
    // Un club por admin (409 CONFLICT): el índice único lo garantiza aunque lleguen dos altas a la vez.
    adminId: { type: ObjectId, required: REQUIRED, unique: true },
    cambioPendiente: { type: cambioPendienteSchema, default: null },
  },
  {
    collection: 'clubes',
    // Cada save comprueba que nadie ha cambiado el club desde que se cargó (PUT a la vez → 409).
    optimisticConcurrency: true,
    timestamps: { createdAt: 'creadoEn', updatedAt: 'actualizadoEn' },
    toJSON: { transform: clubToApi },
  },
);

clubSchema.index({ ubicacion: '2dsphere' });

// Antes de validar, para que se guarde siempre con el `geo` que se va a guardar.
clubSchema.pre('validate', function syncWithGeo() {
  if (this.geo) this.ubicacion = toUbicacion(this.geo);
});

// Clubes guardados antes de A6, sin `ubicacion`: no saldrían con ?cerca=. Se ejecuta al arrancar.
clubSchema.statics.syncUbicacion = function syncUbicacion() {
  return this.collection.updateMany({ ubicacion: { $exists: false }, geo: { $exists: true } }, [
    { $set: { ubicacion: { type: 'Point', coordinates: ['$geo.lng', '$geo.lat'] } } },
  ]);
};

// El job de cambios pendientes busca los que ya tocan.
clubSchema.index({ 'cambioPendiente.efectivoEn': 1 }, { sparse: true });

module.exports = mongoose.model('Club', clubSchema);
