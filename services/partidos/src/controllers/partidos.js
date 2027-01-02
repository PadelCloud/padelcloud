const partidos = require('../services/partidos');
const { reemplazar: reemplazarPartido } = require('../services/partidoReemplazo');
const partidoJugadores = require('../services/partidoJugadores');
const { conDatosJugadores } = require('../services/datosJugadores');
const AppError = require('../errors/AppError');
const { contextFrom } = require('../clients/http');
const { paginacion, enviarPagina } = require('./paginacion');
const { filtrosPartidos } = require('./filtrosPartidos');

const BASE = '/api/v1/partidos';

/** Responde un partido con los datos de sus jugadores. */
async function enviarPartido(res, partido) {
  const [cuerpo] = await conDatosJugadores([partido]);
  res.json(cuerpo);
}

async function abrir(req, res) {
  const { reservaId, nivelObjetivo } = req.body ?? {};
  const partido = await partidos.abrir({ reservaId, nivelObjetivo }, req.user, contextFrom(req));
  await enviarPartido(res.status(201).location(`${BASE}/${partido.id}`), partido);
}

async function listar(req, res) {
  const consulta = { ...paginacion(req.query), ...filtrosPartidos(req.query) };
  const { items, total } = await partidos.listar(consulta, contextFrom(req));
  enviarPagina(res, { items: await conDatosJugadores(items), total });
}

async function obtener(req, res) {
  await enviarPartido(res, await partidos.obtener(req.params.id));
}

async function reemplazar(req, res) {
  await enviarPartido(res, await reemplazarPartido(req.params.id, req.body, req.user, contextFrom(req)));
}

async function borrar(req, res) {
  await partidos.borrar(req.params.id, req.user, contextFrom(req));
  res.status(204).end();
}

/** Cada uno se une a sí mismo: el `jugadorId` del cuerpo es opcional, pero no puede ser el de otro. */
async function unirse(req, res) {
  const { id: jugadorId } = req.user;
  const pedido = req.body?.jugadorId ?? jugadorId;
  if (typeof pedido !== 'string') {
    throw new AppError(400, 'VALIDATION_ERROR', 'Los datos no son válidos', [
      { field: 'jugadorId', message: 'Debe ser el id de un jugador' },
    ]);
  }
  if (pedido.toLowerCase() !== jugadorId) {
    throw new AppError(403, 'FORBIDDEN', 'Solo puedes unirte tú a un partido');
  }
  const partido = await partidoJugadores.unirse(req.params.id, req.user, contextFrom(req));
  await enviarPartido(res.status(201).location(`${BASE}/${partido.id}/jugadores/${jugadorId}`), partido);
}

async function salir(req, res) {
  await partidoJugadores.salir(req.params.id, req.params.jugadorId, req.user, contextFrom(req));
  res.status(204).end();
}

module.exports = { abrir, listar, obtener, reemplazar, borrar, unirse, salir };
