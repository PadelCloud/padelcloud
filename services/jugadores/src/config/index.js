const REQUIRED = ['MONGO_URL', 'JWT_PRIVATE_KEY', 'JWT_PUBLIC_KEY'];

const missing = REQUIRED.filter((name) => !process.env[name]);
if (missing.length) {
  throw new Error(`Faltan variables de entorno: ${missing.join(', ')}`);
}

const pem = (value) => value.replace(/\\n/g, '\n');

module.exports = {
  port: Number(process.env.PORT) || 3000,
  mongoUrl: process.env.MONGO_URL,
  jwtPrivateKey: pem(process.env.JWT_PRIVATE_KEY),
  jwtPublicKey: pem(process.env.JWT_PUBLIC_KEY),
};
