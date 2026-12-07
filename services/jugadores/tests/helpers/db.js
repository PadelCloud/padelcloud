const os = require('node:os');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

let server;

async function connectDb() {
  server = await MongoMemoryServer.create();
  // El driver 7.x carga `os` con import() dinámico, que Jest no admite sin modo ESM: se lo pasamos.
  await mongoose.connect(server.getUri(), { runtimeAdapters: { os } });
}

async function disconnectDb() {
  await mongoose.disconnect();
  await server?.stop();
}

const DB_TIMEOUT = 120_000;

module.exports = { connectDb, disconnectDb, DB_TIMEOUT };
