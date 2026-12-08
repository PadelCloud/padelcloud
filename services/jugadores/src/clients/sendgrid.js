const Bottleneck = require('bottleneck');
const CircuitBreaker = require('opossum');
const config = require('../config');

class EmailError extends Error {
  constructor(message, { status, permanent = false } = {}) {
    super(message);
    this.name = 'EmailError';
    this.status = status;
    this.permanent = permanent;
  }
}

const DEFAULTS = {
  timeoutMs: 5000,
  perSecond: 10,
  maxConcurrent: 2,
  maxQueued: 100,
  breaker: { errorThresholdPercentage: 50, volumeThreshold: 5, resetTimeout: 30_000, rollingCountTimeout: 60_000 },
};

function toMail(from, { to, subject, text, html }) {
  return {
    personalizations: [{ to: [{ email: to }] }],
    from: { email: from, name: 'PadelCloud' },
    subject,
    content: [
      { type: 'text/plain', value: text },
      { type: 'text/html', value: html },
    ],
  };
}

function createSendgridClient({ apiKey, from, url, fetch = globalThis.fetch, ...options }) {
  const opts = { ...DEFAULTS, ...options, breaker: { ...DEFAULTS.breaker, ...options.breaker } };

  const limiter = new Bottleneck({
    maxConcurrent: opts.maxConcurrent,
    minTime: Math.ceil(1000 / opts.perSecond),
    highWater: opts.maxQueued,
    strategy: Bottleneck.strategy.OVERFLOW,
  });

  async function post(mail) {
    let res;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(mail),
        signal: AbortSignal.timeout(opts.timeoutMs),
      });
    } catch (err) {
      throw new EmailError(err.name === 'TimeoutError' ? 'SendGrid no respondió a tiempo' : 'No se pudo conectar con SendGrid');
    }
    if (res.status === 202) return;
    const permanent = res.status >= 400 && res.status < 500 && res.status !== 429;
    throw new EmailError(`SendGrid respondió ${res.status}`, { status: res.status, permanent });
  }

  const breaker = new CircuitBreaker(post, { ...opts.breaker, timeout: false, errorFilter: (err) => err.permanent });

  // shortcut: contador en memoria (una réplica); se pierde al reiniciar, pasar a Mongo si hay varias réplicas.
  let day = '';
  let sentToday = 0;
  function takeDailyQuota() {
    const today = new Date().toISOString().slice(0, 10);
    if (today !== day) [day, sentToday] = [today, 0];
    if (opts.dailyLimit && sentToday >= opts.dailyLimit) return false;
    sentToday++;
    return true;
  }

  async function send(email) {
    if (!apiKey) return { sent: false, reason: 'disabled' };
    if (!takeDailyQuota()) throw new EmailError('Cupo diario de emails agotado');
    try {
      await limiter.schedule(() => breaker.fire(toMail(from, email)));
      return { sent: true };
    } catch (err) {
      if (err instanceof EmailError) throw err;
      if (err.code === 'EOPENBREAKER') throw new EmailError('SendGrid no está disponible (circuito abierto)');
      if (err instanceof Bottleneck.BottleneckError) throw new EmailError('Demasiados emails en cola');
      throw err;
    }
  }

  return { send, breaker };
}

module.exports = { createSendgridClient, EmailError, sendgrid: createSendgridClient(config.sendgrid) };
