# Documento de entrega · Clubes/Pistas (P2)

> Pareja P2: Ángel Manuel Ferrer Álvarez (`angelmanuelferrer`) y Miguel Regidor García (`mregidorgarcia`).
> El servicio se repartió en dos carriles: **A · Miguel** (esqueleto, JWT, eventos `club.*`, clubes, geocoding, listado, métricas, Docker y CI) y **B · Ángel** (pricing y SPACE, pistas y eventos `pista.*`, suscripción y fotos). Las decisiones de diseño y su motivo están en [README.md](README.md).

## 1. Nivel de acabado al que se presenta

_Pendiente._

## 2. Descripción de la aplicación

_Pendiente._

## 3. Descomposición en microservicios

_Pendiente._

## 4. Customer agreement

_Pendiente._

## 5. Descripción de la API REST

La API completa está en [openapi.yaml](../../services/clubes/openapi.yaml). El servicio la sirve con Swagger UI en `/api/v1/docs` (y en JSON en `/api/v1/docs/openapi.json`), y el gateway la publica en `/api/v1/docs/clubes/`. Los errores siguen el formato común `{ error, message, details, requestId }` de [comunicacion.md §4](../entregas/01-diseno/comunicacion.md#4-errores).

### Clubes (carril A)

| Método | Ruta | Quién | Respuestas |
|---|---|---|---|
| GET | `/api/v1/clubes?cerca=lat,lng&q=&limit=&offset=` | Público | `200` página de clubes con cabecera `X-Total-Count` · `400` |
| GET | `/api/v1/clubes/{id}` | Público | `200` · `400` id mal formado · `404` |
| POST | `/api/v1/clubes` | `admin_club` | `201` con `Location` · `400` · `401` · `403` · `409` el admin ya tiene club · `503` geocoding o SPACE caídos |
| PUT | `/api/v1/clubes/{id}` | `admin_club` dueño del club | `200` · `400` · `401` · `403` · `404` · `409` otra edición a la vez · `503` |
| DELETE | `/api/v1/clubes/{id}` | `admin_club` dueño del club | `204` · `400` · `401` · `403` · `404` · `503` SPACE o R2 caídos |

- **Listado.** Sin `cerca`, los clubes salen por nombre en orden numérico («Club 2» antes que «Club 10»). Con `cerca`, salen por distancia y cada club lleva `distanciaKm`; los Premium (`destacadoCercania`) van primero, con `destacado: true`. `q` busca en el nombre y la dirección sin distinguir mayúsculas ni acentos. `limit` va de 1 a 100 (20 por defecto).
- **Club en las respuestas**: `nombre`, `direccion`, `geo { lat, lng }`, `horario` (franjas `{ dias, apertura, cierre }`), `fotos`, `adminId`, `plan`, `destacado` y `resumenPistas { total, exteriores, precioDesde }`. El plan va en la respuesta para que el frontend muestre u oculte funciones sin otra petición.
- **Alta**: la dirección se geocodifica con Nominatim antes de guardar. Si no se encuentra, `400` en `direccion`. Después se crea el contrato Básico en SPACE, y si SPACE falla, el club no se queda guardado. El `PUT` solo vuelve a geocodificar si cambia la dirección.
- **Baja**: elimina el contrato en SPACE, las pistas y las fotos, y publica un `pista.eliminada` por cada pista y luego `club.eliminado`, para que Reservas cancele las reservas futuras.

### Pistas, fotos y suscripción (carril B)

_Pendiente (Ángel)._

## 6. Justificación de los requisitos

### Carril A · Miguel

| Requisito | Cómo se cumple | Código | Tests |
|---|---|---|---|
| **(c) Caché** | Dos cachés en memoria sobre [ttlCache](../../services/clubes/src/cache/ttlCache.js), con caducidad por entrada y tamaño máximo (sale la que lleva más tiempo sin usarse). **Geocoding**: 30 días por dirección normalizada, 1 día si no se encuentra, como pide la política de Nominatim. **Listado**: cada consulta 30 s y el plan de cada club 30 s. Las peticiones que llegan mientras se calcula una clave esperan ese cálculo, y el alta, la edición y la baja vacían la caché del listado | [clients/geocoding.js](../../services/clubes/src/clients/geocoding.js) · [cache/clubes.js](../../services/clubes/src/cache/clubes.js) · [services/listadoClubes.js](../../services/clubes/src/services/listadoClubes.js) | [unit/ttlCache](../../services/clubes/tests/unit/ttlCache.test.js) · [unit/clubesCache](../../services/clubes/tests/unit/clubesCache.test.js) · [unit/geocoding](../../services/clubes/tests/unit/geocoding.test.js) · «caché del listado» en [component/listado](../../services/clubes/tests/component/listado.test.js) |
| **(d) API externa: Nominatim** | Geocoding de OpenStreetMap: convierte la dirección del club en coordenadas al darlo de alta y al cambiar la dirección. De `geo` dependen `?cerca=`, la `PistaMV` de Reservas y su job de lluvia. No pide clave, pero sí un `User-Agent` propio. Ficha técnica y suscripción óptima en [APIS-EXTERNAS.md §1](APIS-EXTERNAS.md#1-nominatim--geocoding-de-la-dirección-del-club-a5) | [clients/geocoding.js](../../services/clubes/src/clients/geocoding.js) · uso en [services/clubes.js](../../services/clubes/src/services/clubes.js) (`locate`) | [unit/geocoding](../../services/clubes/tests/unit/geocoding.test.js) · «coordenadas de la dirección con el geocoding» en [component/clubes](../../services/clubes/tests/component/clubes.test.js) |
| **(e) Rate limit hacia la API externa** | `bottleneck` con una búsqueda a la vez y 1 s como mínimo entre búsquedas (`GEOCODING_MIN_INTERVAL_MS`), el máximo de la política de Nominatim. Si llega una búsqueda con otra en curso, se responde `503` en vez de encolarla, para no pasar de los 3 s que espera el gateway | [clients/geocoding.js](../../services/clubes/src/clients/geocoding.js) (`getLimiter`, `lookup`) | [unit/geocoding](../../services/clubes/tests/unit/geocoding.test.js) |
| **(g) Circuit breaker** | `opossum` alrededor de Nominatim: se abre si fallan el 50 % de las llamadas en 10 s (con 5 como mínimo) y no vuelve a llamar en 30 s. Solo cuentan como fallo no responder, el timeout (1,5 s), un `429` o un `5xx`; un `400` o una dirección que no existe, no. Con el breaker abierto, `503` sin gastar turno del rate limit y sin guardar el club | [clients/geocoding.js](../../services/clubes/src/clients/geocoding.js) (`breaker`, `isDown`) | [unit/geocoding](../../services/clubes/tests/unit/geocoding.test.js) |
| **(f) JWT** | Valida el token RS256 de Jugadores con la clave pública (`JWT_PUBLIC_KEY`) y el `issuer`. Los `GET` son públicos; escribir pide `admin_club` y, para editar o borrar un club, ser su administrador (`requireClubOwner` compara el `sub` del token con el `adminId` del club, que no depende de que el `clubId` del token esté al día) | [middlewares/auth.js](../../services/clubes/src/middlewares/auth.js) · [routes/v1/clubes.js](../../services/clubes/src/routes/v1/clubes.js) | [component/auth](../../services/clubes/tests/component/auth.test.js) |
| **(j) Métricas con panel propio** | `prom-client` en `GET /metrics`. Métricas HTTP con los nombres comunes y métricas de negocio: llamadas y latencia de las dependencias, estado de los circuit breakers, aciertos de las cachés, eventos publicados y pendientes del outbox, y altas y bajas de clubes. Panel de Grafana propio con 6 filas: API, geocoding, cachés, SPACE, eventos y proceso Node.js ([captura](README.md#3-desarrollo-final)) | [metrics/index.js](../../services/clubes/src/metrics/index.js) · [middlewares/metrics.js](../../services/clubes/src/middlewares/metrics.js) · [routes/metrics.js](../../services/clubes/src/routes/metrics.js) · [grafana/clubes.json](../../services/clubes/grafana/clubes.json) | [component/metricas](../../services/clubes/tests/component/metricas.test.js) · [unit/metrics](../../services/clubes/tests/unit/metrics.test.js) · «métricas» en [component/eventos](../../services/clubes/tests/component/eventos.test.js) |
| **Eventos `club.*`** (cola de mensajes) | `club.creado` después de guardar el club y crear su contrato; `club.eliminado` después de borrar el contrato y publicar un `pista.eliminada` por cada pista. Los consume Jugadores para dar o quitar el `clubId` al admin. Salen por un *outbox* en Mongo: el evento se guarda tras el cambio y un relay lo envía a RabbitMQ (exchange `padelcloud.events`, mensajes persistentes y con confirmación del broker), y reintenta cada 5 s si el broker no responde. Así no se pierde un evento con RabbitMQ caído | [services/clubes.js](../../services/clubes/src/services/clubes.js) · [events/publisher.js](../../services/clubes/src/events/publisher.js) · [events/relay.js](../../services/clubes/src/events/relay.js) · [events/envelope.js](../../services/clubes/src/events/envelope.js) · [models/OutboxEvent.js](../../services/clubes/src/models/OutboxEvent.js) | [component/eventos](../../services/clubes/tests/component/eventos.test.js) · «alta del club» y «baja del club» en [component/clubes](../../services/clubes/tests/component/clubes.test.js) · [unit/broker](../../services/clubes/tests/unit/broker.test.js) |

### Carril B · Ángel

_Pendiente (Ángel)._

## 7. Horas dedicadas por cada persona

_Pendiente._

## 8. Uso de la IA en el proyecto

_Pendiente._
