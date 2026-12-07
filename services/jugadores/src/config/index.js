const REQUIRED = ['MONGO_URL', 'JWT_PRIVATE_KEY', 'JWT_PUBLIC_KEY'];

const missing = REQUIRED.filter((name) => !process.env[name]);
if (missing.length) {
  throw new Error(`Faltan variables de entorno: ${missing.join(', ')}`);
}

const pem = (value) => value.replace(/\\n/g, '\n');
const trustProxy = (value) => {
  if (!value) return false;
  return /^\d+$/.test(value) ? Number(value) : value;
};

module.exports = {
  port: Number(process.env.PORT) || 3000,
  trustProxy: trustProxy(process.env.TRUST_PROXY),
  mongoUrl: process.env.MONGO_URL,
  jwtPrivateKey: pem(process.env.JWT_PRIVATE_KEY),
  jwtPublicKey: pem(process.env.JWT_PUBLIC_KEY),
};
