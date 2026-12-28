// Lógica de negocio de reservas, sin Express (no recibe req ni res) y SIN permisos: quién
// puede hacer cada cosa lo comprueban los middlewares de las rutas (src/policies). Así la
// usan igual los controladores, el job de lluvia y los consumidores de eventos.
// Los errores esperados se lanzan como AppError (src/errors/AppError.js).
const { Reserva, ESTADOS } = require('../models/Reserva');
const { AppError } = require('../errors/AppError');
const { juegaEn, ROL_ADMIN } = require('../policies/reservas');

// ---------- Reglas ----------
// El creador juega la reserva: si es un jugador y no se ha incluido, se añade.
// Un admin_club reserva para otros (p. ej. partidos de un torneo) y no se añade.
function jugadoresDe(user, jugadores) {
  if (user.rol === ROL_ADMIN || jugadores.includes(user.id)) return jugadores;
  return [user.id, ...jugadores];
}

function comprobarInicioFuturo(inicio) {
  if (inicio <= new Date()) {
    throw new AppError(400, 'VALIDATION_ERROR', 'La reserva no es válida', [
      { field: 'inicio', message: 'Debe ser una fecha futura' },
    ]);
  }
}

// Reservas confirmadas que se solapan con [inicio, fin): empiezan antes de que acabe
// esta y acaban después de que empiece. Las canceladas no ocupan la pista.
const solapadas = (inicio, fin) => ({ estado: ESTADOS.CONFIRMADA, inicio: { $lt: fin }, fin: { $gt: inicio } });

// `excluir`: la propia reserva, cuando se le cambia la hora con PUT.
async function comprobarPistaLibre({ pistaId, inicio, fin }, excluir) {
  const ocupada = await Reserva.exists({ pistaId, ...solapadas(inicio, fin), ...(excluir && { _id: { $ne: excluir } }) });
  if (ocupada) throw new AppError(409, 'PISTA_OCUPADA', 'La pista ya está reservada en ese horario');
}

// Solo se modifica una reserva confirmada que aún no ha empezado.
function comprobarModificable(reserva) {
  if (reserva.estado !== ESTADOS.CONFIRMADA) {
    throw new AppError(409, 'INVALID_STATE', 'La reserva ya está cancelada');
  }
  if (reserva.inicio <= new Date()) {
    throw new AppError(409, 'INVALID_STATE', 'La reserva ya ha empezado');
  }
}

// Un jugador ve las reservas en las que juega (aunque mande ?jugador=, se ignora); un
// admin, las de su club, y puede filtrar por jugador. Un admin sin club no tiene ninguna.
function filtroDeVisibilidad({ jugador }, user) {
  if (user.rol !== ROL_ADMIN) return { jugadores: user.id };
  if (!user.clubId) return null;
  return { clubId: user.clubId, ...(jugador && { jugadores: jugador }) };
}

// fecha "AAAA-MM-DD": reservas que empiezan ese día (UTC).
function filtroDeFecha(fecha) {
  if (!fecha) return {};
  const desde = new Date(`${fecha}T00:00:00Z`);
  return { inicio: { $gte: desde, $lt: new Date(desde.getTime() + 86_400_000) } };
}

// ---------- Casos de uso ----------
async function crear(datos, user) {
  comprobarInicioFuturo(datos.inicio);
  // TODO: datos de la pista (PistaMV / Clubes) para validar clubId y calcular el precio.
  // TODO: límites del plan del club en SPACE (reservas al mes y antelación).
  await comprobarPistaLibre(datos);

  const reserva = await Reserva.create({
    ...datos,
    jugadorId: user.id,
    jugadores: jugadoresDe(user, datos.jugadores),
  });
  // TODO: publicar reserva.creada.
  return reserva;
}

async function listar({ limit, offset, ...filtros }, user) {
  const visibles = filtroDeVisibilidad(filtros, user);
  if (!visibles) return { items: [], total: 0 };

  const query = { ...visibles, ...(filtros.pistaId && { pistaId: filtros.pistaId }), ...filtroDeFecha(filtros.fecha) };
  const [items, total] = await Promise.all([
    Reserva.find(query).sort({ inicio: 1 }).skip(offset).limit(limit),
    Reserva.countDocuments(query),
  ]);
  return { items, total };
}

// Horas ocupadas de las pistas de un club, sin datos de quién juega: solo si es tuya.
async function ocupacion({ clubId, desde, hasta }, user) {
  const reservas = await Reserva.find({ clubId, ...solapadas(desde, hasta) })
    .select('pistaId inicio fin jugadores')
    .sort({ inicio: 1 });
  return reservas.map((r) => ({ pistaId: String(r.pistaId), inicio: r.inicio, fin: r.fin, tuya: juegaEn(user, r) }));
}

// PUT: cambiar la hora (sigue confirmada), abrirla o cerrarla a otros jugadores, o cancelar
// (estado "cancelada"). No se borra.
async function actualizar(reserva, { inicio, fin, estado, abierta }) {
  comprobarModificable(reserva);
  if (estado === ESTADOS.CONFIRMADA) {
    comprobarInicioFuturo(inicio);
    await comprobarPistaLibre({ pistaId: reserva.pistaId, inicio, fin }, reserva._id);
  }
  reserva.set({ inicio, fin, estado, abierta });
  await reserva.save();
  // TODO: si se ha cancelado, publicar reserva.cancelada con motivo "usuario".
  return reserva;
}

// Borra de verdad (un GET posterior da 404). Lo usa, p. ej., la saga de torneos de P4.
async function eliminar(reserva) {
  await reserva.deleteOne();
  // TODO: publicar reserva.cancelada con motivo "eliminada".
}

module.exports = { crear, listar, ocupacion, actualizar, eliminar };
