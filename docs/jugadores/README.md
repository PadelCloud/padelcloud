# Jugadores · decisiones de diseño

> **Pareja dueña:** P1 · Jesús Pons Moris y Esteban López Pérez
>
> Esta carpeta la mantiene solo la pareja dueña. Lo que se decida aquí **prevalece** sobre la propuesta inicial de [CLAUDE.md](../../CLAUDE.md#p1--jugadores).

## 1. Propuesta inicial

Punto de partida: [CLAUDE.md](../../CLAUDE.md#p1--jugadores). Resume aquí lo que se acepta tal cual y lo que se quiere cambiar.

## 2. Decisiones tomadas

| Fecha | Decisión | Alternativas consideradas | Motivo |
|---|---|---|---|
| 2026-12-07 | El par RS256 **de desarrollo** va en `services/jugadores/.env.example` (privada y pública) | Repartir la privada fuera del repo | Que cualquier pareja pueda validar y generar tokens en local sin pedir nada. En producción se usa otro par, solo como secreto del servidor |
| 2026-12-07 | Las claves se leen solo de variables de entorno, en PEM de una línea con `\n` | Ficheros `.pem` montados | Encaja con `.env`, docker compose y los secretos del despliegue sin cambiar código |
| 2026-12-07 | CommonJS + Express 5 + Jest 30 | ESM | Jest con ESM necesita flags experimentales |
| 2026-12-07 | Contraseñas con **scrypt** de `node:crypto` (sal aleatoria de 16 bytes, guardado como `scrypt$<sal>$<hash>`; comparación con `timingSafeEqual`). Mínimo 8 caracteres | bcrypt / bcryptjs | Sin dependencias nativas que compilar en la imagen alpine; scrypt es uno de los algoritmos que recomienda OWASP |
| 2026-12-07 | En el registro (`POST /jugadores`, público) se elige `rol`: `jugador` (por defecto) o `admin_club`. El `clubId` **nunca** viene del cuerpo: lo asigna el evento `club.creado` | Solo registrar jugadores | El administrador se registra antes de dar de alta su club (flujo «Alta de club» de comunicacion.md) |
| 2026-12-08 | Un `admin_club` **no tiene datos de juego**: se registra y edita solo con `nombre`, `email` y `password`; `nivel`, `ciudad`, `posicion`, `disponibilidad` y `elo` no se guardan (se ignoran si vienen). `GET /jugadores` solo lista cuentas `jugador` | Pedir a todos los mismos datos | Quien gestiona un club no tiene por qué jugar: un nivel inventado ensuciaría la búsqueda de jugadores y, con los eventos `jugador.*`, la `JugadorMV` de Partidos. Quien gestione y juegue usa dos cuentas (el rol es único por cuenta y el JWT no cambia). P4 (consume `jugador.*` y la lista) ya lo tiene en cuenta |
| 2026-12-08 | `nombre` y `ciudad` (de 2 a 30 caracteres) solo admiten letras (con tildes), espacios, guiones, apóstrofos y puntos. Todos los mensajes de validación están en castellano (también los de Mongoose por defecto y los de tipo, p. ej. `nivel: "alto"`) | Aceptar cualquier texto y escapar al mostrar | React ya escapa al pintar, pero estos datos acaban en emails HTML (SendGrid) y en otros servicios (`JugadorMV`): mejor no guardar marcado ni basura. Los mensajes los ve el usuario debajo de cada campo |
| 2026-12-08 | `POST /auth/refresh` (con JWT): devuelve un token nuevo con los datos actuales de la cuenta; 401 si la cuenta ya no existe | Pedir la contraseña otra vez · esperar al siguiente login | El frontend lo pide al cambiar el nombre para que el menú lo muestre al momento. También sirve para que un `admin_club` reciba su `clubId` tras `club.creado` sin volver a entrar |
| 2026-12-08 | Cliente de SendGrid con `fetch` nativo + `bottleneck` (rate limit) + `opossum` (circuit breaker), un email por destinatario. Solo `429`, `5xx`, red y timeout abren el circuito. Sin `SENDGRID_API_KEY` no se envía nada | `@sendgrid/mail` · un email con todos los destinatarios | Una dependencia menos y control total del timeout. Un email por jugador evita que vean los correos de los demás y permite contar los fallos uno a uno. Detalle y plan elegido en [APIS-EXTERNAS.md](APIS-EXTERNAS.md) |
| 2026-12-16 | Eventos con `amqplib` y su **reconexión automática** (`recovery`). La API arranca y funciona sin broker: `jugador.*` se publica sin esperar la respuesta (3 intentos con canal de confirmación; si fallan, log) y el consumidor se reengancha solo al volver RabbitMQ. No se declara topología: solo `checkExchange`/`checkQueue` | Reconexión a mano · que el servicio no arranque sin broker | La reconexión ya viene en amqplib 2. comunicacion.md §8: la operación del usuario no se deshace si el broker falla. La topología es de P3 (infra/rabbitmq) |
| 2026-12-16 | Consumidor: idempotencia con `processed_events` (TTL 7 días, se marca **después** de procesar), reintentos reencolando con `x-retries` (espera de 1, 2 y 3 s) y después `nack` a `padelcloud.dlq`. Un mensaje que no es JSON o sin `id` va directo a la DLQ; versiones y tipos desconocidos se confirman y se registran | `nack` con requeue · reintentos sin espera | Requeue inmediato entra en bucle; reintentar sin esperar no sirve ante una caída corta de Mongo. Un mensaje mal formado no se arregla reintentando |
| 2026-12-16 | `elo.actualizado` guarda el `occurredAt` aplicado (`eloActualizadoEn`, oculto en la API) e ignora eventos más antiguos. `club.eliminado` solo quita el club si el admin sigue en **ese** club | Aplicar siempre el último que llega | comunicacion.md §8: el orden no está garantizado |
| 2026-12-16 | `reserva.cancelada` avisa a los jugadores de `data.jugadores`, menos a `canceladaPor` (quien canceló, desde el 2026-12-28), salvo con `motivo: eliminada`. Si falla el email de alguno, el evento se da por procesado | Reintentar el evento si falla algún email | Reintentar reenviaría el email a quien ya lo recibió. Quien cancela ya lo sabe; si el evento no trae `canceladaPor`, se avisa a todos |
| 2026-12-16 | Métricas propias en `/metrics`: `emails_total{resultado}`, `sendgrid_circuito_estado` (0 cerrado, 1 semiabierto, 2 abierto), `eventos_publicados_total{type,resultado}` y `eventos_consumidos_total{type,resultado}`. El login no tiene métrica propia: sale de `http_requests_total` de `/api/v1/auth/login` por estado (200, 401, 429) | Contadores de login aparte · etiquetar con el motivo exacto del error | Lo que ya mide el middleware HTTP no se duplica. En los eventos consumidos, un `type` desconocido se etiqueta `otro` para que nadie infle la cardinalidad publicando tipos inventados |
| 2026-12-16 | Panel propio de Grafana (avanzada j) en [`infra/monitoring/grafana/dashboards/jugadores.json`](../../infra/monitoring/grafana/dashboards/jugadores.json): API (sin `/health` ni `/metrics`), login y su límite, SendGrid y eventos | Panel solo HTTP | Que se vean las otras avanzadas en funcionamiento: (e) cola llena, (g) circuito, (i) 429 del login |
| 2026-12-07 | `elo`, `rol`, `clubId`, `id` y fechas se ignoran si vienen en el cuerpo (en `PUT` tampoco se puede cambiar el `rol`) | Rechazarlos con 400 | comunicacion.md §2: los campos que calcula el servidor se ignoran. Cambiar de rol con un `PUT` sería una escalada de privilegios |
| 2026-12-07 | `PUT` reemplaza los campos editables (`nombre`, `email`, `nivel`, `posicion`, `ciudad`, `disponibilidad`): los opcionales que no se envían vuelven a su valor por defecto. `password` es opcional en el `PUT`: si viene, se cambia | Actualización parcial | Semántica REST estricta (CLAUDE.md §9). No hay que reenviar la contraseña en cada edición del perfil |
| 2026-12-07 | Solo el propio jugador edita o borra su perfil (`403 FORBIDDEN`). Orden de comprobación: token (401) → formato del id (400) → propietario (403) → existencia (404) | 404 antes que 403 | No se consulta la BD para peticiones sobre perfiles ajenos |
| 2026-12-07 | El `email` solo aparece en las respuestas sobre el propio perfil; en el listado y en los perfiles de otros se omite. `passwordHash` no sale nunca | Devolverlo siempre | Es un dato personal y no lo necesita nadie más |
| 2026-12-07 | `GET /jugadores`: `nivel` exacto, `ciudad` sin distinguir mayúsculas ni tildes (collation `es`, fuerza 1), orden por nombre, `limit`/`offset` con `X-Total-Count` | Filtros por rango de nivel | El contrato de CLAUDE.md §5 solo pide `nivel` y `ciudad`. «cadiz» encuentra «Cádiz» |
| 2026-12-07 | `disponibilidad`: franjas `{ dias: [1..7], apertura: "HH:MM", cierre: "HH:MM" }` (1 = lunes), con `cierre` posterior a `apertura` | Texto libre | El mismo formato que el `horario` de Clubes ([docs/clubes](../clubes/README.md)) |
| 2026-12-07 | En los errores de validación, `details[].field` es la ruta completa del campo (`disponibilidad.0.cierre`) | Solo el nombre (`cierre`) | El frontend sabe qué franja marcar |
| 2026-12-07 | Login: misma respuesta `401 INVALID_CREDENTIALS` si el email no existe o la contraseña es incorrecta, y en ambos casos se calcula un scrypt (contra un hash de relleno si no hay cuenta). `email` y `password` tienen que ser texto | Mensajes distintos | No se puede averiguar qué emails están registrados ni por el mensaje ni por el tiempo de respuesta. Exigir texto evita inyecciones NoSQL como `{ "$ne": null }` |
| 2026-12-07 | Límite de **5 intentos fallidos por minuto e IP** en `POST /auth/login` (express-rate-limit, cabeceras draft-6 como el gateway); los logins correctos no cuentan | Contar todos los intentos | Frena la fuerza bruta igual y no bloquea a quien entra varias veces bien (p. ej. los tests de integración desde la misma IP del CI) |
| 2026-12-07 | El contador del límite vive en memoria del proceso | Redis | Jugadores se despliega con **una sola réplica** en Kubero (decisión de P1), así que el contador es único |
| 2026-12-07 | `TRUST_PROXY` como en el gateway (**en Kubero: `TRUST_PROXY=loopback, uniquelocal`**) y el gateway reenvía `X-Forwarded-For` (`xfwd`) | Limitar por la IP de la conexión | Detrás del gateway todas las peticiones llegan desde su IP: sin esto, todos los usuarios compartirían los 5 intentos |
| 2026-12-07 | `openapi.yaml` en la raíz del servicio, servido con Swagger UI en `/api/v1/docs` y en JSON en `/api/v1/docs/openapi.json`. Un test comprueba que documenta exactamente los endpoints implementados | Generarlo desde el código | El contrato se lee y se revisa como un documento; el test evita que se desfase |
| 2026-12-30 | Un `admin_club` no puede borrar su cuenta mientras gestione un club: `DELETE /jugadores/{id}` devuelve `409 CONFLICT` si `clubId` no es `null`; primero tiene que dar de baja su club. **Limitación conocida:** si borra la cuenta entre el alta del club y la llegada del evento `club.creado`, el club se queda sin gestor | Borrar la cuenta y dejar el club sin gestor | Evita dejar un club huérfano sin nadie que pueda gestionarlo o darlo de baja. El filtro `clubId: null` va en el propio `findOneAndDelete` para evitar la carrera si el club se asigna entre medias |

## Claves y tokens de desarrollo (para todas las parejas)

- **Validar tokens en vuestro servicio:** copiad `JWT_PUBLIC_KEY` de [`services/jugadores/.env.example`](../../services/jugadores/.env.example) a vuestro `.env`. Viene en una línea con `\n`: convertidlo con `value.replace(/\\n/g, '\n')` antes de pasarlo a `jwt.verify(token, key, { algorithms: ['RS256'], issuer: 'padelcloud-jugadores' })`.
- **Generar un token de prueba** (2 h de validez), desde `services/jugadores/` con `cp .env.example .env` y `npm ci` hechos:

  ```bash
  npm run -s token                                # jugador con id aleatorio
  npm run -s token -- admin_club <clubId>         # admin de ese club
  npm run -s token -- jugador _ <jugadorId>       # jugador concreto (el clubId se ignora)
  ```

- **En vuestros tests** no hace falta esta clave: generad un par en memoria con `crypto.generateKeyPairSync('rsa', …)` (ver [`tests/setup.js`](../../services/jugadores/tests/setup.js)).
- **Mongo en memoria con Jest:** el driver 7.x de MongoDB necesita `mongoose.connect(uri, { runtimeAdapters: { os: require('node:os') } })` dentro de Jest (ver [`tests/helpers/db.js`](../../services/jugadores/tests/helpers/db.js)).

## 3. Desarrollo final

Qué se ha implementado al final (endpoints, modelos, eventos, características avanzadas), con enlaces al código.

Estado actual (diciembre 2026):

- Modelo `Jugador` con validación Mongoose ([src/models/jugador.js](../../services/jugadores/src/models/jugador.js)): email único, `nivel` 1–7, `elo` 1500 inicial, franjas de disponibilidad.
- CRUD de `/api/v1/jugadores` ([rutas](../../services/jugadores/src/routes/v1/jugadores.js) · [controlador](../../services/jugadores/src/controllers/jugadores.js) · [lógica](../../services/jugadores/src/services/jugadores.js)): `POST` público (201 + `Location`, 409 `EMAIL_ALREADY_EXISTS`), `GET` con filtros y paginación, `GET /{id}`, `PUT` y `DELETE` con JWT.
- `POST /api/v1/auth/login` ([lógica](../../services/jugadores/src/services/auth.js)): JWT RS256 de 2 h con `sub`, `rol`, `nombre` y el `clubId` de un `admin_club`. Límite de intentos fallidos en [loginThrottle.js](../../services/jugadores/src/middlewares/loginThrottle.js) (avanzada i).
- Documentación OpenAPI en [openapi.yaml](../../services/jugadores/openapi.yaml), servida en `/api/v1/docs` y, a través del gateway, en `/api/v1/docs/jugadores/`.
- Tests de componente en [tests/component/](../../services/jugadores/tests/component/): CRUD, login y límite de intentos, documentación, JWT, endpoints técnicos, SendGrid y eventos.
- Tests out-of-process en [tests/outofprocess/](../../services/jugadores/tests/outofprocess/): alta, login, CRUD con el token y errores 400/401/403/404/409 contra el contenedor. Desde `services/jugadores`: `docker compose up --build --wait` y `npm run test:outofprocess` (`BASE_URL`, por defecto `http://localhost:3000`). `npm test` no los incluye, porque necesitan Docker; la CI ejecuta los dos.
- `POST /api/v1/auth/refresh`: token nuevo con los datos actuales de la cuenta.
- Frontend ([features/jugadores/](../../frontend/src/features/jugadores/)): `/registro` crea la cuenta (jugador o gestor de club, este sin datos de juego) e inicia sesión; `/perfil` edita el perfil propio (con la disponibilidad por franjas y el cambio de contraseña) y borra la cuenta; `/jugadores` busca jugadores por ciudad y nivel, con paginación, y `/jugadores/{id}` muestra la ficha de otro jugador (sin su email).
- Aviso por email de reservas canceladas ([cliente SendGrid](../../services/jugadores/src/clients/sendgrid.js) con rate limit y circuit breaker · [plantilla](../../services/jugadores/src/services/emails.js) · [envío a los jugadores](../../services/jugadores/src/services/notificaciones.js)). Lo dispara el consumidor de `reserva.cancelada`.
- Métricas y panel de Grafana (avanzada j): [métricas HTTP](../../services/jugadores/src/middlewares/metrics.js) (con la ruta completa también en las respuestas de error), [emails y circuito](../../services/jugadores/src/clients/sendgrid.js), eventos [publicados](../../services/jugadores/src/events/publisher.js) y [consumidos](../../services/jugadores/src/events/consumer.js), y el [panel](../../infra/monitoring/grafana/dashboards/jugadores.json) en Grafana → Dashboards → PadelCloud → «Jugadores (P1)».
- Eventos ([src/events/](../../services/jugadores/src/events/)): [publica](../../services/jugadores/src/events/publisher.js) `jugador.creado`, `jugador.actualizado` y `jugador.eliminado` (solo cuentas `jugador`) y [consume](../../services/jugadores/src/events/consumer.js) `reserva.cancelada` (email), `elo.actualizado` (ELO del perfil) y `club.creado` / `club.eliminado` (`clubId` del admin), con idempotencia, reintentos y DLQ. [Conexión](../../services/jugadores/src/events/broker.js) con reconexión automática. `RABBITMQ_URL` vacía = sin eventos (tests y desarrollo sin broker). El `docker-compose.yml` del servicio incluye el RabbitMQ de P3.

## 4. Cambios en contratos compartidos

Cambios que afectan a otras parejas (API, eventos, pricing): qué cambia, con quién se acordó y cuándo. Recuerda actualizar también CLAUDE.md.

**2026-12-08 · Cuentas `admin_club` sin datos de juego** (afecta a P4): `GET /api/v1/jugadores` solo devuelve cuentas `jugador`, y un `admin_club` no tiene `nivel`, `elo`, `posicion`, `ciudad` ni `disponibilidad`. Los eventos `jugador.*` solo se publican para cuentas `jugador`. P4 lo tiene en cuenta desde el 2026-12-10 ([docs/partidos](../partidos/README.md)).

**2026-12-28 · `canceladaPor` en `reserva.cancelada`** (acordado con P3, #119): campo opcional, sin subir `version`, con el id de quien canceló cuando `motivo` es `usuario`. Jugadores no le envía el email.

**2026-12-30 · `409 CONFLICT` al borrar un gestor con club** (afecta a P2): `DELETE /api/v1/jugadores/{id}` rechaza con `409 CONFLICT` el borrado de una cuenta `admin_club` que tiene `clubId` asignado. El gestor debe dar de baja primero su club desde el panel del club (P2, `DELETE /api/v1/clubes/{id}`), cuyo evento `club.eliminado` limpia `clubId` en Jugadores.
