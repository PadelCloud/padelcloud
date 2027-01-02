# Ranking (serverless) · decisiones de diseño

> **Pareja dueña:** P4 · Jesús Villalba y Juan Ramírez
>
> Esta carpeta la mantiene solo la pareja dueña. Lo que se decida aquí **prevalece** sobre la propuesta inicial de [CLAUDE.md](../../CLAUDE.md#p4--partidostorneos--ranking).

## 1. Propuesta inicial

Punto de partida: [CLAUDE.md](../../CLAUDE.md#p4--partidostorneos--ranking). Resume aquí lo que se acepta tal cual y lo que se quiere cambiar.

## 2. Decisiones tomadas

| Fecha | Decisión | Alternativas consideradas | Motivo |
|---|---|---|---|
| 2026-12-10 | Datos de la Lambda en **MongoDB Atlas**: base `ranking` propia en el cluster de P4, con un usuario que solo tiene permisos sobre ella (Partidos usa otra base y otro usuario). La conexión se abre fuera del handler y se reutiliza entre invocaciones | DynamoDB | Mismo Mongoose y mismos tests con `mongodb-memory-server` que Partidos. Filtrar por `ciudad`/`categoria`, ordenar por `elo` y contar para `X-Total-Count` es directo; en DynamoDB exigiría índices secundarios y el total no sale barato. Idempotencia con índice único en `partidosProcesados.partidoId`. Como cada servicio tiene su propia `MONGO_URL`, no hay que coordinarlo con otras parejas. Contrapartida: las IPs de la Lambda cambian, así que Atlas admite `0.0.0.0/0` con usuario y contraseña fuertes |
| 2026-12-10 | Tramos de `categoria` por `nivel` (intervalos semiabiertos): `1a` ≥ 5.5 · `2a` [4.5, 5.5) · `3a` [3.5, 4.5) · `4a` [2.5, 3.5) · `5a` < 2.5 | 3 o 4 tramos · calcularla por ELO | Formato `"3a"` como en comunicacion.md §7.5. Jugadores admite cualquier `nivel` entre 1 y 7 y su frontend ofrece pasos de 0,5: los cortes caen en esos pasos y los intervalos semiabiertos cubren cualquier decimal. Sale del nivel declarado, no del ELO, como dice el contrato; la Lambda la recalcula en cada `POST /elo` con el nivel recibido. Tests de los límites 1.0, 2.5, 3.5, 4.5, 5.5 y 7.0 |
| 2026-12-10 | Un jugador que aún no está en la base de la Lambda empieza con **ELO 1500** | Empezar en 1000 o según el nivel | Es el `elo` inicial con el que Jugadores crea los perfiles ([docs/jugadores §3](../jugadores/README.md#3-desarrollo-final)): un único valor de partida en toda la app |
| 2026-12-16 | **`elo.actualizado` lo publica Partidos**, no la Lambda: la Lambda calcula y devuelve los ELO, y Partidos publica el evento (T40) | Que la Lambda publique directamente en RabbitMQ | Es el contrato (comunicacion.md §8 y §10): la Lambda no usa la cola porque Partidos la llama de forma síncrona. Así no hay que abrir RabbitMQ a Internet para que llegue AWS |
| 2026-12-16 | **`occurredAt` de `elo.actualizado` = `calculadoEn`**: la hora en que la Lambda calculó ese partido **por primera vez**. Se guarda en `partidosProcesados` y se devuelve igual en cada repetición | La hora del resultado del partido · la hora de la llamada | Los ELO son acumulados y el que los acumula es la Lambda, en el orden en que los calcula. Jugadores (P1) descarta un `elo.actualizado` con un `occurredAt` anterior al último aplicado. Con la hora del resultado, un partido cuyo ELO se reintenta tarde (Lambda caída, T52) llegaría con fecha antigua aunque ya incluya los partidos posteriores, y P1 lo descartaría. Con la hora de la llamada, repetir un partido viejo pisaría un ELO más nuevo |
| 2026-12-16 | `POST /elo` responde un objeto **`{ partidoId, calculadoEn, elos: [{ jugadorId, elo }] }`** (200 también si se repite) | El array `[{ jugadorId, elo }]` de comunicacion.md §7.4 | Partidos necesita `calculadoEn` para publicar el evento. Solo afecta a P4 (ver §4) |
| 2026-12-16 | ELO de cada pareja = media de sus dos jugadores; `delta = round(K · (1 − E))` con **K = 32** (`ELO_K`). Los ganadores suman `delta` y los perdedores lo restan: suma cero y enteros | ELO individual contra la media rival · K según el número de partidos | Fórmula ELO clásica y es la que da el ejemplo de comunicacion.md §7.4 (1526 / 1496 / 1509 / 1444) |
| 2026-12-16 | **ELO de partida:** el que tiene guardado la Lambda; si no lo tiene, el `elo` que manda Partidos; si tampoco llega, 1500 | Usar siempre el `elo` de la petición | La Lambda es la que acumula el ELO. El de la petición sale de la `JugadorMV` de Partidos, que puede ir atrasada (el `elo.actualizado` anterior aún no ha llegado). Si se vaciara la base de la Lambda, se retoma el ELO del perfil en vez de volver a 1500 |
| 2026-12-16 | **Idempotencia y concurrencia en una transacción de Mongo:** `partidosProcesados` (con `partidoId` único) + `jugadores` + `participaciones`. Si el partido ya está, se devuelve lo guardado | Comprobar y escribir sin transacción · `$inc` del ELO | Un mismo partido nunca suma dos veces, ni con dos llamadas a la vez (Partidos reintenta tras un timeout). Dos partidos con un jugador en común tampoco se pisan el ELO: la segunda transacción choca (WriteConflict) y se repite con los datos nuevos. Si la Lambda se corta a mitad, no queda nada a medias. Exige un replica set (Atlas lo es; los tests usan `MongoMemoryReplSet`) |
| 2026-12-16 | `x-api-key` ausente o incorrecta → **401 `UNAUTHORIZED`** | 403 | Es una credencial que falta o no vale (comunicacion.md §4). Partidos trata cualquier 4xx de la Lambda como fallo de integración (500) |
| 2026-12-16 | **Plan B: la Lambda en un contenedor.** Si AWS Lambda no está disponible, [`src/local.js`](../../services/ranking/src/local.js) sirve el mismo `handler` por HTTP (convierte la petición en el evento de Function URL). Es también lo que se usa en el compose y en los tests out-of-process | Mantener una versión Express aparte | Un único código para los dos despliegues. El `Dockerfile` y el compose llegan en T32 |
| 2027-01-01 | **Ranking de un club que SPACE no conoce → 404 `NOT_FOUND`** | 500, como dice `infra/pricing/README.md` §6 · 403 | El id llega en la URL de una ruta pública: uno inventado no es un fallo nuestro. Todo club tiene contrato desde el alta, así que sin contrato no hay club |
| 2027-01-01 | **El plan de cada club se guarda 60 s en memoria** (el máximo de `infra/pricing/README.md` §3.2). No se guardan los fallos ni los clubes sin contrato | Preguntar a SPACE en cada petición | La ruta es pública y cada página sería una consulta más. Un cambio de plan tarda como mucho 60 s en notarse. Los ids inventados no llenan la memoria |
| 2027-01-01 | **`posicion` es el puesto dentro de la lista filtrada**, y a igual ELO se ordena por `jugadorId` | Puesto en el ranking general · compartir puesto en los empates | Es lo que enseña el ejemplo de comunicacion.md §7.5 (`?ciudad=Sevilla` empieza en 1). Sin un desempate fijo, las páginas podrían repetir o saltarse jugadores |
| 2027-01-01 | **`ciudad` no distingue mayúsculas ni tildes** (`malaga` = `Málaga`), pero tiene que ser el nombre completo | Coincidencia exacta | Igual que el filtro de Jugadores (`GET /jugadores?ciudad=`) |
| 2027-01-02 | **Ranking se despliega, de forma provisional, como contenedor en Kubero** (plan B, [`src/local.js`](../../services/ranking/src/local.js)), como una app más del pipeline, con su base en Atlas desde el principio. El destino final sigue siendo AWS Lambda (T32): sin ella no cuenta la avanzada (h). Variables y comprobación en [docs/partidos «Despliegue en Kubero (T58)»](../partidos/README.md#despliegue-en-kubero-t58) | AWS Lambda con Function URL (T32) | Así hay ranking desplegado ya, igual que el resto de servicios. El `handler` es el mismo y la base también, así que pasar a Lambda solo cambia `RANKING_URL` en Partidos y en el gateway |

## 3. Desarrollo final

Qué se ha implementado al final (endpoints, modelos, eventos, características avanzadas), con enlaces al código.

### `POST /elo` (T30)

Lo llama Partidos al registrar un resultado ([cliente](../../services/partidos/src/clients/ranking.js), comunicacion.md §7.4).

```http
POST {RANKING_URL}/elo
x-api-key: <RANKING_API_KEY>

{ "partidoId": "…", "clubId": "…", "parejas": [[{ "jugadorId", "nombre", "nivel", "elo", "ciudad" }, …], […]], "ganadora": 0 }

→ 200 { "partidoId": "…", "calculadoEn": "2026-12-16T18:00:00.000Z",
        "elos": [ { "jugadorId": "…a", "elo": 1526 }, { "jugadorId": "…b", "elo": 1496 }, … ] }
```

| Respuesta | Cuándo |
|---|---|
| 200 | Calculado, o ya estaba calculado (mismo cuerpo, mismo `calculadoEn`) |
| 400 `VALIDATION_ERROR` | JSON mal formado; `partidoId`/`clubId`/`jugadorId` no son ObjectId; no son 2 parejas de 2; jugadores repetidos; `nivel` fuera de 1–7; falta `nombre` o `ciudad`; `elo` < 0; `ganadora` no es 0 ni 1 |
| 401 `UNAUTHORIZED` | Falta `x-api-key` o no coincide |
| 404 `NOT_FOUND` | Otra ruta u otro método |
| 503 `SERVICE_UNAVAILABLE` | Mongo no responde (`dependency: mongo`); Partidos lo reintenta |

Código (sin Express: un evento de Function URL entra y una respuesta sale):

- [`src/handler.js`](../../services/ranking/src/handler.js): entrada de la Lambda. Solo enruta y convierte errores en respuestas con el formato de comunicacion.md §4. [`src/http.js`](../../services/ranking/src/http.js): lee el evento (cuerpo en base64 incluido) y arma las respuestas.
- [`src/controllers/elo.js`](../../services/ranking/src/controllers/elo.js): primero la `x-api-key` ([`src/auth.js`](../../services/ranking/src/auth.js), comparación en tiempo constante) y después el cuerpo ([`src/validation/elo.js`](../../services/ranking/src/validation/elo.js)).
- [`src/services/elo.js`](../../services/ranking/src/services/elo.js): idempotencia, ELO de partida y transacción.
- **Cálculo puro**, sin Mongo: [`src/elo/calculo.js`](../../services/ranking/src/elo/calculo.js) (ELO) y [`src/elo/categoria.js`](../../services/ranking/src/elo/categoria.js) (tramos de §2).
- **Acceso a datos**: [`src/repositories/ranking.js`](../../services/ranking/src/repositories/ranking.js) y los modelos [`jugador`](../../services/ranking/src/models/jugador.js), [`participacion`](../../services/ranking/src/models/participacion.js) y [`partidoProcesado`](../../services/ranking/src/models/partidoProcesado.js). [`src/db.js`](../../services/ranking/src/db.js) abre la conexión una vez por contenedor (fuera del handler), crea los índices únicos antes de usarlos y falla en 2 s si Mongo no responde, antes del timeout de 5 s de Partidos.
- [`src/controllers/health.js`](../../services/ranking/src/controllers/health.js): `GET /health`, público. Intenta conectar a Mongo (la conexión se abre en la primera petición): `200` con `checks.mongo: ok` o `503` con `degraded`, con el mismo formato que el `/health` de Partidos. Lo usan el `HEALTHCHECK` del contenedor y las sondas de Kubero.
- **Contenedor del plan B**: [`Dockerfile`](../../services/ranking/Dockerfile) con la raíz del repo como contexto, arranca `src/local.js` en el puerto 3010. Su `MONGO_URL` tiene que ser un replica set.
- **CI**: [`ranking.yml`](../../.github/workflows/ranking.yml) sobre `service.yml` (lint, tests e imagen Docker), como el resto de servicios. El despliegue en AWS (Function URL) queda pendiente de T32.
- Variables: `MONGO_URL` (replica set), `RANKING_API_KEY`, `SPACE_URL` y `SPACE_API_KEY` (obligatorias desde T31), `ELO_K` (opcional) y `PORT` (solo el adaptador local). Ver [`.env.example`](../../services/ranking/.env.example).
- Tests en [`tests/unit/`](../../services/ranking/tests/unit/): cálculo y categoría (funciones puras), handler contra `MongoMemoryReplSet` (`x-api-key`, validación, idempotencia, llamadas simultáneas, varios partidos, errores) y adaptador local.

### `GET /ranking` (T31)

Público, sin token (comunicacion.md §7.5). El gateway no cambia la ruta, así que la Lambda atiende `GET /api/v1/ranking`.

| Parámetro | Regla |
|---|---|
| `ciudad` | Nombre completo, sin distinguir mayúsculas ni tildes |
| `categoria` | `1a`, `2a`, `3a`, `4a` o `5a` (tramos de §2) |
| `club` | ObjectId. Da el ranking de ese club; se combina con los otros dos |
| `limit`, `offset` | 1–100 (20 por defecto) y ≥ 0 |

| Respuesta | Cuándo |
|---|---|
| 200 + `X-Total-Count` | Array por ELO descendente; vacío si no hay nadie. Con `club`, `partidosJugados` y `victorias` son los de ese club y el ELO, el único del jugador |
| 400 `VALIDATION_ERROR` | Algún parámetro no es válido o viene vacío, con un `details` por cada uno |
| 403 `FEATURE_NOT_IN_PLAN` | El plan del club no incluye `rankingClub` (solo Premium) |
| 404 `NOT_FOUND` | SPACE no conoce el club |
| 503 `SERVICE_UNAVAILABLE` | Mongo no responde, o SPACE con `club` (`dependency`). El ranking general no consulta SPACE |

- [`src/controllers/ranking.js`](../../services/ranking/src/controllers/ranking.js) y [`src/validation/ranking.js`](../../services/ranking/src/validation/ranking.js): entrada y salida.
- [`src/services/ranking.js`](../../services/ranking/src/services/ranking.js): el del club es la misma consulta que el general, limitada a quienes tienen participaciones allí. SPACE y la conexión a Mongo van a la vez, para no agotar los 5 s del gateway.
- [`src/services/planClub.js`](../../services/ranking/src/services/planClub.js): el plan del club, guardado 60 s. [`src/clients/space.js`](../../services/ranking/src/clients/space.js): cliente de SPACE con timeout de 3 s y circuit breaker (`opossum`); su estado dura lo que vive cada contenedor de la Lambda.
- Índice `{ elo: -1, jugadorId: 1 }` en `jugadores`, con la misma collation que la consulta.
- Tests: [`ranking.test.js`](../../services/ranking/tests/unit/ranking.test.js) (con Mongo en memoria y SPACE mockeado), [`planClub.test.js`](../../services/ranking/tests/unit/planClub.test.js) y [`space.test.js`](../../services/ranking/tests/unit/space.test.js). Probado además en el compose el 1 ene, a través del gateway y con el mock de SPACE: clubes Básico, Pro y Premium, uno que no existe y SPACE caído.
- **Pendiente:** quien borra su cuenta sigue saliendo en el ranking, porque la Lambda no recibe `jugador.eliminado` (T33).

## 4. Cambios en contratos compartidos

Cambios que afectan a otras parejas (API, eventos, pricing): qué cambia, con quién se acordó y cuándo. Recuerda actualizar también CLAUDE.md.

- **2026-12-16 · Respuesta de `POST /elo`** (solo P4; cambia comunicacion.md §7.4): de `[{ jugadorId, elo }]` a `{ partidoId, calculadoEn, elos }`. ✅ comunicacion.md §7.4 ya lo recoge.
- **2026-12-16 · `occurredAt` de `elo.actualizado`** (afecta a P1, que lo usa para descartar ELO atrasados): Partidos lo publica con `occurredAt = calculadoEn` de la Lambda, la hora del primer cálculo, nunca la de la publicación. `data` no cambia (`{ partidoId, elos }`). Encaja con lo que P1 ya hace (`eloActualizadoEn`, docs/jugadores §2, 16 dic). Hay que avisar a P1.
- **2026-12-16 · Partidos consume su propio `elo.actualizado`** (cambia la tabla de colas de comunicacion.md §8): P1 **no republica** `jugador.actualizado` después de aplicar un `elo.actualizado`, así que la `JugadorMV` de Partidos solo se entera del ELO nuevo por nuestro propio evento. ✅ `elo.actualizado` está enlazado a la cola `partidos.events` ([#165](https://github.com/PadelCloud/padelcloud/pull/165)). En la `JugadorMV`:
  - el `elo` solo cambia con `elo.actualizado`, y se guarda `eloActualizadoEn` para ignorar los que lleguen atrasados (igual que P1);
  - `jugador.creado` pone el `elo` inicial, y `jugador.actualizado` actualiza nombre, nivel y ciudad pero **no el `elo`**: viene con la hora de otro servicio y podría traer uno anterior al último aplicado.

  Lo implementan T40 (publicar) y T41 (consumir). ✅ comunicacion.md §8 ya lo recoge.
