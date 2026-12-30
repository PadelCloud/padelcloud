// Lógica de negocio de reservas, sin Express (no recibe req ni res) y SIN permisos: quién
// puede hacer cada cosa lo comprueban los middlewares de las rutas (src/policies). Así la
// usan igual los controladores, el job de lluvia y los consumidores de eventos.
// Los errores esperados se lanzan como AppError (src/errors/AppError.js).
const { Reserva, ESTADOS, MAX_JUGADORES } = require('../models/Reserva');
const { AppError } = require('../errors/AppError');
const { juegaEn, ROL_ADMIN } = require('../policies/reservas');
const { publicar } = require('../events/publisher');
const cancelaciones = require('./cancelaciones');
const pistasMV = require('./pistasMV');
const { estaAbierto, precioDe } = require('./horario');
const { llamarA } = require('../errors/dependencias');
const { conConsumo } = require('./plan');
const { limites, cambiaLaHora } = require('../policies/plan');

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

// Si fin no es posterior a inicio lo rechaza el modelo, con su mensaje.
function comprobarHorario({ horario }, { inicio, fin }) {
  if (fin > inicio && !estaAbierto(horario, inicio, fin)) {
    throw new AppError(400, 'VALIDATION_ERROR', 'La reserva no es válida', [
      { field: 'inicio', message: 'El club está cerrado a esa hora' },
    ]);
  }
}

// Para cambiar la hora de una reserva: su pista, de PistaMV o de Clubes.
async function pistaDe(reserva) {
  const pista = await llamarA('clubes', () => pistasMV.obtener(String(reserva.clubId), String(reserva.pistaId)));
  if (!pista) throw new AppError(409, 'INVALID_STATE', 'La pista de la reserva ya no existe');
  return pista;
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

// Para entrar en una reserva: que no esté ya dentro y que quede sitio.
function comprobarHueco(reserva, jugadorId) {
  if (reserva.jugadores.some((id) => String(id) === jugadorId)) {
    throw new AppError(409, 'CONFLICT', 'El jugador ya está en la reserva');
  }
  if (reserva.jugadores.length >= MAX_JUGADORES) {
    throw new AppError(409, 'CONFLICT', 'La reserva ya tiene 4 jugadores');
  }
}

// Un jugador no puede estar en dos reservas confirmadas que se solapen. Se comprueba al
// crear, al cambiar la hora y al añadir a alguien. `excluir`: la propia reserva.
async function comprobarJugadoresLibres(jugadores, { inicio, fin }, excluir) {
  if (jugadores.length === 0) return;
  const ocupado = await Reserva.exists({
    jugadores: { $in: jugadores },
    ...solapadas(inicio, fin),
    ...(excluir && { _id: { $ne: excluir } }),
  });
  if (!ocupado) return;
  const message = jugadores.length === 1
    ? 'El jugador ya tiene otra reserva a esa hora'
    : 'Alguno de los jugadores ya tiene otra reserva a esa hora';
  throw new AppError(409, 'CONFLICT', message);
}

function comprobarQuePuedeEntrar(reserva, jugadorId) {
  comprobarModificable(reserva);
  comprobarHueco(reserva, jugadorId);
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

const datosDeCreada = (r) => ({
  reservaId: String(r._id),
  pistaId: String(r.pistaId),
  clubId: String(r.clubId),
  jugadores: r.jugadores.map(String),
  inicio: r.inicio.toISOString(),
  fin: r.fin.toISOString(),
});

// ---------- Casos de uso ----------
// `pista`: la de PistaMV que ha cargado el middleware cargarPista (precio y horario). La
// antelación del plan la comprueba la ruta; reservasMes se consume al final, al guardar.
async function crear(datos, user, pista) {
  comprobarInicioFuturo(datos.inicio);
  comprobarHorario(pista, datos);
  const jugadores = jugadoresDe(user, datos.jugadores);
  const precio = precioDe(pista.precioHora, datos.inicio, datos.fin);
  const nueva = new Reserva({ ...datos, jugadorId: user.id, jugadores, precio });
  // Las reglas del modelo (fin > inicio, 0–4 jugadores…) antes que los solapes y el consumo:
  // una reserva que no es válida da 400 sin llamar a SPACE.
  await nueva.validate();
  await comprobarPistaLibre(datos);
  await comprobarJugadoresLibres(jugadores, datos);

  const reserva = await conConsumo(String(pista.clubId), limites.reservasMes, () => nueva.save());
  // Sin esperar: la reserva ya está guardada y el publicador nunca lanza.
  publicar('reserva.creada', datosDeCreada(reserva));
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
// (estado "cancelada"). No se borra. Al cancelar se avisa con reserva.cancelada (motivo
// "usuario" y canceladaPor = quien la cancela).
async function actualizar(reserva, { inicio, fin, estado, abierta }, user) {
  comprobarModificable(reserva);
  if (estado === ESTADOS.CONFIRMADA && cambiaLaHora(reserva, { inicio, fin })) {
    comprobarInicioFuturo(inicio);
    const pista = await pistaDe(reserva);
    comprobarHorario(pista, { inicio, fin });
    await comprobarPistaLibre({ pistaId: reserva.pistaId, inicio, fin }, reserva._id);
    await comprobarJugadoresLibres(reserva.jugadores.map(String), { inicio, fin }, reserva._id);
    reserva.precio = precioDe(pista.precioHora, inicio, fin);
  }
  const cancela = estado === ESTADOS.CANCELADA;
  reserva.set({ inicio, fin, estado, abierta, ...(cancela && { avisoPendiente: cancelaciones.MOTIVOS.USUARIO, canceladaPor: user.id }) });
  await reserva.save();
  if (cancela) cancelaciones.avisarCancelacionDelUsuario(reserva);
  return reserva;
}

// POST /reservas/:id/jugadores. Se añade con una actualización condicionada (sigue
// confirmada, sin empezar, con hueco y sin él), para no pasarse de 4 ni repetirlo si llegan
// dos altas a la vez. Si la condición falla, se vuelve a leer para dar el error concreto.
async function anadirJugador(reserva, jugadorId) {
  comprobarQuePuedeEntrar(reserva, jugadorId);
  await comprobarJugadoresLibres([jugadorId], reserva, reserva._id);

  const actualizada = await Reserva.findOneAndUpdate(
    {
      _id: reserva._id,
      estado: ESTADOS.CONFIRMADA,
      inicio: { $gt: new Date() },
      jugadores: { $ne: jugadorId, $not: { $size: MAX_JUGADORES } },
    },
    { $push: { jugadores: jugadorId } },
    { returnDocument: 'after', runValidators: true },
  );
  if (actualizada) return actualizada;

  const actual = await Reserva.findById(reserva._id);
  if (!actual) throw new AppError(404, 'NOT_FOUND', 'La reserva no existe');
  comprobarQuePuedeEntrar(actual, jugadorId);
  throw new AppError(409, 'CONFLICT', 'La reserva ha cambiado mientras se añadía el jugador; vuelve a intentarlo');
}

// DELETE /reservas/:id/jugadores/:jugadorId. El creador no puede salirse de su reserva: si
// no va a jugar, la cancela. Se quita con $pull, que no pisa altas o bajas simultáneas.
async function quitarJugador(reserva, jugadorId) {
  if (!reserva.jugadores.some((id) => String(id) === jugadorId)) {
    throw new AppError(404, 'NOT_FOUND', 'El jugador no está en la reserva');
  }
  if (String(reserva.jugadorId) === jugadorId) {
    throw new AppError(409, 'CONFLICT', 'Quien creó la reserva no puede salirse: si no va a jugar, que la cancele');
  }
  // La condición va en el filtro: modifiedCount no sirve, porque los timestamps actualizan
  // siempre actualizadoEn. Si otra baja se ha adelantado, ya no coincide → 404.
  const { matchedCount } = await Reserva.updateOne({ _id: reserva._id, jugadores: jugadorId }, { $pull: { jugadores: jugadorId } });
  if (matchedCount === 0) throw new AppError(404, 'NOT_FOUND', 'El jugador no está en la reserva');
}

// Borra de verdad (un GET posterior da 404). Lo usa, p. ej., la saga de torneos de P4.
async function eliminar(reserva) {
  await reserva.deleteOne();
  cancelaciones.avisarEliminada(reserva);
}

module.exports = { crear, listar, ocupacion, actualizar, anadirJugador, quitarJugador, eliminar };
