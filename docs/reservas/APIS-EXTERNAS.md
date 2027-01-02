# APIs externas · OpenWeather

Datos consultados el 28 de diciembre de 2026 en la documentación oficial.

## Ficha técnica

| | |
|---|---|
| Proveedor / API | OpenWeather · [5 Day / 3 Hour Forecast](https://openweathermap.org/forecast5) |
| Uso en PadelCloud | Saber si va a llover en una pista exterior durante una reserva, para cancelarla en los clubes Pro y Premium |
| Endpoints usados | `GET https://api.openweathermap.org/data/2.5/forecast?lat=&lon=&cnt=12&appid=` |
| Autenticación | Clave en el parámetro `appid`. Va en la variable de entorno `OPENWEATHER_API_KEY` y no se escribe en los logs |
| Límites de uso (cuota, rate limit) | Plan gratuito: 60 peticiones por minuto y 1.000.000 al mes, contadas [por cuenta, no por clave](https://openweathermap.org/appid). Recomienda no consultar la misma ubicación más de una vez cada 10 minutos. Al superar el límite responde `429` |
| Formato y SLA | JSON. De cada tramo de 3 horas se usan `dt` (fecha Unix, UTC) y `pop` (probabilidad de precipitación, de 0 a 1). Los planes gratuitos y de precio fijo no indican SLA; [Enterprise](https://openweathermap.org/price), 99,9 % |
| Enlace a la documentación | https://openweathermap.org/forecast5 |

### Cómo la usamos

- **Cliente:** [openWeather.js](../../services/reservas/src/clients/openWeather.js). **Regla del 70 %:** [lluvia.js](../../services/reservas/src/services/lluvia.js). **Job:** [jobs/lluvia.js](../../services/reservas/src/jobs/lluvia.js).
- **Caché** de 30 minutos por ubicación, con las coordenadas redondeadas a dos decimales (alrededor de 1 km). Las pistas de un club comparten una sola petición.
- **Rate limit:** una petición cada 1,1 s (54 por minuto), por debajo de las 60 permitidas. Se aplica por cada instancia del servicio.
- **Circuit breaker:** se abre si falla al menos la mitad de 5 o más peticiones en un minuto y vuelve a probar a los 30 s. Cuentan los fallos de red, el timeout de 5 s, los `429`, los `5xx` y las respuestas no válidas. Un `401` no cuenta: es la clave, y esperar no lo arregla.
- **Si no hay previsión, no se cancela nada.**
- **Tramos:** la documentación no dice si `dt` es el principio o el final del tramo. Como la lluvia (`rain.3h`) es la «de las últimas 3 horas», tomamos `dt` como el final. Si la reserva toca varios tramos, cuenta el de mayor probabilidad.
- **Métricas:** `openweather_consultas_total{resultado}` y `circuito_estado{dependencia="openweather"}`.

## Análisis de la suscripción óptima

Precios de [openweathermap.org/price](https://openweathermap.org/price):

| Plan del proveedor | Precio | Cuota incluida | ¿Cubre nuestro uso? |
|---|---|---|---|
| Free | 0 $/mes | 60/min · 1.000.000/mes | **Sí**, incluye la previsión de 5 días cada 3 horas |
| Startup | 40 $/mes | 600/min · 10.000.000/mes | Sí, pero sobra |
| Developer | 180 $/mes | 3.000/min · 100.000.000/mes | Sí, pero sobra. Añade la previsión por horas |
| One Call 3.0 | 0 $ hasta 1.000/día; después, 0,0015 $ por petición | 1.000/día gratis | Solo hasta 41 clubes. OpenWeather avisa de que lo va a retirar |

**Estimación.** El job se ejecuta cada hora y hace como mucho una petición por club: 24 × 30 = **720 peticiones al mes por club** Pro o Premium con reservas al aire libre.

| Clubes Pro/Premium | Peticiones/mes | % de la cuota gratuita | Duración de cada pasada |
|---|---|---|---|
| 10 | 7.200 | 0,7 % | 11 s |
| 100 | 72.000 | 7,2 % | 2 min |
| 1.000 | 720.000 | 72 % | 18 min |

**Plan elegido: Free.** La cuota mensual llega hasta unos 1.388 clubes (1.000.000 / 720). A partir de ahí habría que pasar a Startup: sus 40 $ al mes son poco frente a los 29 € mensuales que paga cada club Pro. El motivo para cambiar antes sería necesitar un SLA, y eso solo lo ofrece Enterprise.
