const REQUIRED = ['JWT_PUBLIC_KEY'];

const missing = REQUIRED.filter((name) => !process.env[name]);
if (missing.length) {
  throw new Error(`Faltan variables de entorno: ${missing.join(', ')}`);
}

if (process.env.SPACE_URL && !process.env.SPACE_API_KEY) {
  throw new Error('Con SPACE_URL hace falta SPACE_API_KEY (clave de organización de SPACE)');
}

const pem = (value) => value.replace(/\\n/g, '\n');
const url = (value) => (value ? value.replace(/\/+$/, '') : null);
const trustProxy = (value) => {
  if (!value) return false;
  return /^\d+$/.test(value) ? Number(value) : value;
};

const SERVICES = [
  { name: 'jugadores', url: process.env.JUGADORES_URL, prefixes: ['/api/v1/jugadores', '/api/v1/auth'] },
  { name: 'clubes', url: process.env.CLUBES_URL, prefixes: ['/api/v1/clubes'] },
  { name: 'reservas', url: process.env.RESERVAS_URL, prefixes: ['/api/v1/reservas'] },
  // 10 s: la saga de torneos hace varias reservas y el PUT del resultado espera a la Lambda (hasta 5 s)
  { name: 'partidos', url: process.env.PARTIDOS_URL, prefixes: ['/api/v1/partidos', '/api/v1/torneos'], timeout: 10_000 },
  { name: 'ranking', url: process.env.RANKING_URL, prefixes: ['/api/v1/ranking'], timeout: 5000 },
];

module.exports = {
  port: Number(process.env.PORT) || 8080,
  trustProxy: trustProxy(process.env.TRUST_PROXY),
  jwtPublicKey: pem(process.env.JWT_PUBLIC_KEY),
  space: { url: url(process.env.SPACE_URL), apiKey: process.env.SPACE_API_KEY || '' },
  services: SERVICES.map((s) => ({
    ...s,
    url: url(s.url),
    timeout: s.timeout ?? 3000,
    docsPrefix: `/api/v1/docs/${s.name}`,
  })),
};
