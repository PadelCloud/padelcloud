// Configuración del servicio, leída UNA vez de las variables de entorno (y del .env en
// local) al cargar este módulo. Si falta una obligatoria, el servicio no arranca: mejor
// fallar aquí que en mitad de una petición. Cada componente importa lo que necesita:
//   const config = require('../config');   config.jwtPublicKey
require('dotenv').config({ quiet: true });
const { loadConfig } = require('./load');

module.exports = loadConfig(process.env);
