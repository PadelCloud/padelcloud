const Torneo = require('../models/torneo');
const Partido = require('../models/partido');
const AppError = require('../errors/AppError');
const reservas = require('../clients/reservas');
const { esAdminDelClub, prohibido } = require('./permisos');

// Lo que cambia un PUT. Fechas y partidos ya tienen reservas hechas y el estado lo pone la saga: no se tocan.
const CAMPOS_EDITABLES = ['nombre', 'categoria', 'plazas', 'inscritos'];
const CAMPOS_AL_CREAR = [...CAMPOS_EDITABLES, 'fechaInicio', 'fechaFin'];

/** Solo los campos indicados que vienen en la petición. */
const elegir = (datos, campos) => Object.fromEntries(campos.filter((campo) => datos?.[campo] !== undefined).map((campo) => [campo, datos[campo]]));

/** Pista y horas de cada partido; la reserva la pone la saga, nunca el cliente. */
const cuadro = (partidos) =>
  Array.isArray(partidos) ? partidos.map((p) => ({ pistaId: p?.pistaId, inicio: p?.inicio, fin: p?.fin })) : partidos;

/**
 * El torneo que pide el admin, sin guardar: del club del admin y `pendiente`. Lo guarda la saga del `POST`
 * ([torneoSaga](./torneoSaga.js)). Decisiones en docs/partidos/README.md §2 (27 dic) y «Torneos».
 */
function nuevo(datos, usuario) {
  if (!usuario.clubId) throw prohibido('Tu cuenta todavía no tiene un club');
  return new Torneo({ ...elegir(datos, CAMPOS_AL_CREAR), partidos: cuadro(datos?.partidos), clubId: usuario.clubId });
}

async function listar({ limit, offset }) {
  const [items, total] = await Promise.all([
    Torneo.find().sort({ creadoEn: -1, _id: -1 }).skip(offset).limit(limit),
    Torneo.countDocuments(),
  ]);
  return { items, total };
}

async function obtener(id) {
  const torneo = await Torneo.findById(id);
  if (!torneo) throw new AppError(404, 'NOT_FOUND', 'El torneo no existe');
  return torneo;
}

/** El torneo, si quien llama es el admin de su club (403 si no). */
async function obtenerParaGestionar(id, usuario) {
  const torneo = await obtener(id);
  if (!esAdminDelClub(torneo.clubId, usuario)) throw prohibido('Solo el club del torneo puede gestionarlo');
  return torneo;
}

/** PUT /torneos/{id}: reemplaza los campos editables; si falta alguno, 400 (como al crear). Un rechazado → 409. */
async function reemplazar(id, datos, usuario) {
  const torneo = await obtenerParaGestionar(id, usuario);
  if (torneo.estado === 'rechazado') {
    throw new AppError(409, 'INVALID_STATE', 'El torneo está rechazado: ya no se puede modificar');
  }
  CAMPOS_EDITABLES.forEach((campo) => torneo.set(campo, datos?.[campo]));
  return torneo.save();
}

/** Libera las reservas que creó la saga. 404 cuenta como hecho (lo resuelve el cliente); si Reservas falla, 503. */
async function liberarReservas(torneo, ctx) {
  for (const { reservaId } of torneo.partidos) {
    if (reservaId) await reservas.borrar(reservaId, ctx);
  }
}

/**
 * DELETE /torneos/{id}: libera las reservas y borra sus partidos y el torneo. Si un partido ya se ha jugado → 409,
 * porque su resultado cuenta en el ELO. El cupo de torneosMes no se devuelve (infra/pricing).
 */
async function borrar(id, usuario, ctx) {
  const torneo = await obtenerParaGestionar(id, usuario);
  if (await Partido.exists({ torneoId: torneo.id, estado: 'jugado' })) {
    throw new AppError(409, 'INVALID_STATE', 'El torneo tiene partidos jugados: su resultado ya cuenta en el ranking');
  }
  await liberarReservas(torneo, ctx);
  await Partido.deleteMany({ torneoId: torneo.id });
  await torneo.deleteOne();
}

module.exports = { nuevo, listar, obtener, reemplazar, borrar };
