// MongoDB en memoria para los tests de componente: cada fichero de test tiene la suya.
const os = require('node:os');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

let mongo;

// El driver de MongoDB (7.9+) carga `os` con un import() dinámico que falla dentro de Jest:
// se queda sin metadatos y MongoDB rechaza la conexión. Se lo pasamos nosotros.
function connectMongoose() {
  return mongoose.connect(mongo.getUri(), { runtimeAdapters: { os } });
}

async function connect() {
  mongo = await MongoMemoryServer.create();
  await connectMongoose();
}

async function clear() {
  const collections = Object.values(mongoose.connection.collections);
  await Promise.all(collections.map((collection) => collection.deleteMany({})));
}

async function disconnect() {
  await mongoose.disconnect();
  await mongo.stop();
}

// Para simular que MongoDB se cae y vuelve (el servidor en memoria sigue vivo).
const dropConnection = () => mongoose.disconnect();
const restoreConnection = connectMongoose;

module.exports = { connect, clear, disconnect, dropConnection, restoreConnection };
