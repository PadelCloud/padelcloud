// Tokens que acepta el contenedor: se firman con la clave privada de DESARROLLO que publica P1 en
// services/jugadores/.env.example, la pareja de la pública de nuestro .env.example.
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { parseEnv } = require('node:util');
const { Types } = require('mongoose');
const { signToken } = require('./auth');

const ENV_JUGADORES = join(__dirname, '../../../jugadores/.env.example');

// Las variables .env llevan la clave en una línea, con \n escritos.
const key = parseEnv(readFileSync(ENV_JUGADORES, 'utf8')).JWT_PRIVATE_KEY.replace(/\\n/g, '\n');

const tokenDe = (rol) => {
  const sub = String(new Types.ObjectId());
  return { id: sub, token: signToken({ sub, rol, nombre: 'Cuenta de prueba' }, { key }) };
};

// Cada llamada es una cuenta nueva: un admin solo puede tener un club y la base de datos no se vacía.
module.exports = { nuevoAdmin: () => tokenDe('admin_club'), nuevoJugador: () => tokenDe('jugador') };
