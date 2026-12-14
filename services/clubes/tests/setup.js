// El log de cada petición (middleware requestId) no aporta nada en la salida de los tests.
beforeEach(() => {
  jest.spyOn(console, 'info').mockImplementation(() => {});
});
