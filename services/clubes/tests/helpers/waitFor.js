// Espera a que se cumpla algo que ocurre después de la respuesta (un evento, una vista actualizada).
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Repite `read` hasta que su valor cumpla `done` y lo devuelve. Si se acaba el tiempo devuelve el
// último, para que el fallo salga en el expect del test con el valor que había.
async function waitFor(read, done, { timeoutMs = 5000, pollMs = 50 } = {}) {
  const deadline = Date.now() + timeoutMs;
  let value = await read();
  while (!done(value) && Date.now() < deadline) {
    await sleep(pollMs);
    value = await read();
  }
  return value;
}

module.exports = { waitFor };
