const REQUIRED = ['JWT_PUBLIC_KEY'];

const missing = REQUIRED.filter((name) => !process.env[name]);
if (missing.length) {
  throw new Error(`Faltan variables de entorno: ${missing.join(', ')}`);
}

const pem = (value) => value.replace(/\\n/g, '\n');
const url = (value) => (value ? value.replace(/\/+$/, '') : null);
const trustProxy = (value) => {
  if (!value) return false;
  return /^\d+$/.test(value) ? Number(value) : value;
};

// comunicacion.md §7: 3 s por llamada; 5 s a la Lambda por el arranque en frío.
const SERVICES = [
  { name: 'jugadores', url: process.env.JUGADORES_URL, prefixes: ['/api/v1/jugadores', '/api/v1/auth'] },
  { name: 'clubes', url: process.env.CLUBES_URL, prefixes: ['/api/v1/clubes'] },
  { name: 'reservas', url: process.env.RESERVAS_URL, prefixes: ['/api/v1/reservas'] },
  { name: 'partidos', url: process.env.PARTIDOS_URL, prefixes: ['/api/v1/partidos', '/api/v1/torneos'] },
  { name: 'ranking', url: process.env.RANKING_URL, prefixes: ['/api/v1/ranking'], timeout: 5000 },
];

module.exports = {
  port: Number(process.env.PORT) || 8080,
  trustProxy: trustProxy(process.env.TRUST_PROXY),
  jwtPublicKey: pem(process.env.JWT_PUBLIC_KEY),
  services: SERVICES.map((s) => ({ ...s, url: url(s.url), timeout: s.timeout ?? 3000 })),
};
