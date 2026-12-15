# Clubes/Pistas · decisiones de diseño

> **Pareja dueña:** P2 · Ángel Manuel Ferrer Álvarez y Miguel Regidor García
>
> Esta carpeta la mantiene solo la pareja dueña. Lo que se decida aquí **prevalece** sobre la propuesta inicial de [CLAUDE.md](../../CLAUDE.md#p2--clubespistas).

## 1. Propuesta inicial

Punto de partida: [CLAUDE.md](../../CLAUDE.md#p2--clubespistas). Resume aquí lo que se acepta tal cual y lo que se quiere cambiar.

## 2. Decisiones tomadas

| Fecha | Decisión | Alternativas consideradas | Motivo |
|---|---|---|---|
| 2026-12-06 | `Club` incluye en las respuestas `plan`, `destacado` y `resumenPistas { total, exteriores, precioDesde }`; con `?cerca=` además `distanciaKm`. Acepta `?q=` para buscar por nombre o dirección | Que el frontend pida las pistas de cada club | El listado se pinta con una sola petición y el plan sirve para los toggles de los jugadores (lluvia, destacado) |
| 2026-12-06 | `horario`: lista de franjas `{ dias: [1..7], apertura: "HH:MM", cierre: "HH:MM" }` (1 = lunes) | Un texto libre | Validable y reutilizable (Jugadores usa franjas para la disponibilidad) |
| 2026-12-06 | Fotos como `fotos: [{ id, url }]`. `POST /clubes/{id}/fotos { contentType, nombre }` → `201 { id, url, uploadUrl }` (URL prefirmada de S3, el navegador sube el fichero con `PUT`) y `DELETE /clubes/{id}/fotos/{fotoId}` → `204`. Límite `maxFotos` → `403 PLAN_LIMIT_EXCEEDED` | Subir la foto a través del servicio | El fichero no pasa por nuestro backend; S3 con URL prefirmada es la API externa (d) |
| 2026-12-06 | Suscripción: `GET/PUT /clubes/{id}/suscripcion` con `{ plan, addOns: { packPistas, packReservas }, cambioPendiente: { plan, addOns, efectivoEn } \| null }`. Subir o añadir packs se aplica ya; bajar o quitar, `cambioPendiente` para la siguiente renovación del contrato (cambiado el 2026-12-14; antes, el día 1 del mes siguiente) | Aplicar siempre al momento | Lo que dice pricing.md §5 |
| 2026-12-06 | Nombres de los add-ons en SPACE: `packPistas` y `packReservas` | — | pricing.md no los fijaba; se pasan a `infra/pricing/` al montar SPACE |
| 2026-12-14 | La URL de Mongo va en `MONGO_URL` | `MONGODB_URI` (lo que decía la issue A1) | Es la variable que sobrescribe el compose global (docs/infra §2) y la que usan Jugadores y Partidos |
| 2026-12-14 | Todas las variables de entorno son obligatorias y se validan al arrancar ([config](../../services/clubes/src/config/index.js)); `.env.example` lleva valores de desarrollo | Hacer opcionales SPACE, Google Maps y AWS | Un error de configuración en Kubero se ve al arrancar y no en la primera petición |
| 2026-12-14 | Mongo es imprescindible para arrancar; RabbitMQ no: se conecta en segundo plano y reintenta cada 5 s ([broker](../../services/clubes/src/events/broker.js)), y `/health` da `503 degraded` mientras no está | No arrancar sin RabbitMQ | Clubes solo publica eventos. Las lecturas, incluido el `GET` de pista que usa Reservas como plan B (comunicacion.md §7.3), no dependen de la cola. `/health` debe usarse como *readiness*, no como *liveness*, para que Kubero no reinicie el contenedor por un RabbitMQ caído (A9) |
| 2026-12-14 | Los eventos `club.*` y `pista.*` salen por un *outbox* en Mongo (hecho en A3, ver la fila del 2026-12-15): el evento se guarda después del cambio y se publica cuando hay broker | Rechazar escrituras con `503` sin broker · reintentar y registrar (mínimo de comunicacion.md §8) | Perder `pista.eliminada` deja reservas vivas en una pista borrada; perder `club.creado` deja al admin sin `clubId` |
| 2026-12-14 | La bajada de plan o la retirada de un pack se aplica en la **siguiente renovación del contrato** (cada mes contado desde el alta del club), no el día 1 del mes siguiente | Mantener el día 1 | SPACE pone a 0 `reservasMes` y `torneosMes` cada mes desde el alta del contrato, no el día 1 ([#41](https://github.com/PadelCloud/padelcloud/pull/41), `infra/pricing/README.md`). Con el día 1, el club tendría el plan nuevo con el contador del mes viejo hasta su renovación: un club dado de alta el 14 que baja de Pro a Básico el día 20 pasaría a Básico el día 1 con el contador de Pro, que no vuelve a 0 hasta el 14: si ya lleva más de 100 reservas (el límite de Básico), no podría reservar del 1 al 14 |
| 2026-12-15 | Los módulos de `src/` leen la configuración con `getConfig()` ([config](../../services/clubes/src/config/index.js)): se carga y valida una vez y se pide dentro de cada operación, no al cargar el módulo. En los tests, `tests/env.js` (`setupFiles` de Jest) pone variables válidas | Pasar la configuración por parámetro · `app.set` en `server.js` | Un único patrón para el middleware JWT y los clientes de SPACE, Maps y S3, que no viven en Express. Un error de configuración sigue saliendo en el arranque |
| 2026-12-15 | `requireClubOwner` ([auth](../../services/clubes/src/middlewares/auth.js)) exige el rol `admin_club` y comprueba el dueño con `club.adminId === sub`, no con el `clubId` del token. Las rutas del club se montan con `authenticate, requireClubOwner`, sin `requireRole` | Usar el `clubId` del JWT · encadenar `requireRole` en cada ruta | El `clubId` no aparece en el token hasta el siguiente login tras crear el club (comunicacion.md §10). Con el rol dentro, ninguna ruta de A4 ni de pistas puede olvidarlo |
| 2026-12-15 | `clubesService.findById` lanza `404 NOT_FOUND` si el club no existe; `requireClubOwner` lo usa y deja el club en `req.club` | Que devuelva `null` y cada llamador responda el 404 | El 404 se escribe una sola vez y lo reutiliza el `GET /clubes/{id}` de A4 |
| 2026-12-15 | Publicador (A3): `publish(type, data)` ([publisher](../../services/clubes/src/events/publisher.js)) guarda el sobre común en la colección `outbox_events` y lanza el envío sin esperarlo. El [relay](../../services/clubes/src/events/relay.js) envía los pendientes en orden de creación, se para en el primero que falla y lo reintenta en la siguiente pasada (cada 5 s o en el siguiente `publish`); cada fallo suma `attempts` y queda en el log. Los enviados caducan a los 7 días. El [broker](../../services/clubes/src/events/broker.js) declara `padelcloud.events` (`topic`, durable) con los mismos argumentos que `infra/rabbitmq` | 3 reintentos y log, sin outbox (lo que pedía la issue A3) · transacción de Mongo entre el cambio y el evento | Sin outbox, un RabbitMQ caído más de unos segundos pierde eventos. Parar en el primer fallo asegura que `pista.eliminada` sale antes que `club.eliminado` (comunicacion.md §8). **Sin transacción**: el Mongo del compose global no es *replica set* y no admite transacciones, así que el cambio y el evento se escriben uno detrás de otro; solo se perdería un evento si el proceso cae justo entre las dos escrituras. Con varias réplicas del servicio, un evento puede salir dos veces: los consumidores ya son idempotentes por `id` |
| 2026-12-15 | `JWT_PUBLIC_KEY` se valida al arrancar: tiene que ser una clave pública RSA (ni EC ni una privada) | Validar solo que existe | Una clave mal copiada en Kubero daría `401` en todas las peticiones en lugar de un fallo visible al arrancar |
| 2026-12-15 | Cliente de SPACE ([space](../../services/clubes/src/clients/space.js)): la firma acordada en B3 más un último parámetro opcional `{ requestId }` en cada función, para reenviar `X-Request-Id` | Leer el id con `AsyncLocalStorage` | No toca el middleware `requestId` de A1 y la firma acordada sigue valiendo |
| 2026-12-15 | Solo es «SPACE caído» (`503`, cuenta para el breaker) no responder, pasar de 3 s o un `5xx`. Un `4xx` (API key, id mal escrito, club sin contrato) da `500 INTERNAL_ERROR` con el detalle en el log y **no abre el breaker**. Breaker (`opossum`): se abre con más del 50 % de fallos y al menos 5 llamadas en una ventana de 10 s, y se queda abierto 30 s. Se registra cuando se abre y se cierra, no cada petición rechazada | Contar cualquier error para el breaker | Un `4xx` no se arregla reintentando: si abriera el breaker, un fallo nuestro parecería una caída de SPACE (README de pricing §6) |
| 2026-12-15 | `getLimit` devuelve `Infinity` cuando SPACE dice 1.000.000 (ilimitado). Ojo al serializarlo: `JSON.stringify(Infinity)` da `null` | Devolver 1.000.000 tal cual | La firma de B3 lo acordó así: comparar con `Infinity` no necesita casos especiales |
| 2026-12-15 | `deleteContract` de un contrato que ya no existe termina bien. Solo vale el `404` de SPACE (`Contract with userId … not found`): otro `404`, por ejemplo con `SPACE_URL` mal puesta, da `500` | Lanzar `404` | La baja del club se puede repetir (por ejemplo, si falló algo después) sin quedarse bloqueada |
| 2026-12-15 | `requireLimit(limit, countCurrentUsage)` responde `403 FEATURE_NOT_IN_PLAN` si el límite vale 0 y `403 PLAN_LIMIT_EXCEEDED` con `details: [{ field, message: "usado/límite" }]` si no cabe una más. Sin caché del pricing token por ahora | Cachear el token 60 s por club (el máximo del README de pricing §3.2) | Es una llamada por alta de pista o foto, operaciones poco frecuentes. Si hiciera falta, la caché va en el cliente sin cambiar su firma |

> **Al programar `PUT /clubes/{id}/suscripcion`:** `efectivoEn` se toma del `resetTimeStamp` de `usageLevels` del contrato en SPACE, no de `billingPeriod.endDate`. No coinciden: el periodo de facturación es de 30 días (`renewalDays: 30`) y los contadores se renuevan el mismo día de cada mes (alta el 14 de diciembre → `endDate` el 13 de enero, `resetTimeStamp` el 14 de enero). Si el alta es un día 29, 30 o 31, desde el primer mes que no tiene ese día la renovación pasa a ese último día y se queda ahí: un alta el 31 de enero renueva el 28 de febrero, el 28 de marzo, el 28 de abril… Es porque SPACE suma cada mes al reset anterior y no al alta ([infra/pricing/README.md §4](../../infra/pricing/README.md#4-receta-por-límite)). El mock del frontend ([renovacion.js](../../frontend/src/features/clubes/renovacion.js)) hace lo mismo.

## 3. Desarrollo final

Qué se ha implementado al final (endpoints, modelos, eventos, características avanzadas), con enlaces al código.

**Frontend (avanzada (a))** en [frontend/src/features/clubes/](../../frontend/src/features/clubes/):

| Ruta | Pantalla | API |
|---|---|---|
| `/clubes` | Clubes (con «Cerca de mí» usa la geolocalización del navegador) y mapa | `GET /clubes?cerca=&q=` |
| `/clubes/:id` | Ficha pública: horario, fotos y pistas | `GET /clubes/{id}`, `GET /clubes/{id}/pistas` |
| `/club` | Panel del admin: uso de pistas y fotos, lo que incluye el plan, datos del club | `GET/PUT /clubes/{id}`, `GET /clubes/{id}/suscripcion` |
| `/club/pistas` | Alta, edición y borrado de pistas; subida y borrado de fotos | `/clubes/{id}/pistas`, `/clubes/{id}/fotos` |
| `/club/suscripcion` | Planes, cambio de plan y packs | `PUT /clubes/{id}/suscripcion` |
| `/club/alta` | Alta del club de un admin sin `clubId` | `POST /clubes` |

Datos de prueba para trabajar sin backend: [mocks.js](../../frontend/src/features/clubes/mocks.js) (imita códigos de estado, límites del plan y `409 PLAN_DOWNGRADE_CONFLICT`).

## 4. Cambios en contratos compartidos

Cambios que afectan a otras parejas (API, eventos, pricing): qué cambia, con quién se acordó y cuándo. Recuerda actualizar también CLAUDE.md.

- **Pendiente de avisar:** los campos nuevos de `Club` (`plan`, `destacado`, `resumenPistas`, `distanciaKm`) y los endpoints de fotos solo añaden cosas; no cambian lo que consume Reservas (`GET /clubes/{clubId}/pistas/{pistaId}` y eventos `pista.*`).
