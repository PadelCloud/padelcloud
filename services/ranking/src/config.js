const { K_POR_DEFECTO } = require('./elo/calculo');

function requireEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Falta la variable de entorno ${name}`);
  return value;
}

/** Variables de la Lambda (en AWS) o del contenedor del plan B. Falla al cargar si falta alguna obligatoria. */
module.exports = {
  mongoUrl: requireEnv('MONGO_URL'),
  apiKey: requireEnv('RANKING_API_KEY'),
  // Plan del club (infra/pricing/README.md §1): SPACE real en la nube, el mock en local y en la CI.
  space: { url: requireEnv('SPACE_URL').replace(/\/+$/, ''), apiKey: requireEnv('SPACE_API_KEY') },
  eloK: Number(process.env.ELO_K) || K_POR_DEFECTO,
  port: Number(process.env.PORT) || 3010,
};
