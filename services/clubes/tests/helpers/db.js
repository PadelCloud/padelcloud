const os = require('node:os');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

// La primera ejecución descarga el binario de Mongo.
const DB_TIMEOUT = 120_000;

let mongod;

async function connectDb() {
  mongod = await MongoMemoryServer.create();
  // Jest sin ESM no admite el import() dinámico de `os` que hace el driver: se le pasa ya cargado.
  await mongoose.connect(mongod.getUri(), { runtimeAdapters: { os } });
}

async function disconnectDb() {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
}

module.exports = { connectDb, disconnectDb, DB_TIMEOUT };
