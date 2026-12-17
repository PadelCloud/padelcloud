// Cliente de R2 (B8). La URL prefirmada se firma de verdad (no llama a R2); el resto, con send() simulado.
const BUCKET = process.env.S3_BUCKET;
const ENDPOINT = process.env.S3_ENDPOINT;
const PUBLIC = process.env.S3_PUBLIC_URL;
const CLUB = '65a000000000000000000002';
const KEY = `clubes/${CLUB}/6751a0c2e4b0a1b2c3d4e700.jpg`;

let s3;
let sendMock;

// Cada test parte de un módulo nuevo: el estado del circuit breaker no pasa de un test a otro.
beforeEach(() => {
  jest.resetModules();
  const { S3Client } = require('@aws-sdk/client-s3');
  sendMock = jest.spyOn(S3Client.prototype, 'send');
  s3 = require('../../src/clients/s3');
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

// Error como los del SDK: con el código HTTP en $metadata, o sin él si no hubo respuesta.
function sdkError(name, status) {
  const err = new Error(name);
  err.name = name;
  if (status) err.$metadata = { httpStatusCode: status };
  return err;
}

const commandOf = (call) => ({ name: sendMock.mock.calls[call][0].constructor.name, input: sendMock.mock.calls[call][0].input });

const expectAppError = async (promise, status, code) => {
  const err = await promise.catch((e) => e);
  expect(err).toMatchObject({ name: 'AppError', status, code });
  return err;
};

describe('createUploadUrl', () => {
  test('firma un PUT al objeto, con el bucket en la ruta del endpoint, el tipo y el tamaño, válido 5 minutos y sin llamar a R2', async () => {
    const url = new URL(await s3.createUploadUrl({ key: KEY, contentType: 'image/jpeg', size: 12345 }));

    expect(`${url.origin}${url.pathname}`).toBe(`${ENDPOINT}/${BUCKET}/${KEY}`);
    expect(url.searchParams.get('X-Amz-Expires')).toBe('300');
    expect(url.searchParams.get('X-Amz-SignedHeaders').split(';')).toEqual(['content-length', 'content-type', 'host']);
    expect(url.searchParams.get('x-id')).toBe('PutObject');
    expect(sendMock).not.toHaveBeenCalled();
  });

  // Con el checksum por defecto, el SDK firmaría el CRC32 de un cuerpo vacío y R2 rechazaría la subida.
  test('no firma un checksum del cuerpo', async () => {
    const url = new URL(await s3.createUploadUrl({ key: KEY, contentType: 'image/png', size: 10 }));

    expect([...url.searchParams.keys()].filter((k) => /checksum/i.test(k))).toEqual([]);
  });
});

describe('publicUrl y clubPrefix', () => {
  test('la URL pública es la del objeto en el dominio público del bucket', () => {
    expect(s3.publicUrl(KEY)).toBe(`${PUBLIC}/${KEY}`);
  });

  test('las fotos de un club cuelgan de clubes/{clubId}/', () => {
    expect(s3.clubPrefix(CLUB)).toBe(`clubes/${CLUB}/`);
  });
});

describe('deleteObject', () => {
  test('borra el objeto del bucket', async () => {
    sendMock.mockResolvedValueOnce({});

    await s3.deleteObject(KEY);

    expect(commandOf(0)).toEqual({ name: 'DeleteObjectCommand', input: { Bucket: BUCKET, Key: KEY } });
  });

  test.each([
    ['no responde', sdkError('TimeoutError')],
    ['da un 5xx', sdkError('InternalError', 500)],
  ])('si R2 %s, lanza 503 SERVICE_UNAVAILABLE con dependency: r2', async (_caso, error) => {
    sendMock.mockRejectedValueOnce(error);

    const err = await expectAppError(s3.deleteObject(KEY), 503, 'SERVICE_UNAVAILABLE');
    expect(err.details).toEqual([{ field: 'dependency', message: 'r2' }]);
  });

  test('un 4xx (credenciales, permisos, bucket) es un fallo de integración: 500 y el detalle en el log', async () => {
    sendMock.mockRejectedValueOnce(sdkError('AccessDenied', 403));

    await expectAppError(s3.deleteObject(KEY, { requestId: 'req-1' }), 500, 'INTERNAL_ERROR');
    expect(console.error).toHaveBeenCalledWith(expect.stringMatching(/^\[req-1\] R2: DeleteObjectCommand → AccessDenied/));
  });

  test('tras 5 fallos seguidos abre el breaker y deja de llamar a R2', async () => {
    sendMock.mockRejectedValue(sdkError('TimeoutError'));
    for (let i = 0; i < 5; i += 1) await expectAppError(s3.deleteObject(KEY), 503, 'SERVICE_UNAVAILABLE');
    sendMock.mockClear();

    await expectAppError(s3.deleteObject(KEY), 503, 'SERVICE_UNAVAILABLE');
    expect(sendMock).not.toHaveBeenCalled();
  });

  test('los 4xx no abren el breaker', async () => {
    sendMock.mockRejectedValue(sdkError('NoSuchBucket', 404));
    for (let i = 0; i < 5; i += 1) await expectAppError(s3.deleteObject(KEY), 500, 'INTERNAL_ERROR');
    sendMock.mockReset().mockResolvedValueOnce({});

    await s3.deleteObject(KEY);
    expect(sendMock).toHaveBeenCalledTimes(1);
  });
});

describe('deleteAllFromClub', () => {
  const page = (keys, next) => ({ Contents: keys.map((Key) => ({ Key })), IsTruncated: Boolean(next), NextContinuationToken: next });

  test('lista lo que hay bajo clubes/{clubId}/ y lo borra en una sola llamada', async () => {
    const keys = [`clubes/${CLUB}/a.jpg`, `clubes/${CLUB}/b.png`];
    sendMock.mockResolvedValueOnce(page(keys)).mockResolvedValueOnce({});

    await s3.deleteAllFromClub(CLUB);

    expect(commandOf(0)).toEqual({ name: 'ListObjectsV2Command', input: { Bucket: BUCKET, Prefix: `clubes/${CLUB}/` } });
    expect(commandOf(1)).toEqual({
      name: 'DeleteObjectsCommand',
      input: { Bucket: BUCKET, Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true } },
    });
  });

  test('sigue las páginas del listado', async () => {
    sendMock
      .mockResolvedValueOnce(page(['clubes/x/1.jpg'], 'token-2'))
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce(page(['clubes/x/2.jpg']))
      .mockResolvedValueOnce({});

    await s3.deleteAllFromClub(CLUB);

    expect(commandOf(2).input.ContinuationToken).toBe('token-2');
    expect(commandOf(3).input.Delete.Objects).toEqual([{ Key: 'clubes/x/2.jpg' }]);
  });

  test('si el club no tiene fotos, no llama a DeleteObjects', async () => {
    sendMock.mockResolvedValueOnce({ IsTruncated: false });

    await s3.deleteAllFromClub(CLUB);

    expect(sendMock).toHaveBeenCalledTimes(1);
  });

  test('si R2 no puede borrar alguna, lanza 500 y lo deja en el log', async () => {
    sendMock.mockResolvedValueOnce(page(['clubes/x/1.jpg'])).mockResolvedValueOnce({ Errors: [{ Key: 'clubes/x/1.jpg', Code: 'AccessDenied' }] });

    await expectAppError(s3.deleteAllFromClub(CLUB), 500, 'INTERNAL_ERROR');
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('clubes/x/1.jpg (AccessDenied)'));
  });
});
