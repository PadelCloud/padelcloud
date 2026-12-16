const { createSendgridClient, EmailError, sendgrid } = require('../../src/clients/sendgrid');
const { metricValue } = require('../helpers/metrics');

const URL = 'https://sendgrid.test/v3/mail/send';
const EMAIL = { to: 'ana@example.com', subject: 'Asunto', text: 'Texto', html: '<p>Texto</p>' };
const respond = (status) => jest.fn().mockResolvedValue({ status });

const client = (fetch, options = {}) =>
  createSendgridClient({ apiKey: 'SG.key', from: 'no-reply@padelcloud.test', url: URL, fetch, perSecond: 1000, ...options });

describe('cliente de SendGrid', () => {
  test('sin API key no llama a SendGrid y avisa de que está desactivado', async () => {
    const fetch = respond(202);
    const res = await client(fetch, { apiKey: '' }).send(EMAIL);
    expect(res).toEqual({ sent: false, reason: 'disabled' });
    expect(fetch).not.toHaveBeenCalled();
  });

  test('envía POST con Bearer y el cuerpo de /v3/mail/send', async () => {
    const fetch = respond(202);
    const res = await client(fetch).send(EMAIL);

    expect(res).toEqual({ sent: true });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(URL);
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer SG.key');
    expect(JSON.parse(init.body)).toEqual({
      personalizations: [{ to: [{ email: 'ana@example.com' }] }],
      from: { email: 'no-reply@padelcloud.test', name: 'PadelCloud' },
      subject: 'Asunto',
      content: [
        { type: 'text/plain', value: 'Texto' },
        { type: 'text/html', value: '<p>Texto</p>' },
      ],
    });
  });

  test('un 400 es un error permanente y no abre el circuito', async () => {
    const sg = client(respond(400), { breaker: { volumeThreshold: 2 } });
    for (let i = 0; i < 4; i++) {
      await expect(sg.send(EMAIL)).rejects.toMatchObject({ status: 400, permanent: true });
    }
    expect(sg.breaker.opened).toBe(false);
  });

  test('con 5xx repetidos abre el circuito y deja de llamar a SendGrid', async () => {
    const fetch = respond(503);
    const sg = client(fetch, { breaker: { volumeThreshold: 2 } });
    await expect(sg.send(EMAIL)).rejects.toMatchObject({ status: 503, permanent: false });
    await expect(sg.send(EMAIL)).rejects.toMatchObject({ status: 503 });

    await expect(sg.send(EMAIL)).rejects.toThrow('circuito abierto');
    expect(sg.breaker.opened).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  test('un 429 cuenta como fallo temporal', async () => {
    await expect(client(respond(429)).send(EMAIL)).rejects.toMatchObject({ status: 429, permanent: false });
  });

  test('pasado el resetTimeout prueba de nuevo y cierra el circuito si va bien', async () => {
    const fetch = jest.fn().mockResolvedValueOnce({ status: 500 }).mockResolvedValue({ status: 202 });
    const sg = client(fetch, { breaker: { volumeThreshold: 1, resetTimeout: 50 } });
    await expect(sg.send(EMAIL)).rejects.toBeInstanceOf(EmailError);
    expect(sg.breaker.opened).toBe(true);

    await new Promise((resolve) => setTimeout(resolve, 80));
    await expect(sg.send(EMAIL)).resolves.toEqual({ sent: true });
    expect(sg.breaker.closed).toBe(true);
  });

  test('si SendGrid no responde a tiempo, corta la petición', async () => {
    const hang = jest.fn((_url, { signal }) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason))));
    await expect(client(hang, { timeoutMs: 20 }).send(EMAIL)).rejects.toThrow('no respondió a tiempo');
  });

  test('un error de red se convierte en EmailError', async () => {
    const fetch = jest.fn().mockRejectedValue(new TypeError('fetch failed'));
    await expect(client(fetch).send(EMAIL)).rejects.toThrow('No se pudo conectar con SendGrid');
  });

  test('limita el ritmo de envío', async () => {
    const times = [];
    const fetch = jest.fn(async () => {
      times.push(Date.now());
      return { status: 202 };
    });
    const sg = client(fetch, { perSecond: 20 });
    await Promise.all([sg.send(EMAIL), sg.send(EMAIL), sg.send(EMAIL)]);

    expect(times[2] - times[0]).toBeGreaterThanOrEqual(90);
  });

  test('con el cupo diario agotado no llama a SendGrid', async () => {
    const fetch = respond(202);
    const sg = client(fetch, { dailyLimit: 2 });
    await sg.send(EMAIL);
    await sg.send(EMAIL);

    await expect(sg.send(EMAIL)).rejects.toThrow('Cupo diario de emails agotado');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  test('cuenta los emails por resultado en /metrics', async () => {
    const before = {
      enviado: await metricValue('emails_total', { resultado: 'enviado' }),
      cupo: await metricValue('emails_total', { resultado: 'cupo_agotado' }),
      error: await metricValue('emails_total', { resultado: 'error' }),
    };
    const sg = client(respond(202), { dailyLimit: 1 });
    await sg.send(EMAIL);
    await expect(sg.send(EMAIL)).rejects.toThrow('Cupo diario');
    await expect(client(respond(400)).send(EMAIL)).rejects.toThrow();

    expect(await metricValue('emails_total', { resultado: 'enviado' })).toBe(before.enviado + 1);
    expect(await metricValue('emails_total', { resultado: 'cupo_agotado' })).toBe(before.cupo + 1);
    expect(await metricValue('emails_total', { resultado: 'error' })).toBe(before.error + 1);
  });

  test('expone el estado del circuito de SendGrid', async () => {
    expect(await metricValue('sendgrid_circuito_estado')).toBe(0);
    sendgrid.breaker.open();
    expect(await metricValue('sendgrid_circuito_estado')).toBe(2);
    sendgrid.breaker.close();
  });

  test('si la cola está llena rechaza los emails que sobran', async () => {
    const slow = jest.fn(() => new Promise((resolve) => setTimeout(() => resolve({ status: 202 }), 30)));
    const sg = client(slow, { maxConcurrent: 1, maxQueued: 1 });
    const results = await Promise.allSettled([sg.send(EMAIL), sg.send(EMAIL), sg.send(EMAIL)]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(2);
    expect(results.find((r) => r.status === 'rejected').reason.message).toBe('Demasiados emails en cola');
  });
});
