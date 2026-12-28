const { esClaveValida } = require('../../src/middlewares/claveInterna');

describe('esClaveValida (x-internal-key)', () => {
  it('acepta solo la clave configurada', () => {
    expect(esClaveValida('secreta', 'secreta')).toBe(true);
    expect(esClaveValida('otra', 'secreta')).toBe(false);
    expect(esClaveValida('secreta-mas-larga', 'secreta')).toBe(false);
  });

  it('rechaza cualquier cosa si falta la cabecera o no hay clave configurada', () => {
    expect(esClaveValida(undefined, 'secreta')).toBe(false);
    expect(esClaveValida('', '')).toBe(false);
    expect(esClaveValida('algo', '')).toBe(false);
  });
});
