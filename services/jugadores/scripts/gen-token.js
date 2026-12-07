const { randomBytes } = require('node:crypto');
const { signToken } = require('../src/services/token');

const ROLES = ['jugador', 'admin_club'];
const randomObjectId = () => randomBytes(12).toString('hex');

const [rol = 'jugador', clubId = randomObjectId(), id = randomObjectId()] = process.argv.slice(2);
if (!ROLES.includes(rol)) {
  console.error(`Rol no válido: "${rol}". Usa uno de: ${ROLES.join(', ')}`);
  process.exit(1);
}

const nombre = rol === 'admin_club' ? 'Admin de prueba' : 'Jugador de prueba';
console.log(signToken({ id, rol, clubId, nombre }));
