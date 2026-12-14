const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  { ignores: ['node_modules/', 'coverage/'] },
  js.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'commonjs',
      globals: { ...globals.node, ...globals.jest },
    },
    rules: {
      // El manejador de errores de Express necesita 4 parámetros aunque no use `next`.
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
];
