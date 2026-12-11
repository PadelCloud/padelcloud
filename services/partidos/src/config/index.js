function requireEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Falta la variable de entorno ${name}`);
  return value;
}

module.exports = {
  port: Number(process.env.PORT) || 3000,
  mongoUrl: requireEnv('MONGO_URL'),
  internalKey: requireEnv('INTERNAL_KEY'),
};
