const { EventEmitter } = require('node:events');
const { register, seguirCircuito } = require('../../src/middlewares/metrics');
require('../../src/app');
require('../../src/events/consumer');
require('../../src/jobs/lluvia');

describe('Métricas al arrancar', () => {
  it.each([
    'openweather_consultas_total{resultado="ok"} 0',
    'openweather_consultas_total{resultado="error"} 0',
    'eventos_publicados_total{type="reserva.creada",resultado="publicado"} 0',
    'eventos_publicados_total{type="reserva.cancelada",resultado="fallido"} 0',
    'eventos_consumidos_total{type="pista.eliminada",resultado="procesado"} 0',
    'eventos_consumidos_total{type="otro",resultado="dlq"} 0',
    'reservas_canceladas_total{motivo="lluvia"} 0',
    'lluvia_reservas_revisadas_total{resultado="cancelada"} 0',
    'lluvia_job_ultima_pasada_timestamp_seconds 0',
    'circuito_estado{dependencia="openweather"} 0',
    'circuito_estado{dependencia="clubes"} 0',
    'circuito_estado{dependencia="space"} 0',
  ])('existe %s', async (serie) => {
    expect((await register.metrics()).split('\n')).toContain(serie);
  });
});

describe('seguirCircuito', () => {
  it.each([['open', 2], ['halfOpen', 1], ['close', 0]])('con %s vale %i', async (evento, valor) => {
    const breaker = new EventEmitter();
    seguirCircuito('prueba', breaker);
    breaker.emit('open');

    breaker.emit(evento);

    expect(await register.metrics()).toContain(`circuito_estado{dependencia="prueba"} ${valor}`);
  });
});
