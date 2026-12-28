const partidos = require('../services/partidos');
const { reemplazar: reemplazarPartido } = require('../services/partidoReemplazo');
const { contextFrom } = require('../clients/http');
const { paginacion, enviarPagina } = require('./paginacion');

const BASE = '/api/v1/partidos';

async function abrir(req, res) {
  const { reservaId, nivelObjetivo } = req.body ?? {};
  const partido = await partidos.abrir({ reservaId, nivelObjetivo }, req.user, contextFrom(req));
  res.status(201).location(`${BASE}/${partido.id}`).json(partido);
}

async function listar(req, res) {
  enviarPagina(res, await partidos.listar(paginacion(req.query)));
}

async function obtener(req, res) {
  res.json(await partidos.obtener(req.params.id));
}

async function reemplazar(req, res) {
  res.json(await reemplazarPartido(req.params.id, req.body, req.user, contextFrom(req)));
}

async function borrar(req, res) {
  await partidos.borrar(req.params.id, req.user, contextFrom(req));
  res.status(204).end();
}

module.exports = { abrir, listar, obtener, reemplazar, borrar };
