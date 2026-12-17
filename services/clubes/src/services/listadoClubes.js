// Listado de clubes (A6): GET /clubes con ?cerca=, ?q= y paginación, cacheado (cache/clubes.js).
// Decisiones en docs/clubes/README.md (filas del 2026-12-17).
const Club = require('../models/Club');
const clubesService = require('./clubes');
const pistasService = require('./pistas');
const { cachedListado, cachedPlan } = require('../cache/clubes');

// Orden sin ?cerca=: «Club 2» antes que «Club 10», sin distinguir mayúsculas ni acentos.
const POR_NOMBRE = { locale: 'es', numericOrdering: true };
const METROS_POR_KM = 1000;

// ?q= sin distinguir mayúsculas ni acentos: cada letra de la búsqueda (ya sin acentos) admite sus
// variantes acentuadas. El resto de caracteres se escapan: «.*» busca un punto y un asterisco.
const VARIANTES = { a: 'aáàâä', e: 'eéèêë', i: 'iíìîï', o: 'oóòôö', u: 'uúùûü', n: 'nñ', c: 'cç' };
const COMBINING_MARKS = /[\u0300-\u036f]/g;
const escapeRegExp = (char) => char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function letterPattern(char) {
  const variantes = VARIANTES[char];
  return variantes ? `[${variantes}${variantes.toUpperCase()}]` : escapeRegExp(char);
}

function searchRegExp(q) {
  const letters = [...q.normalize('NFD').replace(COMBINING_MARKS, '').toLowerCase()];
  return new RegExp(letters.map(letterPattern).join(''), 'i');
}

function filterOf(q) {
  if (!q) return {};
  const regExp = searchRegExp(q);
  return { $or: [{ nombre: regExp }, { direccion: regExp }] };
}

// Plan de un club con la caché de 60 s; no se guarda si SPACE no respondió.
const planOf = (clubId, options) =>
  cachedPlan(clubId, () => clubesService.fetchPlan(clubId, options), clubesService.isCompletePlan);

async function withPlans(entries, options) {
  const plans = await Promise.all(entries.map(({ club }) => planOf(club.id, options)));
  return entries.map((entry, i) => ({ ...entry, plan: plans[i] }));
}

const allComplete = (entries) => entries.every(({ plan }) => clubesService.isCompletePlan(plan));

// Sin ?cerca=: ordena y pagina Mongo, y solo se pregunta a SPACE por los clubes de la página.
async function byName(filter, { limit, offset }, options) {
  const [clubs, total] = await Promise.all([
    Club.find(filter).collation(POR_NOMBRE).sort({ nombre: 1, _id: 1 }).skip(offset).limit(limit),
    Club.countDocuments(filter),
  ]);
  const page = await withPlans(clubs.map((club) => ({ club })), options);
  return { page, total, complete: allComplete(page) };
}

const roundKm = (metros) => Math.round((metros / METROS_POR_KM) * 100) / 100;

function nearEntry({ distanciaM, ...fields }) {
  return { club: Club.hydrate(fields), distanciaKm: roundKm(distanciaM) };
}

// $geoNear devuelve los clubes por distancia; necesita el índice 2dsphere, que Club.init() espera a que exista.
// Los empates (clubes en el mismo sitio) van por id, para que todas las páginas usen el mismo orden.
async function nearest(cerca, filter) {
  await Club.init();
  const near = { type: 'Point', coordinates: [cerca.lng, cerca.lat] };
  const docs = await Club.aggregate([
    { $geoNear: { near, key: 'ubicacion', distanceField: 'distanciaM', spherical: true, query: filter } },
    { $sort: { distanciaM: 1, _id: 1 } },
  ]);
  return docs.map(nearEntry);
}

// Destacados primero; sort es estable, así que cada grupo sigue por distancia.
const destacadosPrimero = (a, b) => Number(b.plan.destacado === true) - Number(a.plan.destacado === true);

// Con ?cerca=: el destacado vale para todo el listado, así que hace falta el plan de todos los clubes
// que cumplen el filtro antes de paginar (decisión del 2026-12-17).
async function byDistance(filter, cerca, { limit, offset }, options) {
  const ranked = (await withPlans(await nearest(cerca, filter), options)).sort(destacadosPrimero);
  return { page: ranked.slice(offset, offset + limit), total: ranked.length, complete: allComplete(ranked) };
}

async function toResponses(page) {
  const resumen = await pistasService.resumenPistas(page.map(({ club }) => club.id));
  return page.map(({ club, plan, distanciaKm }) => {
    const response = clubesService.shape(club, plan, resumen[club.id]);
    return distanciaKm === undefined ? response : { ...response, distanciaKm };
  });
}

async function compute({ cerca, q }, page, options) {
  const filter = filterOf(q);
  const { page: entries, total, complete } = cerca
    ? await byDistance(filter, cerca, page, options)
    : await byName(filter, page, options);
  return { clubes: await toResponses(entries), total, complete };
}

// { clubes, total }: la página de clubes tal como sale por la API y el total para X-Total-Count.
async function list(query, page, options = {}) {
  const key = JSON.stringify({ cerca: query.cerca, q: query.q, ...page });
  const { clubes, total } = await cachedListado(key, () => compute(query, page, options), ({ complete }) => complete);
  return { clubes, total };
}

module.exports = { list };
