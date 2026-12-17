// Cliente de almacenamiento de Clubes (B8): fotos del club en Cloudflare R2, con su API compatible con
// S3 (en local vale MinIO). El navegador sube el fichero con la URL prefirmada que da createUploadUrl;
// el fichero no pasa por nuestro backend. Bucket, token y CORS: docs/clubes/R2.md.
const CircuitBreaker = require('opossum');
const { S3Client, PutObjectCommand, DeleteObjectCommand, ListObjectsV2Command, DeleteObjectsCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const AppError = require('../errors/AppError');
const { getConfig } = require('../config');

// Lo justo para que el admin elija el fichero y empiece a subirlo.
const UPLOAD_URL_TTL_S = 300;
const TIMEOUT_MS = 3000;
// DeleteObjects admite como mucho 1000 claves por llamada.
const MAX_DELETE_BATCH = 1000;

let client;

// Se crea con la primera llamada, para que la configuración se lea en el arranque (getConfig) y no al
// cargar el módulo. Sin checksum por defecto: el SDK firmaría el CRC32 de un cuerpo vacío y R2
// rechazaría la subida del navegador. El bucket va en la ruta y no en el subdominio: MinIO no admite
// subdominios y R2 acepta las dos formas.
function s3() {
  const { endpoint, region, accessKeyId, secretAccessKey } = getConfig().storage;
  client ??= new S3Client({
    endpoint,
    region,
    forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey },
    requestChecksumCalculation: 'WHEN_REQUIRED',
    // Sin reintentos: con uno más, un R2 lento tardaría 6 s y el gateway corta a los 3 s
    maxAttempts: 1,
    requestHandler: { connectionTimeout: TIMEOUT_MS, requestTimeout: TIMEOUT_MS },
  });
  return client;
}

const bucket = () => getConfig().storage.bucket;

// Caído es no responder o dar un 5xx. Un 4xx es un fallo nuestro (credenciales, bucket mal escrito,
// permisos del token): no abre el breaker, porque reintentar no lo arregla.
const httpStatus = (err) => err.$metadata?.httpStatusCode;
const isDown = (err) => !httpStatus(err) || httpStatus(err) >= 500;

const send = (command) => s3().send(command);

// Con 5 llamadas en la ventana y la mitad fallidas, se abre 30 s: en ese tiempo no se llama a R2.
const breaker = new CircuitBreaker(send, {
  timeout: false, // el timeout lo pone el requestHandler del SDK
  volumeThreshold: 5,
  errorThresholdPercentage: 50,
  resetTimeout: 30_000,
  errorFilter: (err) => !isDown(err),
});
breaker.on('open', () => console.error('R2: circuit breaker abierto, no se llama durante 30 s'));
breaker.on('close', () => console.info('R2: circuit breaker cerrado, vuelve a responder'));

const unavailable = () =>
  new AppError(503, 'SERVICE_UNAVAILABLE', 'El almacenamiento de fotos no responde, inténtalo más tarde', [
    { field: 'dependency', message: 'r2' },
  ]);

async function call(command, requestId) {
  try {
    return await breaker.fire(command);
  } catch (err) {
    const what = `${command.constructor.name} → ${err.name}: ${err.message}`;
    if (isDown(err)) {
      if (err.code !== 'EOPENBREAKER') console.error(`[${requestId ?? '-'}] R2 no disponible: ${what}`);
      throw unavailable();
    }
    // Fallo de integración, no del usuario: 500 y el detalle solo en el log.
    console.error(`[${requestId ?? '-'}] R2: ${what}`);
    throw new AppError(500, 'INTERNAL_ERROR', 'Error interno del servidor');
  }
}

// Dirección pública del objeto: S3_PUBLIC_URL es el dominio público del bucket (en R2, el r2.dev).
const publicUrl = (key) => `${getConfig().storage.publicUrl}/${key}`;

const clubPrefix = (clubId) => `clubes/${clubId}/`;

// La firma incluye el tipo y el tamaño: R2 rechaza un PUT con otro Content-Type u otro Content-Length.
// Firmar no llama a R2, así que no pasa por el breaker.
async function createUploadUrl({ key, contentType, size }) {
  const command = new PutObjectCommand({ Bucket: bucket(), Key: key, ContentType: contentType, ContentLength: size });
  const signableHeaders = new Set(['content-type', 'content-length']);
  return getSignedUrl(s3(), command, { expiresIn: UPLOAD_URL_TTL_S, signableHeaders });
}

// R2 responde 204 aunque el objeto no exista (p. ej. el navegador nunca llegó a subirlo).
async function deleteObject(key, { requestId } = {}) {
  await call(new DeleteObjectCommand({ Bucket: bucket(), Key: key }), requestId);
}

async function listKeys(prefix, continuationToken, requestId) {
  const command = new ListObjectsV2Command({ Bucket: bucket(), Prefix: prefix, ContinuationToken: continuationToken });
  const page = await call(command, requestId);
  return { keys: (page.Contents ?? []).map(({ Key }) => Key), next: page.IsTruncated ? page.NextContinuationToken : undefined };
}

async function deleteKeys(keys, requestId) {
  const command = new DeleteObjectsCommand({ Bucket: bucket(), Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true } });
  const { Errors = [] } = await call(command, requestId);
  if (Errors.length) {
    console.error(`[${requestId ?? '-'}] R2: no se pudieron borrar ${Errors.map((e) => `${e.Key} (${e.Code})`).join(', ')}`);
    throw new AppError(500, 'INTERNAL_ERROR', 'Error interno del servidor');
  }
}

// Baja del club (A7): todo lo que hay bajo clubes/{clubId}/, también lo que no llegó a club.fotos.
// Se puede repetir: lo ya borrado ya no aparece en el listado.
async function deleteAllFromClub(clubId, { requestId } = {}) {
  let token;
  do {
    const { keys, next } = await listKeys(clubPrefix(clubId), token, requestId);
    for (let i = 0; i < keys.length; i += MAX_DELETE_BATCH) await deleteKeys(keys.slice(i, i + MAX_DELETE_BATCH), requestId);
    token = next;
  } while (token);
}

module.exports = { createUploadUrl, deleteObject, deleteAllFromClub, publicUrl, clubPrefix, UPLOAD_URL_TTL_S };
