# PLAN · Partidos/Torneos + Ranking + Monitorización (P4)

> Estado vivo del trabajo de P4 (Jesús Villalba @jesvii · Juan Ramírez @Juanramire). Las **reglas** están en `CLAUDE.md`; aquí solo **qué falta, quién lo hace y para qué cuenta**.
> Fuente de requisitos: `Proyecto-2027.pdf`. Contratos: `docs/entregas/01-diseno/` (reparto.md, comunicacion.md, pricing.md).
> Última actualización: 2 ene 2027 · Estado: en `dev`, `PUT` de partidos (T12), saga de torneos (T21), `POST /elo` (T30), `GET /ranking` (T31), publicador (T40) y consumidores (T41) de eventos, unirse y salir (T13), matchmaking (T14), partidos pasados (T49), tests de integración (T45), compose global (T46), métricas (T50), paneles de Grafana (T51) frontend de partidos (T53) y datos de los jugadores en la API (T59). Siguiente de Juan, T52 y T32.

## Cómo se usa este fichero (para Claude y para nosotros)

1. Al empezar una sesión: «sigue con el PLAN.md» → Claude elige la **primera tarea sin marcar del hito actual** asignada a quien pregunta, la propone y espera el OK antes de tocar código.
2. Una tarea = una rama `partidos/feat/<desc>` o `ranking/feat/<desc>` = un PR a `dev`.
3. Al terminar: marcar `[x]`, añadir el enlace del PR y apuntar en el **Registro** (abajo) cualquier decisión. Si una decisión cambia contratos, va también a `docs/partidos/README.md` §2.
4. Si aparece trabajo nuevo, se añade como tarea con su ID, su requisito y su responsable; no se trabaja fuera del plan.

Leyenda de lo que cubre cada tarea:
- **B** = requisito del microservicio básico (necesario para cualquier nota > 4).
- **A(x)** = característica avanzada de microservicio (letra de `reparto.md`). Para 9 hacen falta 5, para 10 hacen falta 6.
- **App** = característica avanzada de aplicación. Para 9 hacen falta 3, para 10 hacen falta 4 (las cuenta todo el equipo).
- **N5/N7/N9/N10** = nivel de nota que exige el requisito.

## Cuenta de niveles (objetivo: 9 asegurado, 10 con margen)

✅ hecho y en `dev` · ◐ a medias (se indica qué falta) · ☐ sin empezar. En el total solo cuentan las ✅.

| Avanzadas de microservicio (P4) | Estado |
|---|---|
| (a) Frontend con rutas y navegación | ✅ T53: cuatro rutas propias en `frontend/src/features/partidos/`; T54 añadirá torneos y ranking |
| (b) Vista materializada `JugadorMV` | ✅ T41: la rellenan `jugador.*` y `elo.actualizado` |
| (f) JWT RS256 | ✅ T04 |
| (g) Circuit breaker hacia Reservas y Ranking | ✅ T22 |
| (h) Ranking serverless (Lambda) | ◐ `POST /elo` (T30) y `GET /ranking` (T31), hechos; falta desplegarla en AWS (T32) |
| (i) Feature toggle de rendimiento | ☐ |
| (j) Prometheus + panel de Grafana propio | ✅ T50 (métricas propias: dependencias, circuit breakers, saga y ELO) y T51 (panel «Partidos (P4)» y panel general en `infra/monitoring/grafana/dashboards/`) |
| **Total**: 7 previstas, hacen falta 6 para el 10 → **margen de 1** | 5/7 |

| Avanzadas de aplicación donde P4 aporta | Estado |
|---|---|
| Deshacer transacciones distribuidas (saga de torneo) · **P4 responsable** | ✅ Saga hecha (T21), probada con mocks y, en los tests de integración (T45), con Reservas y SPACE reales: confirmado y compensación |
| Límites de uso en el pricing (`torneosMes`) | ✅ Hecho en la saga (T21), probado con mocks y con el mock de SPACE del compose (T45): un club Pro crea torneos |
| Cola de mensajes (publicar `partido.jugado`, `elo.actualizado`; consumir `jugador.*`, `reserva.cancelada`) | ✅ Publicar (T40) y consumir (T41); P3 enlazó `elo.actualizado` a `partidos.events` en la [#165](https://github.com/PadelCloud/padelcloud/pull/165) (T48) |
| Tests de integración en CI (escenarios de nuestros flujos para `integration.yml` de P1) | ✅ T45: abrir partido y unirse, resultado → ELO y saga (confirmado, compensación y club sin torneos), en [`infra/integration/tests/partidos.test.js`](../../infra/integration/tests/partidos.test.js) |

| Otros requisitos de nivel | Nivel | Estado |
|---|---|---|
| ≥ 30 pruebas de componente, positivas y negativas | N9 | ✅ 297/30 (193 de `/partidos`, 29 de `/torneos`, 18 de la saga, 33 de eventos, 24 de `/health`, errores y JWT) |
| OpenAPI (Swagger) de `/partidos`, `/torneos`, `/ranking` | N7 | ☐ |
| Análisis de la suscripción óptima de AWS Lambda | N9 | ☐ |

---

## Hito 0 · Arranque y deuda · hasta el viernes 12 dic

Prometheus/Grafana en el compose debía estar el 9 dic (`reparto.md` §4): es lo primero.

- [x] **T00** Unirse a un partido con subrecurso: `POST /partidos/{id}/jugadores` (201) y `DELETE /partidos/{id}/jugadores/{jugadorId}` (204), no `PUT` con la lista entera. Acordado con Jesús el 10 dic. · **B (semántica REST, evita el 4)** · Ambos
- [x] **T00b** Decisiones apuntadas en `docs/partidos/README.md` §2 (subrecurso, 403 a `admin_club`, categoría de torneo) y `docs/ranking/README.md` §2 (Atlas con base `ranking` propia, tramos de `categoria`, ELO inicial 1500). · **B** · Ambos
- [x] **T01** Prometheus + Grafana en `infra/monitoring/` (compose propio incluido en `infra/docker-compose.yml`), scraping de todos los `/metrics` y Grafana conectado a Prometheus. Guía para las parejas en `infra/monitoring/README.md`. · **compromiso de equipo** · **Jesús**
- [x] **T02** Esqueleto de `services/partidos/`: Express, `routes/v1` → `controllers` → `services` → `models`, `/health`, middleware de errores con el formato de comunicacion.md §4, ESLint, Jest + Supertest + `mongodb-memory-server`, `npm test` en verde con 1 test. · **B, base de N5+ (calidad de código)** · **Juan** · [PR #13](https://github.com/PadelCloud/padelcloud/pull/13)
- [x] **T03** `Dockerfile` (contexto raíz, `COPY services/partidos/…`) + `.github/workflows/partidos.yml` (lint, test, build de la imagen en cada push). · **B (Docker + CI)** · **Juan** · [PR #14](https://github.com/PadelCloud/padelcloud/pull/14)
- [x] **T04** Middleware JWT RS256 con `JWT_PUBLIC_KEY` y roles `jugador`/`admin_club`, con tokens de prueba del script de P1. · **B (autenticación) + A(f)** · **Jesús**

## Hito 1 · API al 100 % e integración · hasta el martes 16 dic

### Partidos (Juan)
- [x] **T10** Modelo `Partido` con validación Mongoose (estados `abierto`, `completo`, `jugado`, `aplazado`, `cancelado`; 4 jugadores máx.; `reservaId`, `clubId`, `organizadorId`). Transiciones según `docs/partidos/README.md` §2: `jugado` y `cancelado` son finales. · **B (persistencia + validación)** · [PR #15](https://github.com/PadelCloud/padelcloud/pull/15)
- [x] **T11** `POST /partidos { reservaId, nivelObjetivo }`: abre el partido desde una reserva del organizador (`GET` y `PUT` con `abierta: true` en Reservas, ver `docs/partidos/README.md` «Abrir un partido»), 201 + `Location`. `GET` lista con paginación + `X-Total-Count`, `GET /{id}`, `DELETE` 204. · **B (GET/POST/DELETE + códigos)** · [PR #95](https://github.com/PadelCloud/padelcloud/pull/95)
- [x] **T12** `PUT /partidos/{id}` reemplazo completo, incluido el resultado; **idempotente**: solo al **pasar** a `jugado` llama a Ranking y publica eventos. También cancelar, reprogramar un aplazado y los jugadores de los partidos de torneo. Job que reintenta los ELO pendientes. · **B (PUT) + riesgo del 4 si se hace mal** · [PR #154](https://github.com/PadelCloud/padelcloud/pull/154)
- [x] **T13** Subrecurso de jugadores (según T00) con 409 si está completo, 403 si el nivel no encaja (± 0,5) y 403 si es un `admin_club`. Primero se une en Reservas con su JWT y, si falla al guardar, se deshace (`docs/partidos/README.md` «Unirse y salir»). Probado también contra el Reservas real de `dev`. · **B** · [PR #175](https://github.com/PadelCloud/padelcloud/pull/175)
- [x] **T14** Matchmaking: `GET /partidos?abiertos=true&nivel=` restringido por la feature `matchmaking` del plan del club (SPACE, cliente propio en `src/clients/space.js`), y la misma comprobación al abrir con nivel o cambiarlo con `PUT` (`docs/partidos/README.md` «Matchmaking según el plan»). Probado también con el Reservas real y el mock de SPACE. · **App (pricing autoadaptable, N5)** · [PR #176](https://github.com/PadelCloud/padelcloud/pull/176)
- [x] **T15** Tests de componente de partidos: ≥ 15 (crear OK/sin token/datos inválidos/Reservas 409, PUT idempotente, unirse completo, matchmaking sin plan → 403…). · **N9 (30 tests)**
  - Hay 193, con los de unirse (T13) y los de matchmaking (T14).

### Torneos + saga (Jesús)
- [x] **T20** Modelo `Torneo` (estados `pendiente`, `confirmado`, `rechazado`) y CRUD `/torneos` para `admin_club`: el `POST` guarda `pendiente` (la saga llega en T21), `PUT` con `inscritos`, `DELETE` libera las reservas (409 si hay un partido `jugado`). Decisiones en `docs/partidos/README.md` §2 (27 dic). · **B** · [PR #151](https://github.com/PadelCloud/padelcloud/pull/151)
- [x] **T21** `services/torneoSaga.js`: comprueba `torneos`/`torneosMes` en SPACE → reserva cada partido → si falla una, `DELETE` de las creadas (404 cuenta como compensada) → `rechazado` + `revert` de `torneosMes`; si todo va bien, `confirmado`. Crea un `Partido` por reserva con `torneoId` y sin jugadores (los pone el admin con `PUT`, T12). Las reservas pasan por la antelación y `reservasMes` del club (`docs/partidos/README.md` «Crear torneo (saga)»). Antes de marcarlo `confirmado`, comprobar que el torneo sigue existiendo (un `DELETE` a mitad de la saga); si no, compensar (revisión de Juan en la #151). · **App (deshacer transacciones) + App (límites de uso)** · [PR #153](https://github.com/PadelCloud/padelcloud/pull/153)
- [x] **T22** Clientes `src/clients/reservas.js` y `ranking.js` con `opossum` + timeout; Reservas caído → 503. · **A(g)**
- [x] **T23** Tests de la saga: todo OK → `confirmado`; falla una → compensación + `rechazado`; Reservas caído → 503; límite `torneosMes` agotado → 403. + CRUD torneos. ≥ 15: hay 18 de la saga y 29 del CRUD. · **N9 (30 tests)** · [PR #151](https://github.com/PadelCloud/padelcloud/pull/151) y [PR #153](https://github.com/PadelCloud/padelcloud/pull/153)

### Ranking Lambda (Juan)
- [x] **T30** `services/ranking/`: handler `POST /elo` (idempotente por `partidoId`, actualiza `jugadores` y `participaciones`) protegido con `x-api-key`. · **A(h)** · [PR #98](https://github.com/PadelCloud/padelcloud/pull/98)
  - **Plan B (si AWS Lambda no está disponible):** el mismo `handler` se sirve desde un contenedor con un adaptador HTTP mínimo ([`services/ranking/src/local.js`](../ranking/src/local.js), `npm start`), que convierte la petición en el evento de Function URL. Es también lo que se usa en el compose y en los tests out-of-process (T32/T55); su Mongo tiene que ser un replica set (`--replSet`), porque `POST /elo` usa transacciones.
- [x] **T31** `GET /ranking` general y `?club=` (403 `FEATURE_NOT_IN_PLAN` sin `rankingClub`), filtros `ciudad` y `categoria`, paginación + `X-Total-Count`. Cliente propio de SPACE (`docs/ranking/README.md` «`GET /ranking`»). · **A(h) + App (pricing)** · [#77](https://github.com/PadelCloud/padelcloud/issues/77) · [PR #191](https://github.com/PadelCloud/padelcloud/pull/191)
  - Antes de fusionarla tiene que entrar la [PR #190](https://github.com/PadelCloud/padelcloud/pull/190) (variables de SPACE de Ranking en el compose): sin ellas el contenedor no arranca.
- [ ] **T32** Tests unitarios de la Lambda (ELO, idempotencia, filtros) y despliegue en AWS (Function URL) con `ranking.yml`. · **A(h), CI**
  - ✅ CI y contenedor: `ranking.yml` (lint, tests e imagen), `Dockerfile` del plan B y `GET /health`. ✅ Tests de los filtros (con T31). Falta: despliegue en AWS (con `SPACE_URL` y `SPACE_API_KEY`, obligatorias desde T31) y pasar la URL a P1.
- [ ] **T33** Quitar del ranking a quien borra su cuenta: Ranking no recibe `jugador.eliminado`, así que su nombre y su ciudad siguen saliendo en una ruta pública. Decidir cómo se entera (por ejemplo, que Partidos, que ya consume el evento, llame a la Lambda). · **B (privacidad)** · Por asignar

### Eventos (Jesús)
- [x] **T40** Publicador en `src/events/publisher.js` con la firma `publicar(type, data, { occurredAt } = {})` (acordada con Juan el 27 dic para T12): `partido.jugado` y `elo.actualizado` (los espera P1 el 16 dic). `elo.actualizado` lleva `occurredAt = calculadoEn` de la respuesta de `POST /elo`, nunca la hora de publicar (`docs/ranking/README.md` §2 y §4). T12 lo llama sin `await`: nunca rechaza y no retrasa la respuesta. · **App (cola de mensajes)** · [PR #155](https://github.com/PadelCloud/padelcloud/pull/155)
- [x] **T41** Consumidor `jugador.*` → `JugadorMV`; consumidor `reserva.cancelada` → partido `aplazado`. Tests con el canal mockeado. El modelo `src/models/jugadorMV.js` ya existe (T12): hasta que se rellene, los ELO quedan pendientes. **También nuestro propio `elo.actualizado` → `elo` de la `JugadorMV`** (P1 no republica `jugador.actualizado`): enlazarlo a `partidos.events`, guardar `eloActualizadoEn` e ignorar el `elo` de `jugador.actualizado` (`docs/ranking/README.md` §4). · **A(b) + App (cola de mensajes)**
  - ✅ P3 enlazó `elo.actualizado` a `partidos.events` en la [PR #165](https://github.com/PadelCloud/padelcloud/pull/165).

### Integración
- [x] **T45** Escenarios de integración de nuestros flujos (crear partido → reserva; resultado → ELO; torneo con compensación) para `integration.yml` de P1, en [`infra/integration/tests/partidos.test.js`](../../infra/integration/tests/partidos.test.js). Incluye el de matchmaking de la [#176](https://github.com/PadelCloud/padelcloud/pull/176) (nivel en un club Básico → 403 y la reserva sigue cerrada). · **App (tests de integración)** · Ambos · [#55](https://github.com/PadelCloud/padelcloud/issues/55)
- [x] **T46** Añadir Partidos y Ranking a `infra/docker-compose.yml`, con el mock de SPACE (`http://space-mock:5403`), RabbitMQ y un Mongo en replica set para Ranking. PR aparte, porque es de P1. Lo necesita T45. · **App (tests de integración)** · **Jesús** · [#158](https://github.com/PadelCloud/padelcloud/issues/158)
  - ✅ [PR #170](https://github.com/PadelCloud/padelcloud/pull/170).
- [x] **T47** Más `timeout` en el gateway para el servicio `partidos` (`gateway/src/config/index.js`, 3 s por defecto; Ranking ya tiene 5 s). Vale para `/torneos` (la saga hace muchas reservas) y `/partidos` (el `PUT` del resultado espera a la Lambda hasta 5 s). · **B** · **Juan** · [#159](https://github.com/PadelCloud/padelcloud/issues/159)
  - ✅ `timeout: 10_000` en la entrada de `partidos`: [PR #168](https://github.com/PadelCloud/padelcloud/pull/168).
- [x] **T48** Lo que falta de P3 para que nuestros flujos funcionen de verdad. Al hacerse cada punto, se marca con el enlace a su PR. · **B + App (saga, cola de mensajes)** · **Juan** · [#160](https://github.com/PadelCloud/padelcloud/issues/160)
  - (1) `abierta` y `/reservas/{id}/jugadores`. Acordado el 11 dic ([#16](https://github.com/PadelCloud/padelcloud/pull/16)). ✅ [PR #163](https://github.com/PadelCloud/padelcloud/pull/163).
  - (2) Reservas **sin jugadores** si las crea un `admin_club`, para los partidos de la saga. Detectado en la revisión de la [#153](https://github.com/PadelCloud/padelcloud/pull/153). ✅ [PR #163](https://github.com/PadelCloud/padelcloud/pull/163).
  - (3) Enlazar `elo.actualizado` a `partidos.events` (T41). ✅ [PR #165](https://github.com/PadelCloud/padelcloud/pull/165).
- [x] **T49** Que `GET /partidos?abiertos=true` no enseñe partidos cuya hora ya ha pasado: el partido no guarda la fecha de su reserva, así que uno `abierto` sigue saliendo aunque ya nadie pueda unirse. Antes de T53. · **B** · **Juan** · [#189](https://github.com/PadelCloud/padelcloud/issues/189) · [PR #192](https://github.com/PadelCloud/padelcloud/pull/192)

## Hito 2 · Avanzadas, frontend y despliegue · 17 dic → 8 ene

- [x] **T50** `/metrics` con `prom-client`: latencia HTTP, sagas confirmadas/rechazadas, estado de los circuit breakers, llamadas a la Lambda (`docs/partidos/README.md` «Métricas (T50)»). · **A(j)** · **Jesús**
- [x] **T51** Panel propio de Grafana de Partidos + panel general de la aplicación (`infra/monitoring/`, README «Paneles»). · **A(j) + compromiso de equipo** · **Jesús**
- [ ] **T52** Feature toggle **de rendimiento**: si la Lambda supera un umbral de latencia o el breaker está abierto, se apaga el matchmaking y el ELO queda pendiente de recalcular (reintento posterior, sin doble cálculo). Configurable por variable de entorno. · **A(i)** · **Juan**
- [x] **T53** Frontend `frontend/src/features/partidos/` con rutas: partidos abiertos, detalle y unirse, registrar resultado. · **B (frontend) + A(a)** · **Juan**
  - ✅ `GET /partidos?jugador=` para la pestaña «Mis partidos»: un partido `completo` ya no sale en los abiertos, y hay que encontrarlo para registrar el resultado.
  - ✅ Las cuatro pantallas (`docs/partidos/README.md` «Frontend de partidos (T53)»).
- [ ] **T54** Frontend: torneos (crear y ver estado) y ranking (general y de club), ocultando lo que el plan no incluye. · **B + A(a) + App (pricing)** · **Jesús**
- [ ] **T55** Tests out-of-process contra el contenedor (`tests/outofprocess/`) en el CI. · **B (in- y out-of-process)** · Ambos
- [ ] **T56** Completar hasta ≥ 30 tests de componente (contar en `ENTREGA.md`). · **N9** · Ambos
  - ✅ Hay 297. Solo falta contarlos en `ENTREGA.md` (T60).
- [ ] **T57** OpenAPI (`swagger-ui-express` en `/api/v1/docs`) de partidos y torneos; spec del ranking. · **N7 + B (documentación API)** · **Juan**
- [ ] **T58** Despliegue en Kubero con variables configuradas en la app (nunca en el repo) y comprobación de la URL pública vía gateway. · **B (desplegado en la nube)** · **Jesús**
  - Kubero está en el servidor de Jesús Pons (P1); las apps de P4 las configura Jesús Villalba. Apps `partidos` y `ranking` (Ranking en contenedor, plan B), variables y comprobación en [docs/partidos «Despliegue en Kubero (T58)»](../../docs/partidos/README.md#despliegue-en-kubero-t58).
- [x] **T59** Que `GET /partidos` devuelva el nombre y el nivel de cada jugador, que ya están en `JugadorMV`: hoy el frontend los pide uno a uno (hasta 48 peticiones por página) y el gateway corta a las 120 por minuto. Conviene antes de T57. · **B** · **Juan** · [#199](https://github.com/PadelCloud/padelcloud/issues/199)
  - ✅ Campo `datosJugadores`, de solo lectura, en todas las respuestas de un partido; el frontend ya no pide los jugadores uno a uno (`docs/partidos/README.md` §2).
- [ ] **T65** Que el aviso «Ya tienes otra reserva a esa hora» no dependa del texto de Reservas: pedir a P3 un código propio para ese 409 o, si no, un test de integración que fije el mensaje. · **B** · **Juan** · [#200](https://github.com/PadelCloud/padelcloud/issues/200)

## Hito 3 · Entrega final · hasta el martes 13 ene

- [ ] **T60** `docs/partidos/ENTREGA.md`: nivel (10), descripción, descomposición, customer agreement (enlace), API, **justificación de cada requisito con enlaces al código**, horas, uso de la IA. · **N5 (sin esto se penaliza)** · Ambos
- [ ] **T61** `docs/partidos/APIS-EXTERNAS.md`: ficha técnica de AWS Lambda + análisis de la suscripción óptima (capa gratuita vs. estimación de peticiones/mes). · **N5 + N9** · **Juan**
- [ ] **T62** Horas por persona exportadas de Clockify/Toggl. · **N5** · Ambos (registrar desde hoy)
- [ ] **T63** Nuestra parte del vídeo de demostración y de la presentación de 30 min (diseño de Partidos/Ranking, saga, métricas). · **N5** · Ambos
- [ ] **T64** Repaso final: semántica REST de cada endpoint, `npm test`, `npm run lint`, `docker build`, tablas de este plan en verde. · **evita el 4** · Ambos

## Dependencias de otras parejas

| Qué | De quién | Cuándo | Estado (29 dic) | Mientras tanto |
|---|---|---|---|---|
| Claves RS256 de desarrollo y script de tokens | P1 | 4 dic | ✅ En `dev` (PR #2): claves en `services/jugadores/.env.example` y `npm run token` en jugadores | En los tests, par de claves generado en `tests/setup.js` (T04) |
| Nombres de features en `infra/pricing/` y mock de SPACE | P2 | 4 dic | ✅ En `dev`: especificación, documentación y mock en `infra/pricing/` | — (se usa en T14 y T21) |
| RabbitMQ en el compose | P3 | 4 dic | ✅ En `dev` (PR #3) | Canal mockeado en tests |
| API de `/reservas` (CRUD, `abierta` y `/reservas/{id}/jugadores`) | P3 | 9 dic | ✅ En `dev` ([PR #163](https://github.com/PadelCloud/padelcloud/pull/163)). Al crear una reserva comprueba la pista, el horario del club y los límites del plan en SPACE (antelación y `reservasMes`), también en las de la saga ([PR #178](https://github.com/PadelCloud/padelcloud/pull/178)) | Mock del cliente en los tests de componente |
| Gateway enrutando `/api/v1/partidos`, `/torneos`, `/ranking` | P1 | 9 dic | ✅ En `dev` (PR #4): `PARTIDOS_URL` para `/partidos` y `/torneos`, `RANKING_URL` para `/ranking` (`GET` público) | — |

## Reparto: criterio

Cada uno tiene **código propio en backend, frontend y tests** para que quede evidencia individual (el PDF penaliza a quien no la tenga). Juan: Partidos, Lambda de Ranking, toggle, OpenAPI. Jesús: Torneos y saga, clientes con circuit breaker, eventos, JWT, monitorización, despliegue. Los PR se revisan entre los dos. **Aceptado por los dos el 10 dic.**

## Registro

| Fecha | Qué | PR / decisión |
|---|---|---|
| 10 dic | Creado el plan | — |
| 10 dic | Unirse a partido = subrecurso `POST`/`DELETE /partidos/{id}/jugadores` (T00) | Acordado Juan + Jesús · [PR #151](https://github.com/PadelCloud/padelcloud/pull/151) |
| 10 dic | Reparto de tareas aceptado | Acordado Juan + Jesús · [PR #151](https://github.com/PadelCloud/padelcloud/pull/151) |
| 10 dic | Ranking en Atlas (base `ranking` propia), tramos de `categoria`, ELO inicial 1500, 403 a `admin_club` al unirse (T00b) | `docs/partidos/README.md` y `docs/ranking/README.md` §2 · PR #9 |
| 10 dic | Nuevo estado `cancelado`: lo pone el organizador con `PUT` y cancela también la reserva. Es distinto de `aplazado` (lluvia, etc.). Falta confirmarlo con P3 | `docs/partidos/README.md` §2 y §4 · PR #10 |
| 10 dic | Revisión de Juan en el PR #10: `PUT` idempotente en estados finales (200 sin efectos), `organizadorId`, primero se cancela la reserva (si falla, 503), `DELETE` borra también la reserva. Pendiente con P3: que los que se unen entren en la reserva (T13) | `docs/partidos/README.md` §2 y §4 · PR #10 |
| 11 dic | Monitorización (T01): compose propio en `infra/monitoring/`, etiqueta `service` en cada serie y métricas HTTP comunes (`http_requests_total`, `http_request_duration_seconds`) para el panel general | `docs/infra/README.md` §2 |
| 11 dic | Esqueleto de Partidos (T02): `/health`, `/metrics` con las métricas HTTP comunes (`http_requests_total`, `http_request_duration_seconds`, como en el PR #11), errores con el formato de comunicacion.md §4 y `X-Request-Id`. Actualizada la tabla de dependencias | [PR #13](https://github.com/PadelCloud/padelcloud/pull/13) |
| 11 dic | Dockerfile según la plantilla de P1 (raíz como contexto, `HEALTHCHECK` en `/health`) y `partidos.yml` sobre `service.yml`. Hay que añadir el check `partidos / build` a los obligatorios de `dev` y `main` | [PR #14](https://github.com/PadelCloud/padelcloud/pull/14) |
| 11 dic | Modelo `Partido` (T10): `reservaId` único (un partido por reserva), `nivelObjetivo` opcional (sin nivel no hay matchmaking), `abierto` < 4 jugadores y `completo`/`jugado` = 4 (así T11 puede guardar como `completo` una reserva que ya trae 4), `resultado` en sets `{ pareja1, pareja2 }` solo si `jugado`. Las transiciones están en `partidoEstados.js` y las aplica el servicio (T12), no el modelo. Tests del traductor de errores de Mongoose pendientes de T02 y `INTERNAL_KEY` (clave compartida con Reservas para T13) obligatoria en la config. Los tests del modelo van en `tests/unit/` y no cuentan para los 30 de componente | [PR #15](https://github.com/PadelCloud/padelcloud/pull/15) |
| 14 dic | Revisión de Jesús en el PR #15: un partido `jugado` necesita una pareja ganadora con la regla de los clubes: más sets terminados y, si empatan, quien vaya por delante en el set a medias, que solo puede ser el último (`ganadora(sets)`, reutilizable en T12) y las parejas las define el orden de `jugadores` (`[0]` y `[1]` contra `[2]` y `[3]`; T21 tiene que respetarlo) | `docs/partidos/README.md` §3 · [PR #15](https://github.com/PadelCloud/padelcloud/pull/15) |
| 16 dic | API de partidos (T11): solo el **creador de la reserva** abre un partido (un `admin_club` → 403). Nuevo campo interno `jugadoresReserva` (los que venían en la reserva) para que el `DELETE` solo quite de la reserva a quien se unió por el partido. Si al borrar la reserva ya no existe o está cancelada/empezada, se borra el partido sin más. La comprobación de `matchmaking` en SPACE al abrir pasa a T14. `src/controllers/paginacion.js` sirve también para `/torneos` (T20) | `docs/partidos/README.md` §2 y §3 · [PR #95](https://github.com/PadelCloud/padelcloud/pull/95) |
| 16 dic | Un partido `jugado` no se borra: `DELETE` → 409 `INVALID_STATE` sin llamar a Reservas, porque su resultado ya cuenta en el ELO y en el ranking del club. Uno `cancelado` sí | `docs/partidos/README.md` §2 · [PR #95](https://github.com/PadelCloud/padelcloud/pull/95) |
| 16 dic | Lambda de Ranking (T30): `POST /elo` responde `{ partidoId, calculadoEn, elos }`; `elo.actualizado` lo publica Partidos con `occurredAt = calculadoEn` (hora del primer cálculo, igual en cada repetición); idempotencia y concurrencia en una transacción de Mongo; `x-api-key` mal → 401; plan B con el adaptador `src/local.js`. La `JugadorMV` consume nuestro propio `elo.actualizado` (T41). Pendiente: comunicacion.md §7.4 y §8 en un PR aparte y avisar a P1 | `docs/ranking/README.md` §2–§4 |
| 27 dic | Torneos: el admin manda los partidos (`pistaId`, `inicio`, `fin`) en `POST /torneos` y las parejas con `PUT`; los jugadores de cada partido de torneo, con `PUT /partidos/{id}` (T12), que los mete también en la reserva para que les lleguen los emails (cambiado en la revisión de la #151). `DELETE /torneos/{id}` libera las reservas (409 si hay algún partido `jugado`). La saga hace `revert` de `torneosMes` si acaba `rechazado` y sus reservas pasan por la antelación y `reservasMes` del club. Firma del publicador para T12: `publicar(type, data, { occurredAt })`. Modelo `Torneo` hecho (validación de horas completas, fechas, solapes y plazas) y `src/models/comun.js` | `docs/partidos/README.md` §2 y §3 · Acordado Juan + Jesús · [PR #151](https://github.com/PadelCloud/padelcloud/pull/151) |
| 27 dic | Saga de torneos (T21): un rechazo de Reservas (400/403/404/409) → 201 `rechazado` con `motivoRechazo`; Reservas caído → 503 con el torneo guardado `rechazado`. Cada `reservaId` se apunta en el torneo al crearse, y la que no se puede compensar se queda ahí para liberarla con `DELETE`. `DELETE` a mitad → 409. Cliente propio de SPACE (`consumir`/`revertir`) con `SPACE_URL` y `SPACE_API_KEY` obligatorias. **Pendiente:** añadir Partidos al compose global (con el mock de SPACE) y las dos variables en Kubero (T58) | `docs/partidos/README.md` §2 y «Crear torneo (saga)» |
| 27 dic | Revisión de Juan en la #153: la saga reserva **4 partidos a la vez** para caber en el timeout de 3 s del gateway; un `DELETE` del torneo mientras se compensa da 409 y devuelve igualmente el consumo de SPACE (antes, 500 sin `revert`). **Pendiente:** P3 tiene que aceptar reservas sin jugadores creadas por un `admin_club` (lo habla Juan) y pedir a P1 más timeout para `/api/v1/torneos` | `docs/partidos/README.md` «Crear torneo (saga)» · [PR #153](https://github.com/PadelCloud/padelcloud/pull/153) |
| 27 dic | `PUT` de partidos (T12): reemplazo completo e idempotente. Un `aplazado` se reprograma con `PUT` y otra reserva del mismo club; los jugadores de un partido de torneo entran también en la reserva. `partido.jugado` se publica al guardar y `elo.actualizado` cuando responde Ranking; si falla, `eloPendiente` y un job lo reintenta (`ELO_REINTENTO_MS`). El modelo `JugadorMV` ya existe (lo rellena T41) y `src/events/publisher.js` es un stub (T40) | `docs/partidos/README.md` §2 y §3 · [PR #154](https://github.com/PadelCloud/padelcloud/pull/154) |
| 27 dic | Revisión de Jesús en la #154: el resultado solo se registra con la reserva confirmada y ya empezada (409 si no), para que no quede un partido `jugado` con la reserva cancelada. `publicar` se llama sin `await`. **Pendiente:** el gateway corta a los 3 s y `POST /elo` puede tardar 5 s (Lambda en frío): tratarlo en T52 o pedir a P1 más timeout para `/partidos` | `docs/partidos/README.md` «Al registrar el resultado» · [PR #154](https://github.com/PadelCloud/padelcloud/pull/154) |
| 27 dic | Publicador de eventos (T40): reintentos en memoria (3, con espera) y log + métrica `fallido`, sin outbox; nunca rechaza. Conexión con `recovery` de `amqplib` y `RABBITMQ_URL` opcional. Falta que P3 enlace `elo.actualizado` a `partidos.events` (T41) | `docs/partidos/README.md` §3 «Eventos: publicador» |
| 27 dic | Revisión de Juan en la #155: timeout de 2 s por intento al publicar (un broker que no confirma ya no lo cuelga), `publicar` se llama sin `await`, apagado con orden con `SIGTERM` (cierra RabbitMQ y Mongo) y lock regenerado con npm 11. **T58:** poner `RABBITMQ_URL` en Kubero; sin ella Partidos arranca sin eventos y solo lo avisa en el log | `docs/partidos/README.md` «Eventos: publicador» · [PR #155](https://github.com/PadelCloud/padelcloud/pull/155) |
| 27 dic | Repaso del plan: marcadas T23 y T30, tablas de niveles al día (2/7 avanzadas de microservicio cerradas y 3 a medias) y los pendientes que solo estaban en este Registro, pasados a tareas (T46, T47 y T48) | [PR #157](https://github.com/PadelCloud/padelcloud/pull/157) |
| 27 dic | Consumidores (T41): `partidos.events` con idempotencia (`processed_events`, TTL 7 días), 3 reintentos con `x-retries` y DLQ (directa si los datos son inválidos), métrica `eventos_consumidos_total`. `JugadorMV` con `datosActualizadosEn`/`eloActualizadoEn` contra eventos atrasados; `reserva.cancelada` → `aplazado` subiendo la versión. Marcadas T23 y T30, que ya estaban hechas. **Pendiente:** que P3 enlace `elo.actualizado` | `docs/partidos/README.md` §2 y «Eventos: consumidor» |
| 27 dic | Revisión de Juan en la #156: los eventos se validan con el modelo antes del `updateOne` (uno incompleto va a la DLQ en vez de crear una ficha a medias), `jugador.eliminado` deja la ficha marcada en vez de borrarla (un `jugador.*` atrasado no la recupera), `elo.actualizado` sin `elos` va directo a la DLQ y un canal cerrado durante un reintento ya no tira el proceso | `docs/partidos/README.md` «Eventos: consumidor» · [PR #156](https://github.com/PadelCloud/padelcloud/pull/156) |
| 27 dic | Segunda revisión de Juan en la #156: con `prefetch` 10, dos eventos del mismo jugador sin ficha podían chocar al crearla y perderse el más nuevo (6 de 600 entregas a la vez); ahora el guardado se repite una vez si da `E11000` (0 de 600). `elos: [null]` va a la DLQ. Responsables de T46 (Jesús), T47 y T48 (Juan) confirmados | `docs/partidos/README.md` «Eventos: consumidor» · [PR #156](https://github.com/PadelCloud/padelcloud/pull/156) |
| 29 dic | Unirse y salir (T13): nivel ± 0,5; sin ficha en `JugadorMV`, 503; nadie se sale de un partido empezado (409); con un timeout de Reservas se intenta deshacer el alta; cada uno se une solo a sí mismo. Los cambios a la vez se reintentan con `repetirSiCambia` (también el `PUT`). Probado contra el Reservas real de `dev`. **Límite conocido:** si Reservas procesa el alta después de que Partidos la deshaga, el jugador se queda en la reserva hasta que vuelva a unirse o lo quite el organizador. T47 y los puntos 1 y 2 de T48, hechos por P1 y P3 | `docs/partidos/README.md` §2 y «Unirse y salir» · [PR #175](https://github.com/PadelCloud/padelcloud/pull/175) |
| 29 dic | Matchmaking (T14): al filtrar por nivel no salen los partidos de clubes sin la funcionalidad (nunca 403); en el `PUT` el plan solo se comprueba si cambia el nivel; si el club baja a Básico, sus partidos conservan el nivel. SPACE se consulta una vez por club y se guarda 60 s. `?abiertos=true` no enseña los partidos de torneo. De la revisión de la #175: un `jugadorId` que no es texto da 400. Nueva tarea T49 (partidos abiertos con la hora pasada) | `docs/partidos/README.md` §2 y «Matchmaking según el plan» · [PR #176](https://github.com/PadelCloud/padelcloud/pull/176) |
| 1 ene | `GET /ranking` (T31): `posicion` dentro de la lista filtrada, `ciudad` sin distinguir mayúsculas ni tildes, empates por `jugadorId`. En `?club=`, un club sin contrato en SPACE → 404 (no 500) y el plan se guarda 60 s en memoria. `SPACE_URL` y `SPACE_API_KEY`, obligatorias en Ranking. T48 cerrada (#165) y nueva tarea T33 (cuentas borradas) | `docs/ranking/README.md` §2 y «`GET /ranking`» |
| 2 ene | Nueva ruta `GET /health/live` para la sonda de Kubero (T58): no mira Mongo, para que una caída corta de la base de datos no reinicie el pod. Al crear la app `partidos`, poner el *Health Check* en `/health/live` | `docs/partidos/README.md` §2 |
| 2 ene | Frontend de partidos (T53): cuatro rutas propias, con filtro nuevo `GET /partidos?jugador=` para «Mis partidos». Se une, se sale y se cancela desde el detalle; reprogramar y borrar quedan solo en la API. En el móvil, «Partidos» ocupa la quinta pestaña y «Perfil» pasa a estar solo en Inicio, como en el mockup | `docs/partidos/README.md` §2 · [#80](https://github.com/PadelCloud/padelcloud/issues/80) |
| 2 ene | Revisión de Jesús en la #198: dos mejoras que no bloqueaban, apuntadas como T59 (datos de los jugadores en la API) y T65 (aviso de otra reserva a esa hora) | [PR #198](https://github.com/PadelCloud/padelcloud/pull/198) |
| 2 ene | Datos de los jugadores en la API (T59): `datosJugadores` con nombre y nivel, en el orden de `jugadores`, que sigue siendo la lista de ids. Una consulta a `JugadorMV` por respuesta; quien no está o borró su cuenta sale con `null`. **T58:** sin `RABBITMQ_URL`, en Kubero todos saldrían como «Jugador» | `docs/partidos/README.md` §2 · [#199](https://github.com/PadelCloud/padelcloud/issues/199) |
