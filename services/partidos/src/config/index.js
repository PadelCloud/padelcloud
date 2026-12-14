function requireEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Falta la variable de entorno ${name}`);
  return value;
}

/** Las claves PEM llegan en una sola línea con `\n` literales (docs/jugadores, «Claves y tokens»). */
const pem = (value) => value.replace(/\\n/g, '\n');

module.exports = {
  port: Number(process.env.PORT) || 3000,
  mongoUrl: requireEnv('MONGO_URL'),
  jwt: {
    publicKey: pem(requireEnv('JWT_PUBLIC_KEY')),
    issuer: 'padelcloud-jugadores',
  },
  internalKey: requireEnv('INTERNAL_KEY'),
};
