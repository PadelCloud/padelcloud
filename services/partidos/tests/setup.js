const { generateKeyPairSync } = require('node:crypto');

process.env.NODE_ENV = 'test';
process.env.MONGO_URL = 'mongodb://127.0.0.1:27017/partidos-test';
process.env.INTERNAL_KEY = 'test-internal-key';
process.env.RESERVAS_URL = 'http://reservas.test';
process.env.RANKING_URL = 'http://ranking.test';
process.env.RANKING_API_KEY = 'test-ranking-key';
process.env.SPACE_URL = 'http://space.test';
process.env.SPACE_API_KEY = 'test-space-key';

// Par RS256 solo para los tests: la pública valida (como en producción) y la privada firma los tokens de prueba.
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
process.env.JWT_PUBLIC_KEY = publicKey.export({ type: 'spki', format: 'pem' });
process.env.JWT_TEST_PRIVATE_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' });
