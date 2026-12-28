// Copia local de las pistas de Clubes. Los eventos pueden llegar desordenados: solo se aplica
// el que es posterior a lo guardado (`actualizadoEn`).
const { PistaMV } = require('../models/PistaMV');
const clubes = require('../clients/clubes');

const DUPLICATE_KEY = 11000;

// El filtro no encuentra una pista con datos más nuevos; el upsert intenta entonces insertarla
// y choca con el índice único. Se repite sin upsert por si el choque ha sido con otra
// inserción a la vez, y en ese caso gana la más reciente.
async function aplicar(pistaId, datos, actualizadoEn) {
  const filtro = { pistaId, actualizadoEn: { $lte: actualizadoEn } };
  const cambios = { $set: { ...datos, actualizadoEn } };
  try {
    await PistaMV.updateOne(filtro, cambios, { upsert: true, runValidators: true });
  } catch (err) {
    if (err.code !== DUPLICATE_KEY) throw err;
    await PistaMV.updateOne(filtro, cambios, { runValidators: true });
  }
}

// updateOne no detecta los campos obligatorios que faltan: se validan antes de guardar.
async function guardar({ pistaId, clubId, nombre, exterior, precioHora, geo, horario }, fecha) {
  const datos = { clubId, nombre, exterior, precioHora, geo, horario, eliminada: false };
  const actualizadoEn = new Date(fecha);
  await new PistaMV({ pistaId, ...datos, actualizadoEn }).validate();
  await aplicar(pistaId, datos, actualizadoEn);
}

// `exterior` es obligatorio en el modelo y aquí puede no haber pista previa.
async function marcarEliminada({ pistaId, clubId }, fecha) {
  const previa = await PistaMV.findOne({ pistaId }).lean();
  await aplicar(pistaId, { clubId, exterior: previa?.exterior ?? false, eliminada: true }, new Date(fecha));
}

// La pista, o null si no existe o está eliminada. Si falta en la vista (arranque en vacío o
// evento perdido) se pide a Clubes y se guarda.
async function obtener(clubId, pistaId) {
  const guardada = await PistaMV.findOne({ pistaId }).lean();
  if (guardada) return guardada.eliminada ? null : guardada;

  const pedidaEn = new Date(); // antes de pedirla: un evento posterior tiene que ganar
  const pista = await clubes.obtenerPista(clubId, pistaId);
  if (!pista) return null;
  await guardar({ ...pista, pistaId, clubId }, pedidaEn);
  return PistaMV.findOne({ pistaId, eliminada: false }).lean();
}

module.exports = { guardar, marcarEliminada, obtener };
