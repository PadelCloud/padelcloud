// Se ejecuta antes de cada fichero de test (jest.setupFiles en package.json): da al
// servicio sus variables de entorno, igual que Docker en producción, antes de cargar
// src/config. La clave pública es la de un par generado aquí; la privada la usa
// tests/helpers/auth.js para firmar tokens como lo haría Jugadores.
const { generateKeyPairSync } = require('node:crypto');

const { publicKey, privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

process.env.MONGO_URL = 'mongodb://127.0.0.1:27017/reservas-test'; // los tests usan mongodb-memory-server
process.env.JWT_PUBLIC_KEY = publicKey;
process.env.TEST_JWT_PRIVATE_KEY = privateKey;
process.env.INTERNAL_KEY = 'clave-interna-de-test';
process.env.OPENWEATHER_API_KEY = ''; // los tests nunca llaman a OpenWeather, aunque haya un .env
process.env.RABBITMQ_URL = '';
