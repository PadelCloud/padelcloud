// SPACE simulado para los tests de componente: un plan que lo permite todo. Se usa así:
//   jest.mock('../../src/clients/space', () => require('../helpers/space').planHolgado());
const planHolgado = () => ({
  limite: jest.fn().mockResolvedValue(14),
  consumir: jest.fn().mockResolvedValue({ cabe: true, consumptionId: 'consumo-1', limite: 1000 }),
  revertir: jest.fn().mockResolvedValue(),
  tieneCancelacionLluvia: jest.fn().mockResolvedValue(true),
});

module.exports = { planHolgado };
