const torneos = require('../services/torneos');
const torneoSaga = require('../services/torneoSaga');
const { contextFrom } = require('../clients/http');
const { paginacion, enviarPagina } = require('./paginacion');

const BASE = '/api/v1/torneos';

/** Responde con el estado final de la saga: `confirmado` o `rechazado` (comunicacion.md §10). */
async function crear(req, res) {
  const torneo = await torneoSaga.crear(req.body, req.user, contextFrom(req));
  res.status(201).location(`${BASE}/${torneo.id}`).json(torneo);
}

async function listar(req, res) {
  enviarPagina(res, await torneos.listar(paginacion(req.query)));
}

async function obtener(req, res) {
  res.json(await torneos.obtener(req.params.id));
}

async function reemplazar(req, res) {
  res.json(await torneos.reemplazar(req.params.id, req.body, req.user));
}

async function borrar(req, res) {
  await torneos.borrar(req.params.id, req.user, contextFrom(req));
  res.status(204).end();
}

module.exports = { crear, listar, obtener, reemplazar, borrar };
