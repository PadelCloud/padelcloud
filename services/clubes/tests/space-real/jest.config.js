// Solo para `npm run test:space-real`: la configuración de package.json excluye esta carpeta.
module.exports = {
  rootDir: '../..',
  testEnvironment: 'node',
  testMatch: ['<rootDir>/tests/space-real/**/*.test.js'],
  setupFiles: ['<rootDir>/tests/space-real/env.js'],
  setupFilesAfterEnv: ['<rootDir>/tests/setup.js'],
  testTimeout: 30_000,
};
