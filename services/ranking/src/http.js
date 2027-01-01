const { randomUUID } = require('node:crypto');
const { AppError, validationError, toAppError } = require('./errors');

const lowercaseKeys = (headers = {}) =>
  Object.fromEntries(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value]));

/** Cuerpo en texto: la Function URL lo manda en base64 si no lo reconoce como texto. */
function rawBody({ body, isBase64Encoded }) {
  if (!body) return '';
  return isBase64Encoded ? Buffer.from(body, 'base64').toString('utf8') : body;
}

/** Petición a partir de un evento de Function URL (payload 2.0). La ruta se normaliza sin barra final. */
function parseRequest(event) {
  const headers = lowercaseKeys(event.headers);
  return {
    method: event.requestContext?.http?.method,
    path: (event.rawPath || '/').replace(/(.)\/+$/, '$1'),
    // De la query sin procesar: en `queryStringParameters` la Function URL junta los repetidos con comas.
    query: Object.fromEntries(new URLSearchParams(event.rawQueryString)),
    headers,
    requestId: headers['x-request-id'] || event.requestContext?.requestId || randomUUID(),
    body: rawBody(event),
  };
}

/** Cuerpo JSON de la petición; si no es JSON válido → 400. */
function readJson(req) {
  try {
    return JSON.parse(req.body);
  } catch {
    throw validationError([{ field: 'body', message: 'No es JSON válido' }]);
  }
}

function json(status, body, requestId, headers = {}) {
  return {
    statusCode: status,
    headers: { 'content-type': 'application/json', 'x-request-id': requestId, ...headers },
    body: JSON.stringify(body),
  };
}

/** Respuesta de error con el formato de comunicacion.md §4. Nunca devuelve trazas ni mensajes internos. */
function errorResponse(err, requestId) {
  let appError = toAppError(err);
  if (!appError) {
    console.error(`[${requestId}] Error no previsto:`, err);
    appError = new AppError(500, 'INTERNAL_ERROR', 'Error interno del servidor');
  } else if (appError.status >= 500) {
    console.error(`[${requestId}] ${appError.code}: ${appError.message}`, appError.cause?.message ?? '');
  }
  const { status, code, message, details } = appError;
  return json(status, { error: code, message, ...(details && { details }), requestId }, requestId);
}

module.exports = { parseRequest, readJson, json, errorResponse };
