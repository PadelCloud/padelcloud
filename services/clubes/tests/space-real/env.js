// tests/env.js pone el SPACE del mock (localhost:5403) para que ningún test llame al real.
// Aquí se guardan antes las credenciales reales del entorno y se restauran después.
const { SPACE_URL, SPACE_API_KEY } = process.env;

require('../env');

delete process.env.SPACE_URL;
delete process.env.SPACE_API_KEY;
if (SPACE_URL && SPACE_API_KEY) Object.assign(process.env, { SPACE_URL, SPACE_API_KEY });
