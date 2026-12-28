// Entidad Reserva: esquema Mongoose con las reglas que se cumplen SIEMPRE, la guarde quien
// la guarde (API, job de lluvia, consumidores de eventos). Las que dependen del momento
// (p. ej. que inicio sea futuro al crearla) van en el servicio.
const { Schema, model } = require('mongoose');

const ESTADOS = Object.freeze({
  CONFIRMADA: 'confirmada',
  CANCELADA: 'cancelada',
  CANCELADA_LLUVIA: 'cancelada_lluvia',
});
const MAX_JUGADORES = 4;
const DURACION_MAX_MIN = 180;

const minutosEntre = (inicio, fin) => (fin - inicio) / 60000;
const sinRepetidos = (ids) => new Set(ids.map(String)).size === ids.length;

const reservaSchema = new Schema(
  {
    clubId: { type: Schema.Types.ObjectId, required: true },
    pistaId: { type: Schema.Types.ObjectId, required: true },
    // Quien la crea (sub del JWT). También está en jugadores.
    jugadorId: { type: Schema.Types.ObjectId, required: true },
    // Puede estar vacía: un admin_club reserva sin jugadores (p. ej. la saga de torneos de
    // P4) y los añade después. Si la crea un jugador, siempre está él (services/reservas.js).
    jugadores: {
      type: [Schema.Types.ObjectId],
      validate: [
        { validator: (ids) => ids.length <= MAX_JUGADORES, message: `Como mucho ${MAX_JUGADORES} jugadores` },
        { validator: sinRepetidos, message: 'Hay jugadores repetidos' },
      ],
    },
    inicio: { type: Date, required: true },
    fin: {
      type: Date,
      required: true,
      validate: [
        { validator: function (fin) { return fin > this.inicio; }, message: 'Debe ser posterior a inicio' },
        {
          validator: function (fin) { return minutosEntre(this.inicio, fin) <= DURACION_MAX_MIN; },
          message: `La reserva no puede durar más de ${DURACION_MAX_MIN} minutos`,
        },
      ],
    },
    estado: { type: String, enum: Object.values(ESTADOS), default: ESTADOS.CONFIRMADA },
    // Si es true, un jugador puede unirse por su cuenta (partidos abiertos de P4). Se cambia
    // con PUT; cerrarla no echa a los que ya están.
    abierta: { type: Boolean, default: false },
    // Lo calcula el servidor con el precioHora de la pista (llegará con PistaMV).
    precio: { type: Number, min: 0 },
    // Interno (no sale en la API): motivo de una cancelación cuyo evento aún no se ha publicado.
    avisoPendiente: String,
    // Interno: quién la canceló con PUT (motivo "usuario"); va en reserva.cancelada para que
    // Jugadores no le mande el email a él mismo.
    canceladaPor: Schema.Types.ObjectId,
  },
  {
    timestamps: { createdAt: 'creadoEn', updatedAt: 'actualizadoEn' },
    // Respuesta según comunicacion.md §3: "id" en vez de "_id" y sin "__v".
    toJSON: {
      versionKey: false,
      transform: (doc, { _id, avisoPendiente: _aviso, canceladaPor: _por, ...rest }) => ({ id: String(_id), ...rest }),
    },
  },
);

// Solapes de una pista (POST/PUT), reservas de un jugador y de un club (listados).
reservaSchema.index({ pistaId: 1, inicio: 1, fin: 1 });
reservaSchema.index({ jugadores: 1, inicio: 1 });
reservaSchema.index({ clubId: 1, inicio: 1 });
// Job de lluvia: reservas confirmadas de las próximas 24 h y avisos sin publicar.
reservaSchema.index({ estado: 1, inicio: 1 });
reservaSchema.index({ avisoPendiente: 1 }, { sparse: true });

const Reserva = model('Reserva', reservaSchema);

module.exports = { Reserva, ESTADOS, MAX_JUGADORES, DURACION_MAX_MIN };
