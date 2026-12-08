# APIs externas · SendGrid

> Datos consultados el 2026-12-08. Los precios vienen de reseñas y comparativas de 2026; **hay que confirmarlos en la página oficial** ([twilio.com/en-us/pricing/email-api](https://www.twilio.com/en-us/pricing/email-api)) antes de la entrega.

## Ficha técnica

| | |
|---|---|
| Proveedor / API | Twilio SendGrid · Web API v3 (`Mail Send`) |
| Uso en PadelCloud | Avisar por email a los jugadores cuando se cancela una reserva (evento `reserva.cancelada`: lluvia, cancelación de un jugador, reserva eliminada o pista retirada). Es la mitad de la funcionalidad diferencial: Reservas cancela por lluvia y Jugadores avisa |
| Endpoints usados | `POST https://api.sendgrid.com/v3/mail/send` (uno por destinatario). Cuerpo JSON con `personalizations[].to`, `from`, `subject` y `content` (texto plano + HTML). Responde **`202 Accepted`** si acepta el envío (pendiente de confirmar en la doc oficial; es lo que comprueba el cliente) |
| Autenticación | API key en la cabecera `Authorization: Bearer <SENDGRID_API_KEY>`. El remitente (`SENDGRID_FROM`) tiene que estar verificado en SendGrid (single sender o dominio autenticado) |
| Límites de uso (cuota, rate limit) | Cuota mensual según el plan (tabla de abajo); el trial gratuito es de 100 emails al día. Mail Send admite hasta 10.000 peticiones por segundo. Por petición: hasta 1.000 `personalizations` y 1.000 destinatarios, menos de 30 MB en total, envío programado como mucho a 72 h. Al agotar un límite responde `429` (cabeceras `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`) |
| Formato y SLA | JSON sobre HTTPS. Errores con cuerpo `{ "errors": [{ "message", "field", "help" }] }`. Se pueden reintentar `429` y `5xx`; los demás `4xx` son fallos de la petición (clave, remitente, cuerpo) y no se reintentan. SendGrid no publica un SLA de disponibilidad para los planes Essentials y Pro |
| Enlace a la documentación | [Mail Send](https://www.twilio.com/docs/sendgrid/api-reference/mail-send) · [Rate limits](https://www.twilio.com/docs/sendgrid/api-reference/how-to-use-the-sendgrid-v3-api/rate-limits) · [Respuestas](https://docs.sendgrid.com/api-reference/how-to-use-the-sendgrid-v3-api/responses) · [Errores](https://www.twilio.com/docs/sendgrid/api-reference/mail-send/errors) · [Personalizations](https://www.twilio.com/docs/sendgrid/for-developers/sending-email/personalizations) |

### Cómo lo usa el servicio

Cliente en [src/clients/sendgrid.js](../../services/jugadores/src/clients/sendgrid.js), con `fetch` nativo (sin `@sendgrid/mail`):

| Protección | Valor | Para qué |
|---|---|---|
| Timeout | 5 s por petición (`AbortSignal.timeout`) | Que un SendGrid lento no deje colgado al consumidor de eventos |
| Rate limit (avanzada e) | `bottleneck`: 10 emails/s, 2 a la vez, cola de 100; lo que no cabe se rechaza | Una cancelación por lluvia en muchos clubes a la vez genera una ráfaga de emails; así no se dispara el `429` ni se agota la cuota de golpe |
| Cupo diario | `SENDGRID_DAILY_LIMIT` (100 con el trial; vacío o 0 = sin cupo). Se cuenta por día UTC, en memoria | No pasarse del límite del plan: al llegar al cupo se rechaza sin llamar a SendGrid |
| Circuit breaker (avanzada g) | `opossum`: se abre con un 50 % de fallos y al menos 5 envíos en 60 s; prueba de nuevo a los 30 s | Si SendGrid está caído no se le sigue llamando. Solo cuentan como fallo `429`, `5xx`, red y timeout: un `400` o `401` es culpa nuestra y no debe cortar los envíos que sí son válidos |

Sin `SENDGRID_API_KEY` (desarrollo local, tests) el cliente no envía nada y devuelve `{ sent: false, reason: 'disabled' }`. El texto del email está en [src/services/emails.js](../../services/jugadores/src/services/emails.js) (fecha en hora de Madrid, nombre escapado en el HTML) y el reparto a los jugadores de la reserva en [src/services/notificaciones.js](../../services/jugadores/src/services/notificaciones.js): un fallo con un jugador no impide avisar al resto.

## Análisis de la suscripción óptima

| Plan del proveedor | Precio | Cuota incluida | ¿Cubre nuestro uso? |
|---|---|---|---|
| Free trial | 0 $ durante 60 días | 100 emails al día (~3.000 al mes) | Solo para desarrollo y la demo: caduca y no llega al uso estimado |
| **Essentials 50K** | **19,95 $/mes** | 50.000 emails al mes, IP compartida | **Sí**, con margen: el doble de la estimación |
| Essentials 100K | 34,95 $/mes | 100.000 emails al mes, IP compartida | Sí; solo hace falta si se superan los 50.000 |
| Pro 100K | desde 89,95 $/mes (300K: 249 $; 2,5M: 1.099 $) | 100.000 emails al mes, IP dedicada, subusuarios, SSO, 2.500 validaciones de email | Sí, pero paga cosas que no usamos |
| Premier | a medida | Volúmenes grandes | No aplica |

Marketing Campaigns es otro producto (newsletters) y no lo necesitamos.

### Estimación de uso

Solo se envían emails al cancelar una reserva, a cada jugador que estaba en ella. Supuestos para el primer año:

| Dato | Valor | Origen |
|---|---|---|
| Clubes | 100 (60 Básico, 30 Pro, 10 Premium) | Supuesto de reparto de planes |
| Reservas al mes | 60 × 80 + 30 × 600 + 10 × 1.500 ≈ **38.000** | Por debajo de los límites de cada plan (100 / 1.000 / ilimitadas) |
| Cancelaciones por los jugadores | ~10 % → 3.800 | Supuesto |
| Cancelaciones por lluvia | ~15 % de las reservas exteriores de clubes Pro y Premium (33.000 × 50 % exteriores = 16.500) → ~2.500 | Supuesto; solo Pro y Premium tienen la funcionalidad |
| Emails por cancelación | 4 (los jugadores de la reserva) | Modelo `Reserva.jugadores` |
| **Total** | (3.800 + 2.500) × 4 ≈ **25.000 emails al mes** | |

La lluvia se concentra en otoño e invierno: un mes muy lluvioso puede duplicar las cancelaciones por lluvia ((3.800 + 5.000) × 4 ≈ 35.000 emails), que siguen cabiendo en 50.000.

### Cuenta actual: Free trial

La cuenta del proyecto usa el trial: 100 emails al día hasta el **6 de febrero de 2027**, así que cubre el desarrollo, la demo y la entrega del 13 de enero. En el despliegue se configura `SENDGRID_DAILY_LIMIT=100` para no superar el límite diario. El dominio del remitente está autenticado en SendGrid (*Domain Authentication*, registros DNS), así que `SENDGRID_FROM` puede ser cualquier dirección de ese dominio (p. ej. `no-reply@…`) sin verificarla por separado.

### Plan elegido para producción: Essentials 50K (19,95 $/mes)

- **Cubre el uso estimado con el doble de margen**, y un mes lluvioso sigue por debajo del 70 % de la cuota.
- **El trial gratuito no sirve en producción**: dura 60 días, y sus 100 emails al día se agotan en cuanto llueve sobre 25 reservas. Lo usamos para desarrollar y para la demo.
- **Pro no compensa**: la IP dedicada solo mejora la entregabilidad a partir de volúmenes mucho mayores, y no usamos subusuarios ni SSO. Cuesta 4,5 veces más.
- **Coste por club de pago**: 19,95 $ entre 40 clubes Pro o Premium ≈ 0,50 $ al mes, frente a 29–59 € de suscripción.
- **Cuándo cambiar**: si se pasa de ~45.000 emails al mes (el 90 % de la cuota), a Essentials 100K; con más de 100.000 al mes o problemas de entrega, valorar Pro.

El rate limit del cliente (10 por segundo) queda muy por debajo del límite de SendGrid (10.000 por segundo), así que el límite real es la **cuota mensual** del plan, no la velocidad.

### Fuentes

- Precios y planes: [wpmailsmtp.com](https://wpmailsmtp.com/twilio-sendgrid-review/) · [automationatlas.io](https://automationatlas.io/answers/sendgrid-pricing-explained-2026/) · [coss.com](https://coss.com/blog/sendgrid-pricing) · [superdupr.com](https://superdupr.com/blog/sendgrid-pricing) · [hokai.io](https://hokai.io/hub/services/sendgrid) · oficial: [twilio.com/en-us/pricing/email-api](https://www.twilio.com/en-us/pricing/email-api)
- API: los enlaces de la ficha técnica.
