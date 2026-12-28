// B14: el cliente de SPACE de Clubes (src/clients/space.js) contra el SPACE real, con un club
// efímero que se borra al acabar. Los tests unitarios lo prueban contra fetch mockeado; esto
// comprueba que el formato real de SPACE es el que espera el cliente.
//
//   npm run test:space-real
//
// Lee SPACE_URL y SPACE_API_KEY del entorno o de infra/pricing/.env (el de space-real.js, B6;
// nunca en el repo). Sin ellas, los tests se saltan: no corren en `npm test` ni en la CI.
// Los tests van en orden: cada uno parte del contrato que deja el anterior.
const space = require('../../src/clients/space');

// No coincide con ningún club de prueba (infra/pricing/mock/src/seed.json) ni con el de space-real.js check.
const CLUB = '65a0000000000000000b1400';
const SIN_ADD_ONS = { packPistas: 0, packReservas: 0 };

const configured = Boolean(process.env.SPACE_URL && process.env.SPACE_API_KEY);
const describeReal = configured ? describe : describe.skip;

describeReal(`cliente de SPACE contra ${process.env.SPACE_URL}`, () => {
  // Por si quedó de una ejecución cortada; deleteContract no falla si no existe.
  beforeAll(() => space.deleteContract(CLUB));
  afterAll(() => space.deleteContract(CLUB));

  test('createContract da de alta el club en basico sin add-ons', async () => {
    const subscription = await space.createContract(CLUB, { plan: 'basico', nombre: 'B14 · club efímero' });

    expect(subscription).toEqual({ plan: 'basico', addOns: SIN_ADD_ONS });
  });

  test('getContract devuelve el plan y la fecha de renovación del contrato', async () => {
    const contract = await space.getContract(CLUB);

    expect(contract).toMatchObject({ plan: 'basico', addOns: SIN_ADD_ONS });
    expect(Date.parse(contract.renovacion)).toBeGreaterThan(Date.now());
  });

  test('getLimit lee del pricing token los límites del plan basico', async () => {
    await expect(space.getLimit(CLUB, 'maxPistas')).resolves.toMatchObject({ limit: 2 });
    await expect(space.getLimit(CLUB, 'maxFotos')).resolves.toMatchObject({ limit: 3 });
  });

  test('evaluateFeature: basico publica pistas pero no sale destacado', async () => {
    await expect(space.evaluateFeature(CLUB, 'pistas')).resolves.toEqual({ allowed: true });
    await expect(space.evaluateFeature(CLUB, 'destacadoCercania')).resolves.toEqual({ allowed: false });
  });

  test('updateContract pasa a pro con un pack de pistas, que suma 2 a maxPistas', async () => {
    const subscription = await space.updateContract(CLUB, { plan: 'pro', addOns: { packPistas: 1, packReservas: 0 } });

    expect(subscription).toEqual({ plan: 'pro', addOns: { packPistas: 1, packReservas: 0 } });
    await expect(space.getContract(CLUB)).resolves.toMatchObject({ plan: 'pro', addOns: { packPistas: 1 } });
    await expect(space.getLimit(CLUB, 'maxPistas')).resolves.toMatchObject({ limit: 10 });
  });

  test('updateContract a premium sin add-ons los quita; pistas ilimitadas y destacado', async () => {
    const subscription = await space.updateContract(CLUB, { plan: 'premium', addOns: SIN_ADD_ONS });

    expect(subscription).toEqual({ plan: 'premium', addOns: SIN_ADD_ONS });
    await expect(space.getLimit(CLUB, 'maxPistas')).resolves.toMatchObject({ limit: Infinity });
    await expect(space.evaluateFeature(CLUB, 'destacadoCercania')).resolves.toEqual({ allowed: true });
  });

  test('updateContract con un add-on que el plan no admite da 400 VALIDATION_ERROR y no cambia nada', async () => {
    const update = space.updateContract(CLUB, { plan: 'premium', addOns: { packPistas: 1 } });

    await expect(update).rejects.toMatchObject({ status: 400, code: 'VALIDATION_ERROR' });
    await expect(space.getContract(CLUB)).resolves.toMatchObject({ plan: 'premium', addOns: SIN_ADD_ONS });
  });

  test('deleteContract borra el contrato y se puede repetir', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});

    await space.deleteContract(CLUB);
    await space.deleteContract(CLUB);

    // Leer un contrato que no existe es un fallo de integración: 500, el detalle solo en el log.
    await expect(space.getContract(CLUB)).rejects.toMatchObject({ status: 500, code: 'INTERNAL_ERROR' });
  });
});
