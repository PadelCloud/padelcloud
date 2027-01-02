# Partidos/Torneos · decisiones de diseño

> **Pareja dueña:** P4 · Jesús Villalba y Juan Ramírez
>
> Esta carpeta la mantiene solo la pareja dueña. Lo que se decida aquí **prevalece** sobre la propuesta inicial de [CLAUDE.md](../../CLAUDE.md#p4--partidostorneos--ranking).

## 1. Propuesta inicial

Punto de partida: [CLAUDE.md](../../CLAUDE.md#p4--partidostorneos--ranking). Resume aquí lo que se acepta tal cual y lo que se quiere cambiar.

## 2. Decisiones tomadas

| Fecha | Decisión | Alternativas consideradas | Motivo |
|---|---|---|---|
| 2026-12-10 | Unirse a un partido con el subrecurso `POST /partidos/{id}/jugadores` (201 + `Location`) y salir con `DELETE /partidos/{id}/jugadores/{jugadorId}` (204). Partido completo → 409 `CONFLICT`; nivel fuera del rango del partido → 403 `FORBIDDEN` | `PUT /partidos/{id}` con la lista completa de jugadores · `/partidos/{id}/unirse` (descartada: verbo en la URL) | Cada alta o baja se valida por separado y dos jugadores que se unen a la vez no se pisan reescribiendo la lista. El gateway ya enruta todo `/api/v1/partidos/*`, así que no cambia nada para otras parejas |
| 2026-12-10 | Un `admin_club` no puede unirse a partidos: 403 `FORBIDDEN` | Dejarle unirse con datos por defecto | Decisión de P1 (docs/jugadores, 8 dic): las cuentas `admin_club` no tienen `nivel`, `elo` ni `ciudad` y no generan eventos `jugador.*`, así que no están en `JugadorMV`. Hablado con P1 en persona el 10 dic |
| 2026-12-10 | La `categoria` de un torneo usa los mismos tramos por `nivel` que el ranking ([docs/ranking §2](../ranking/README.md#2-decisiones-tomadas)). La función se implementa en Partidos y en la Lambda por separado, con los mismos casos de test | Código compartido entre Partidos y Ranking | Los servicios no comparten código (CLAUDE.md §8). Cómo encaja una **pareja** en una categoría se decide con los torneos |
| 2026-12-10 | Nuevo estado `cancelado` para el partido (ver [Estados de un partido](#estados-de-un-partido)) | Cancelar con `DELETE` · usar `aplazado` | Cancelar no es borrar (comunicacion.md §2): el partido se sigue pudiendo consultar |
| 2026-12-10 | Nuevo campo `organizadorId` en `Partido`: el jugador que lo crea (`sub` del JWT). Solo el organizador o el `admin_club` del club del partido pueden cambiar su estado; cualquier otro → 403 `FORBIDDEN` | Que cualquier jugador del partido pueda cancelarlo | Son las mismas personas que pueden modificar la reserva en Reservas (docs/reservas §2): el organizador es quien creó la reserva |
| 2026-12-11 | **Un partido se abre desde una reserva que ya tienes**: `POST /partidos { reservaId, nivelObjetivo }` (ver [Abrir un partido](#abrir-un-partido)). Solo los torneos crean reservas (`POST /reservas` en la saga) | Que `POST /partidos` cree la reserva (propuesta inicial, comunicacion.md §7.1) | Es lo que dibuja el mockup («Elige una de tus reservas»): no hay que volver a elegir pista y hora. Acordado con P3 el 11 dic |
| 2026-12-11 | **Unirse entra también en la reserva**: Reservas añade a la reserva el campo `abierta` y Partidos une al jugador en Reservas con **su** JWT **y** la cabecera `x-internal-key` (ver [Unirse y salir](#unirse-y-salir)) | Solo el JWT del que se une · solo una cabecera secreta | Así a quien se une le llegan los emails de cancelación y de lluvia. La clave interna evita que alguien se una llamando directamente a Reservas y se salte las comprobaciones de Partidos (nivel, `admin_club`). Acordado con P3 el 11 dic |
| 2026-12-14 | **El organizador no puede salirse** de su partido (409 `CONFLICT`): si no quiere jugar, lo cancela. Cada jugador puede quitarse a sí mismo; el organizador y el `admin_club` del club pueden quitar a otros | Dejar que el organizador se salga | El organizador es el creador de la reserva, y Reservas no deja que el creador se salga de ella. Acordado con P3 en la revisión del #12 |
| 2026-12-11 | Los partidos de torneo se reservan **por horas completas** (1 o 2 h, empezando a en punto), igual que en la pantalla de Reservas | Duraciones libres | Lo preguntó P3 el 11 dic; así las reservas de la saga son iguales que las demás |
| 2026-12-16 | **Solo el creador de la reserva abre un partido** (`POST /partidos`): rol `jugador` y `reserva.jugadorId` igual al `sub` del JWT; si no, 403 `FORBIDDEN`. El partido guarda aparte los jugadores que **ya venían en la reserva** (`jugadoresReserva`, no sale en el JSON) y al borrarlo solo se quita de la reserva a los demás | Que también lo abra el `admin_club` del club · quitar a todos menos al organizador al borrar | «Elige una de tus reservas»: el organizador es quien la creó, y un `admin_club` tampoco puede unirse. Los amigos que el organizador añadió a su reserva no se unieron por el partido, así que no se les echa de ella |
| 2026-12-27 | **Los partidos de un torneo los manda el `admin_club`** en `POST /torneos`: `partidos: [{ pistaId, inicio, fin }]`, por horas completas, dentro de las fechas del torneo y sin solaparse en la misma pista (ver [Torneos](#torneos)) | Que Partidos genere el cuadro y reparta las horas | No hace falta pedir las pistas a Clubes (no está en el contrato) y la saga solo reserva lo que le llega. El frontend ayuda a elegir pista y hora |
| 2026-12-27 | **Las parejas inscritas las pone el `admin_club`** con `PUT /torneos/{id}` (`inscritos: [{ jugador1, jugador2 }]`, como mucho `plazas`) | Subrecurso `/torneos/{id}/parejas` para que se inscriban los jugadores | Menos trabajo para llegar a la entrega. La inscripción desde la app queda fuera |
| 2026-12-27 | **Los jugadores de cada partido de torneo los pone el `admin_club`** con `PUT /partidos/{id}` (T12). La saga crea un `Partido` por cada reserva, con `torneoId` y sin jugadores | Sacarlos del cuadro de inscritos automáticamente | Reutiliza el `PUT` de partidos. Como `PUT /reservas` ignora `jugadores`, en T12 Partidos los mete también en la reserva con `POST /reservas/{id}/jugadores` y el JWT del admin, que es el creador de las reservas de la saga (sin `x-internal-key`): así les llegan los emails de lluvia y de cancelación. Propuesto por Juan el 27 dic (revisión de la [#151](https://github.com/PadelCloud/padelcloud/pull/151)) |
| 2026-12-27 | **Borrar un torneo** (`DELETE /torneos/{id}`) libera sus reservas con `DELETE /reservas/{id}` (404 cuenta como hecho) y borra sus partidos. Si Reservas falla → 503 y el torneo no se borra. Con algún partido `jugado` → 409 `INVALID_STATE`. El cupo de `torneosMes` **no** se devuelve (`infra/pricing`) | No dejar borrar un torneo confirmado | El club puede deshacer un torneo y la pista no se queda ocupada. Un partido jugado ya cuenta en el ELO, igual que al borrar un partido |
| 2026-12-27 | **Si Reservas rechaza una reserva de la saga** (400, 403, 404, 409: pista ocupada, límite o antelación del plan, pista que no existe), `POST /torneos` responde **201 con el torneo `rechazado`** y `motivoRechazo` («No se ha podido reservar el partido 3: … (PISTA_OCUPADA)») | Devolver el error de Reservas y borrar el torneo | Es el contrato (201 con el estado final, comunicacion.md §10) y el mockup enseña los torneos rechazados con su motivo |
| 2026-12-27 | **Consumo de `partidos.events`** (T41): `jugador.actualizado` crea la ficha si no existe (se perdió el `jugador.creado`), y el ELO del evento solo se usa al crearla. `elo.actualizado` de un jugador que aún no está en la `JugadorMV` se salta. `reserva.cancelada` aplaza el partido sea cual sea el `motivo`, solo si está `abierto` o `completo`. Un mensaje mal formado o con datos inválidos va **directo a la DLQ**, sin los 3 reintentos | Ignorar `jugador.actualizado` sin ficha · crear fichas a medias con el ELO · no aplazar con `motivo: eliminada` · reintentar siempre | La vista se recupera sola de un evento perdido. Sin nombre ni nivel la ficha no sirve para `POST /elo`, y la Lambda usa su ELO guardado antes que el nuestro (docs/ranking §2). Una reserva borrada tampoco se puede jugar (los torneos borran antes la reserva y después el partido). Reintentar unos datos inválidos no los arregla |
| 2026-12-27 | **Si Reservas no responde a mitad de la saga** (5xx, timeout, breaker abierto) se compensa lo creado, el torneo se **guarda `rechazado`** con su motivo y se responde **503**. Una reserva que no se puede liberar se queda apuntada en el torneo y en el log, y `DELETE /torneos/{id}` la libera después | Borrar el torneo y responder 503 | Si falla también algún `DELETE` de compensación, esas reservas no se pierden: siguen en el torneo hasta que se libere. Es la «revisión manual» de comunicacion.md §7.1 hecha con la API |
| 2026-12-27 | **Un partido `aplazado` se reprograma con `PUT /partidos/{id}` y otra reserva** (`reservaId` nuevo y `estado` `abierto` o `completo`; ver [Reprogramar](#reprogramar-un-partido-aplazado)). Decidido por Juan | No reprogramarlo: cancelarlo y abrir otro partido desde una reserva nueva | Se conservan el partido y sus jugadores. Como solo un `jugador` abre partidos, un partido de torneo aplazado por lluvia no se podría jugar de otra forma |
| 2026-12-27 | **`partido.jugado` se publica al guardar el resultado**, aunque Ranking falle; `elo.actualizado`, cuando Ranking responde (en el `PUT` o en el job) | Publicar los dos después de Ranking (diagrama de comunicacion.md §10) | El partido se ha jugado aunque el ELO tarde, y así `partido.jugado` sale una sola vez. Ningún servicio depende del orden entre los dos |
| 2026-12-29 | **Rango de nivel para unirse: `nivelObjetivo` ± 0,5**, con los extremos incluidos. Sin `nivelObjetivo` entra cualquiera | Guardar un mínimo y un máximo en el partido · ± 0,25 | Es lo que enseña el mockup («Tu nivel: 3.5 · Te enseñamos partidos entre 3.0 y 4.0») y no cambia el modelo |
| 2026-12-29 | Si el partido pide nivel y el jugador **aún no está en `JugadorMV`** → 503 `SERVICE_UNAVAILABLE` | Dejarle unirse sin comprobarlo · 403 | No se puede comprobar y suele ser temporal: su `jugador.creado` todavía no ha llegado |
| 2026-12-29 | **Nadie se sale de un partido que ya ha empezado** → 409 `INVALID_STATE` (se mira con `GET` a Reservas) | No comprobarlo | Si no, quien pierde podría salirse: el partido volvería a `abierto` y ya no se podría registrar el resultado |
| 2026-12-29 | **Si Reservas no responde al unirse** (timeout) → 503 y se intenta deshacer el alta | Solo devolver el 503 | Reservas puede haberla guardado aunque no llegue la respuesta, y el jugador ocuparía una plaza sin estar en el partido |
| 2026-12-29 | **Cada uno se une a sí mismo:** el jugador sale del JWT y el cuerpo no hace falta. Con el `jugadorId` de otro → 403 | Que el organizador apunte a otros | Nadie entra en un partido sin pedirlo. El organizador puede añadir a sus amigos en la reserva antes de abrir el partido |
| 2026-12-29 | **Filtrar por nivel no enseña los partidos de clubes sin `matchmaking`**: `GET /partidos?abiertos=true&nivel=` nunca da 403 (ver [Matchmaking según el plan](#matchmaking-según-el-plan)) | 403 si hay algún club sin la funcionalidad · enseñarlos igual | El listado mezcla clubes y quien busca no elige uno. Enseñarlos regalaría la funcionalidad. Siguen en `?abiertos=true`, el «Todos» del mockup |
| 2026-12-29 | **En el `PUT`, el plan se comprueba solo si `nivelObjetivo` cambia a otro valor.** Reenviar el mismo o quitarlo no consulta SPACE | Comprobarlo en todos los `PUT` con nivel | El `PUT` manda el partido entero: si no, no se podría cancelar ni registrar el resultado cuando el club ha bajado de plan o SPACE está caído |
| 2026-12-29 | **Si el club baja a Básico, sus partidos conservan el nivel**: dejan de salir al filtrar por nivel, y para unirse se sigue exigiendo | Quitarles el nivel · dejar entrar a cualquiera | El nivel lo puso el organizador cuando el plan lo permitía, y puede quitarlo con `PUT`. Si el club vuelve a subir de plan, salen otra vez sin hacer nada |
| 2027-01-01 | **El partido guarda `inicio`, la hora a la que empieza su reserva, y `?abiertos=true` solo enseña los que no han empezado** (T49). Lo pone el servidor al abrir, al reprogramar y en la saga de torneos; en el `PUT` se ignora | Preguntar a Reservas en cada listado · un job que cierre los partidos pasados | La fecha ya viene en la reserva que se lee en cada caso, así que no hay más llamadas. Con un job, los pasados seguirían saliendo hasta que se ejecutara |
| 2027-01-01 | **`inicio` sale en el JSON del partido** | Que el frontend lo lea de la reserva | Quien busca partido todavía no juega en esa reserva, y Reservas le responde 403 |
| 2027-01-01 | **Los partidos guardados antes de T49 no se migran:** sin `inicio` no salen en `?abiertos=true`, pero se pueden consultar, modificar y borrar. Por eso `inicio` solo es obligatorio al crear | Rellenarlos con un script · enseñarlos siempre | Un script no puede leer las reservas, porque hace falta el JWT de un usuario. Solo hay datos de prueba: Partidos aún no está en `main` |
| 2027-01-01 | **Límite conocido:** si se cambia la hora de la reserva con `PUT /reservas/{id}`, el `inicio` del partido no se entera | Pedir a P3 un evento `reserva.actualizada` | El frontend no ofrece cambiar la hora, y Reservas sigue sin dejar unirse a una reserva empezada (409) |
| 2027-01-02 | **La sonda de Kubero de la app `partidos` va en `GET /health/live`**: 200 mientras el proceso responda, sin mirar Mongo. `GET /health` sigue dando 503 sin Mongo | Sonda en `/health` · dejar la de por defecto (`/`) | Igual que Clubes ([docs/clubes](../clubes/README.md), fila del 2026-12-21): Kubero usa la misma ruta para reiniciar el pod. Con `/`, que da 404, lo reiniciaría sin parar; con `/health`, unos segundos sin Mongo lo reiniciarían sin motivo |
| 2027-01-02 | **`GET /partidos?jugador={id}`** devuelve los partidos que juega ese jugador, en cualquier estado (también los de torneo). Se puede combinar con `abiertos` y `nivel` | Que el frontend pida todos y los filtre · deducirlos de `GET /reservas` | Un partido `completo` deja de salir en `?abiertos=true`, y el organizador tiene que encontrarlo para registrar el resultado (T53). No enseña nada nuevo: `GET /partidos` ya lista todos |
| 2027-01-02 | **En el frontend, el detalle es el único sitio para unirse, salir y cancelar**; la lista solo enlaza a él (T53, ver [Frontend](#frontend-de-partidos-t53)) | Unirse desde la tarjeta, como en el mockup | Los errores al unirse (se ha llenado, otra reserva a esa hora, nivel) se explican junto al partido ya actualizado, y hay un solo flujo que mantener |
| 2027-01-02 | **Reprogramar, borrar y quitar a otros jugadores no están en el frontend**: se hacen por la API | Hacer también esas pantallas | Las pantallas cubren lo que pide la T53; cancelar sí está, porque el organizador no puede salirse |
| 2027-01-02 | **Los partidos llevan `datosJugadores: [{ jugadorId, nombre, nivel }]`**, de solo lectura y en el mismo orden que `jugadores`, en todas las respuestas que devuelven un partido (T59). `jugadores` sigue siendo la lista de ids. Salen de `JugadorMV` con una sola consulta por respuesta | Convertir `jugadores` en una lista de objetos · un mapa por id · que el frontend los siga pidiendo a Jugadores | El `PUT` manda `jugadores` de vuelta y otros ya lo usan. El orden define las parejas. Pedirlos uno a uno eran hasta 48 peticiones por página, y el gateway corta a las 120 por minuto |
| 2027-01-02 | **Quien no está en `JugadorMV` o ha borrado su cuenta sale con `nombre` y `nivel` a `null`**, sin distinguir un caso del otro | Quitarlo de la lista · dar error · pedirlo a Jugadores | La petición no falla y las parejas no se descuadran. `POST /elo` ya trata igual los dos casos. El frontend le llama «Jugador» |

### Abrir un partido

1. El organizador elige una de **sus** reservas y el nivel que busca: `POST /partidos { reservaId, nivelObjetivo }`.
2. **Una reserva, un partido:** si ya hay un partido con ese `reservaId` → 409 `CONFLICT`, **antes** de llamar a Reservas.
3. Partidos hace `GET /reservas/{reservaId}` con el JWT del organizador: la reserva tiene que ser suya, estar `confirmada` y no haber empezado. Toma de ahí el `clubId`, los `jugadores` y el `inicio`.
4. Si se pide un nivel, comprueba en SPACE que el club de la reserva tiene `matchmaking` ([Matchmaking según el plan](#matchmaking-según-el-plan)). Si no lo tiene → 403 `FEATURE_NOT_IN_PLAN`, y si SPACE no responde → 503; en los dos casos la reserva no se abre.
5. Abre la reserva: `PUT /reservas/{reservaId}` con la reserva y `abierta: true`.
6. Guarda el partido con `organizadorId` y `jugadores` = los de la reserva: `abierto` si son menos de 4 y **`completo` si ya son 4**. Responde 201 + `Location`.

- Si Reservas falla (5xx, timeout o circuit breaker abierto) → 503 y no se crea el partido. Los 403, 404 y 409 de Reservas se devuelven tal cual (comunicacion.md §7).
- **Doble clic:** si dos peticiones pasan a la vez el paso 2, la segunda choca con el índice único al guardar → 409 `CONFLICT` y **no se cierra la reserva**, porque ya es del partido de la primera.
- Si el guardado falla por otro motivo, se vuelve a cerrar la reserva (`PUT` con `abierta: false`).

### Unirse y salir

**Unirse** (`POST /partidos/{id}/jugadores`):
1. Partidos comprueba lo suyo, sin llamar a Reservas (**que no mira el nivel**):
   - 403 `FORBIDDEN` si es un `admin_club`, si su nivel no está a 0,5 o menos de `nivelObjetivo` o si es un partido de torneo (a esos jugadores los pone el club);
   - 409 `CONFLICT` si el partido está `completo` o ya está en él; 409 `INVALID_STATE` si está `jugado`, `aplazado` o `cancelado`;
   - 503 si el partido pide nivel y el jugador aún no está en `JugadorMV`.
2. **Primero se une en Reservas**: `POST /reservas/{reservaId}/jugadores { jugadorId }` con el JWT del que se une y la cabecera **`x-internal-key`** (variable `INTERNAL_KEY`, la misma en Partidos y Reservas).
3. Si va bien, se guarda en el partido (pasa a `completo` con el cuarto jugador) y responde 201 con el partido y `Location: /partidos/{id}/jugadores/{jugadorId}`.
4. Si no se puede guardar en el partido (también si mientras tanto se ha llenado, cancelado o borrado), se deshace con `DELETE /reservas/{reservaId}/jugadores/{jugadorId}`. Solo si el alta la ha hecho esta petición: a quien ya estaba en la reserva no se le echa.

Errores de Reservas al unirse: 403 si la reserva no está abierta · 409 `INVALID_STATE` si está cancelada o ya ha empezado · 404 si no existe · 5xx, timeout o breaker abierto → 503. Se devuelven tal cual, **salvo el 409 `CONFLICT`**.

**Con un 503 también se intenta deshacer el alta**, por si Reservas la había guardado. No cubre todo: si Reservas aún no ha procesado el alta cuando le llega el `DELETE`, responde 404 y la guarda después. El jugador se queda en la reserva sin estar en el partido hasta que vuelva a unirse (el `GET` de abajo lo arregla) o lo quite de ella el organizador.

**Si Reservas responde 409 `CONFLICT`** puede ser que la reserva esté llena, que el jugador tenga otra reserva a esa hora o que **ya esté dentro** (por ejemplo, un intento anterior que dio timeout después de que Reservas lo guardara). Para distinguirlo, Partidos hace `GET /reservas/{reservaId}` con el JWT del que se une:
- si aparece en `jugadores` → se guarda en el partido como si el alta hubiera ido bien (201);
- si no aparece, o el `GET` da 403 → se devuelve el 409.

**Salir** (`DELETE /partidos/{id}/jugadores/{jugadorId}`):
- Cada jugador puede quitarse a sí mismo; el organizador y el `admin_club` del club pueden quitar a otros. Cualquier otro → 403.
- **El organizador no puede salirse** → 409 `CONFLICT` (si no quiere jugar, cancela el partido).
- Primero `DELETE /reservas/{reservaId}/jugadores/{jugadorId}` con el JWT de quien hace la petición (404 cuenta como hecho), y después se quita del partido (un `completo` vuelve a `abierto`). Si se corta entre los dos pasos, repetir el `DELETE` lo termina.
- 404 si el jugador no está en el partido · 409 `INVALID_STATE` si el partido está `jugado` o `cancelado`, **o si ya ha empezado**. Para esto último se hace antes `GET /reservas/{reservaId}`; si da 403 (quien se sale ya no está en la reserva) o 404, se sigue. De uno `aplazado` se puede salir sin mirarlo, y sigue `aplazado`.

**Varios a la vez:** cada cambio se guarda solo si nadie ha tocado el partido entre medias (`optimisticConcurrency`). Si alguien se ha adelantado, se vuelve a leer, se comprueba todo otra vez y se reintenta (hasta 5 veces). Así nunca hay más de 4 jugadores ni un alta pisa a otra.

**Reglas del `PUT /reservas/{id}`** (acordadas con P3):
- **`abierta` es obligatorio**: si falta, Reservas responde 400. Partidos lo manda siempre.
- **Ignora `jugadores`**: los jugadores solo cambian con el subrecurso `/reservas/{id}/jugadores`, así que un `PUT` con una lista antigua no quita a nadie.

### Matchmaking según el plan

El plan es siempre el del **club del partido**, nunca el del jugador. Lo tienen Pro y Premium (`infra/pricing/README.md` §2).

| Petición | ¿Consulta SPACE? | Sin `matchmaking` | SPACE no responde |
|---|---|---|---|
| `POST /partidos` con `nivelObjetivo` | Sí | 403 `FEATURE_NOT_IN_PLAN` | 503 |
| `PUT /partidos/{id}` que pone o cambia `nivelObjetivo` | Sí, antes de tocar Reservas | 403 `FEATURE_NOT_IN_PLAN` | 503, y el partido no cambia |
| `GET /partidos?abiertos=true&nivel=` | Sí, una vez por club | Sus partidos no salen | 503 |
| Abrir sin nivel, `PUT` con el mismo nivel o sin él, `GET` sin `nivel`, unirse y salir | No | — | — |

**Listado** (`GET /partidos`):
- `?abiertos=true`: los partidos `abierto` que aún no han empezado (`inicio` posterior a ahora), menos los de torneo, porque a esos jugadores los pone el club.
- `?abiertos=true&nivel=3.5`: de esos, los que piden un nivel a 0,5 o menos y son de clubes con `matchmaking`. Los que no piden nivel no salen.
- `?jugador={id}`: los que juega ese jugador, en cualquier estado. Con `abiertos` y `nivel` se aplican todos los filtros.
- 400 `VALIDATION_ERROR` si `nivel` no es un número entre 1 y 7 o viene sin `abiertos=true`, o si `abiertos` no es `true`, o si `jugador` no es un id.

**Consultas a SPACE:**
- Primero se sacan los clubes de los partidos que encajan y se pregunta **una vez por club**, a la vez. La respuesta se guarda en memoria **60 s**, el máximo de `infra/pricing/README.md` §3.2: un cambio de plan tarda como mucho eso en notarse en el listado. Los fallos no se guardan.
- Al abrir y en el `PUT` se pregunta siempre, para que una subida de plan valga al momento.
- Un club **sin contrato** (404 de SPACE, por ejemplo recién borrado) cuenta en el listado como sin `matchmaking`, para no estropear la lista de los demás. Al abrir o en el `PUT` da 500 (`infra/pricing/README.md` §6).

### Estados de un partido

| Estado | Qué significa | Se llega desde | Quién lo pone |
|---|---|---|---|
| `abierto` | Faltan jugadores | Al crearlo · `completo`, si alguien se sale (`DELETE /partidos/{id}/jugadores/{jugadorId}`) · `aplazado`, al reprogramarlo | Partidos; al reprogramar, organizador o admin con `PUT` |
| `completo` | Ya hay 4 jugadores | `abierto` · `aplazado`, al reprogramarlo | Partidos, al unirse el cuarto; en un partido de torneo o al reprogramar, con `PUT` |
| `jugado` | Ya tiene resultado. **Final** | Solo `completo` | Organizador o admin del club, con `PUT` |
| `aplazado` | Se cayó la reserva por algo externo (lluvia, pista eliminada) | `abierto`, `completo` | El evento `reserva.cancelada` |
| `cancelado` | El organizador decide no jugarlo. **Final** | `abierto`, `completo`, `aplazado` | Organizador o admin del club, con `PUT` y `estado: cancelado` |

**Reglas del `PUT`:**
- **Idempotente:** repetir el mismo `PUT` (otra vez `cancelado`, o el mismo resultado en un partido `jugado`) devuelve **200 sin efectos**: no se vuelve a cancelar la reserva ni se recalcula el ELO.
- **409 `INVALID_STATE`** solo si el `PUT` intenta **cambiar** algo de un partido `jugado` o `cancelado`, o pide una transición que no está en la tabla (por ejemplo, resultado en un partido `abierto`).

- **Reemplazo completo:** se manda la representación que devuelve el `GET`, con los cambios. Se reemplazan `reservaId`, `nivelObjetivo`, `jugadores`, `estado` y `resultado`; si falta alguno → 400 (menos `nivelObjetivo`, que es opcional: si no viene, el partido se queda sin nivel). `clubId`, `organizadorId`, `torneoId`, `inicio`, `eloPendiente` y las fechas los pone el servidor y se ignoran.
- **`estado` tiene que cuadrar con los jugadores** (`completo` con 4, `abierto` con menos); si no, 400.
- **`jugadores` en un partido normal:** solo se pueden **reordenar**, para decir quién jugó con quién (el orden define las [parejas](#modelo-partido)). Añadir o quitar → 409 `CONFLICT`, porque eso se hace con `/partidos/{id}/jugadores`. En uno de torneo los pone el `admin_club` ([abajo](#jugadores-de-un-partido-de-torneo)).
- **`reservaId`** solo cambia al reprogramar; en otro caso → 409 `INVALID_STATE`. **`aplazado`** no se puede pedir con `PUT` (409): lo pone el evento.
- **Dos `PUT` a la vez** no se pisan: el segundo se repite con los datos nuevos. Si son iguales, los dos dan 200 y los efectos ocurren una vez.

**Al registrar el resultado** (`completo` → `jugado`):
1. Se consulta la reserva: tiene que estar `confirmada` y **haber empezado**; si no → 409 `INVALID_STATE`. Si Reservas falla → 503 y el partido no cambia. Como Reservas no deja cancelar una reserva empezada, no puede quedar un partido `jugado` con la reserva cancelada (revisión de Jesús en la [#154](https://github.com/PadelCloud/padelcloud/pull/154)).
2. Se guarda el partido `jugado` con `eloPendiente: true` y se publica `partido.jugado`.
3. Se llama a `POST /elo` con los datos de los jugadores de `JugadorMV` y se publica `elo.actualizado` con `occurredAt = calculadoEn`. `eloPendiente` pasa a `false`.
4. Si Ranking falla, o falta algún jugador en `JugadorMV`, se responde **200 igualmente** con `eloPendiente: true`. Un job lo reintenta cada 5 min (`ELO_REINTENTO_MS`), del más antiguo al más nuevo. No se suma dos veces: la Lambda es idempotente por `partidoId`.

**Al cancelar:**
1. **Primero se cancela la reserva** en Reservas, con circuit breaker: `PUT /reservas/{id}` con la reserva, `estado: cancelada` y `abierta`.
2. Si Reservas responde 2xx o 404 (la reserva ya no existe), el partido pasa a `cancelado`.
3. Si responde **409 `INVALID_STATE`**, puede ser por dos cosas, así que se hace `GET /reservas/{id}`:
   - la reserva **ya estaba cancelada** (por ejemplo por lluvia y el evento aún no ha llegado) → el partido pasa a `cancelado`;
   - la reserva **ya ha empezado** (sigue `confirmada`) → se devuelve el 409 y el partido **no cambia**.
4. Si Reservas falla (5xx, timeout o circuit breaker abierto) → **503 `SERVICE_UNAVAILABLE`** y el partido **no cambia**. Así nunca queda un partido `cancelado` con la pista ocupada.
5. Un partido `aplazado` se cancela sin llamar a Reservas, porque su reserva ya está cancelada.

**Otros casos:**
- Si llega `reserva.cancelada` de un partido ya `cancelado`, se ignora: no pasa a `aplazado`.
- `DELETE /partidos/{id}` **borra** el partido (no es cancelar). Solo el organizador o el admin del club; el resto → 403. **La reserva no se borra**, porque es del organizador: con su JWT, Partidos la **cierra** (`PUT` con `abierta: false`) y quita a cada jugador que se unió (`DELETE /reservas/{id}/jugadores/{jugadorId}`, 404 cuenta como hecho). Después borra el partido.
  - **Un partido `jugado` no se borra** → 409 `INVALID_STATE`, sin llamar a Reservas: su resultado ya cuenta en el ELO y en el ranking del club, y los eventos ya se han publicado. Uno `cancelado` sí se puede borrar.
  - Si el `PUT` da 409 `INVALID_STATE` (la reserva está cancelada o ya ha empezado), no hay nada que cerrar y se borra el partido.
  - Si Reservas falla → 503 y el partido **no** se borra.
  - `DELETE /reservas/{id}` solo se usa con reservas que ha creado la propia saga de torneos: en su compensación y al borrar un torneo.

#### Reprogramar un partido aplazado

1. El organizador o el `admin_club` del club hace una **reserva nueva** y manda `PUT /partidos/{id}` con su `reservaId` y `estado` `completo` (o `abierto` si faltan jugadores).
2. Partidos comprueba la reserva: es **de quien hace el `PUT`** (Reservas solo deja añadir a otros al creador; si no, 403), es del **mismo club** (400), está confirmada y no ha empezado (409 `INVALID_STATE`), no tiene otro partido y no trae a nadie de fuera del partido (409 `CONFLICT`).
3. Mete a los jugadores que falten con `POST /reservas/{id}/jugadores` y el JWT del creador, sin `x-internal-key`, y la abre (`abierta: true`; la de un torneo no se abre).
4. Guarda el partido con la reserva nueva y su `inicio`. Si algo falla antes, se quita a los añadidos y el partido sigue `aplazado`, con la fecha anterior. Por ejemplo, si un jugador tiene otra reserva a esa hora, se devuelve el 409 de Reservas.

- Si la reserva nueva la hace el club en un partido normal, desde entonces es el club quien lo cancela o lo borra: Reservas responde 403 al organizador, porque la reserva ya no es suya.

#### Jugadores de un partido de torneo

- El `admin_club` los pone con `PUT /partidos/{id}`. Partidos compara la lista con la de la **reserva** y primero quita a los que salen y después añade a los que faltan, con el JWT del admin (el creador de la reserva), para que les lleguen los emails.
- Si Reservas falla a medias, se deshace lo hecho y el partido no cambia (503, o el 403/404/409 de Reservas).
- Si la reserva **ya ha empezado**, Reservas no admite cambios: solo cambia el partido. Así el club puede apuntar a los que han jugado y registrar el resultado.

### Torneos

1. `POST /torneos` (solo `admin_club`, su club) con `nombre`, `categoria`, `fechaInicio`, `fechaFin`, `plazas` y `partidos`. Se guarda `pendiente` y arranca la [saga](#crear-torneo-saga) (T21).
2. `PUT /torneos/{id}` reemplaza los datos del torneo, también `inscritos`; uno `rechazado` ya no se modifica (409 `INVALID_STATE`). `GET` lista y consulta (cualquier usuario con JWT).
- **`fechaInicio` y `fechaFin` son días** (como los da un `<input type="date">`), venga o no la hora: los partidos tienen que caer entre las 00:00 UTC del primero y el final del último. Un torneo de un solo día tiene `fechaInicio` = `fechaFin`.
3. `DELETE /torneos/{id}`: ver la decisión del 27 dic en §2.

#### Crear torneo (saga)

1. **SPACE:** evalúa `torneos` consumiendo 1 de `torneosMes` en la misma operación. Sin `torneos` en el plan → 403 `FEATURE_NOT_IN_PLAN`; sin cupo → 403 `PLAN_LIMIT_EXCEEDED`; SPACE caído → 503. En los tres casos no se guarda nada. Los datos se validan **antes**, para no gastar una consulta.
2. Se guarda el torneo **`pendiente`**.
3. **Una reserva por partido, 4 a la vez**: `POST /reservas { clubId, pistaId, inicio, fin }` con el JWT del admin. Cada `reservaId` se apunta en el torneo en cuanto llega, así que si la saga se corta, las reservas se pueden liberar con `DELETE /torneos/{id}`. En paralelo para que un cuadro de 8–16 partidos quepa en el timeout del gateway (revisión de Juan en la [#153](https://github.com/PadelCloud/padelcloud/pull/153)); como mucho 4 para no cargar de golpe a Reservas ni a SPACE. Tras el primer fallo no se pide ninguna más, pero se espera a las que ya estaban en marcha para poder liberarlas. Si fallan varias, el motivo es el del primer partido del cuadro que ha fallado.
   - **Las reservas pasan por los límites de Reservas** del club: antelación máxima (7 días en Pro y 14 en Premium; Básico no tiene torneos) y una de `reservasMes` por partido. Un torneo más lejano que la antelación del plan acaba `rechazado`. Hay que tenerlo en cuenta en la demo.
4. **Si van todas:** un `Partido` por reserva (`torneoId`, el `inicio` de la reserva, el admin como `organizadorId`, sin jugadores, `abierto`) y el torneo pasa a **`confirmado`** → 201.
5. **Si falla una:** se borran los partidos creados y las reservas ya hechas (`DELETE /reservas/{id}`, 404 cuenta como hecho), el torneo pasa a **`rechazado`** con `motivoRechazo` y se hace **`revert`** del consumo en SPACE (si falla, solo se registra). Responde 201 si Reservas rechazó la reserva y el error (503, 500) si no respondió (decisiones del 27 dic en §2).
6. **Borrado a mitad:** si alguien hace `DELETE` del torneo mientras se reservan sus pistas o mientras se compensa, la saga lo ve al apuntar la siguiente reserva, al confirmar o al guardar el rechazo (el torneo ya no está `pendiente`), libera lo que haya creado, devuelve el consumo y responde **409 `CONFLICT`**.
7. **Con un 503 la respuesta no lleva el torneo** (formato de error de comunicacion.md §4), pero se queda guardado `rechazado` con su motivo: el panel del club lo ve en `GET /torneos`. Reintentar crea un torneo nuevo, que es lo esperado; el rechazado se puede borrar con `DELETE`.

## 3. Desarrollo final

Qué se ha implementado al final (endpoints, modelos, eventos, características avanzadas), con enlaces al código.

### Modelo `Partido`

- [`src/models/partido.js`](../../services/partidos/src/models/partido.js): `reservaId` (único: una reserva, un partido), `clubId`, `inicio` (cuándo empieza su reserva; obligatorio solo al crear), `organizadorId`, `torneoId?`, `jugadores` (máx. 4, sin repetidos), `jugadoresReserva` (interno, no sale en el JSON: los que venían en la reserva al abrir el partido), `nivelObjetivo?` (1–7), `estado` y `resultado` (sets `{ pareja1, pareja2 }`, máx. 3). Reglas entre campos: `abierto` tiene menos de 4 jugadores, `completo` y `jugado` tienen 4, y solo un partido `jugado` tiene `resultado` (y lo necesita), con una [pareja ganadora](#resultado-y-pareja-ganadora). Fechas `creadoEn`/`actualizadoEn` y `id` en el JSON (comunicacion.md §3).
- **Parejas:** las define el orden de `jugadores`: `jugadores[0]` y `[1]` son la `pareja1`, y `jugadores[2]` y `[3]` la `pareja2`. Es el mismo orden que `parejas` en `POST /elo` (comunicacion.md §7.4), así que quien guarde un partido (también la saga de torneos) tiene que respetarlo.
- [`src/models/partidoEstados.js`](../../services/partidos/src/models/partidoEstados.js): transiciones de [Estados de un partido](#estados-de-un-partido). Las comprueba el servicio antes de guardar (409 `INVALID_STATE`).
- [`src/models/partidoResultado.js`](../../services/partidos/src/models/partidoResultado.js): reglas de [Resultado y pareja ganadora](#resultado-y-pareja-ganadora). `ganadora(sets)` devuelve `0`, `1` o `null`, con los valores de `ganadora` de `POST /elo` (comunicacion.md §7.4). La usan la validación y la llamada a la Lambda.

### Modelo `Torneo` (T20)

- [`src/models/torneo.js`](../../services/partidos/src/models/torneo.js): `clubId`, `nombre`, `categoria` (`1a`–`5a`, los tramos de §2), `fechaInicio`/`fechaFin` (días), `plazas` (2–64 parejas), `inscritos` (`{ jugador1, jugador2 }`, como mucho `plazas`, nadie dos veces), `partidos` (1–63, `{ pistaId, inicio, fin, reservaId }`) y `estado` (`pendiente` al crearlo, `confirmado` o `rechazado`). Cada partido se reserva por horas completas (1 o 2 h), dentro de las fechas del torneo y sin solaparse con otro en la misma pista: así la saga no gasta reservas en un torneo que no puede salir. `reservaId` lo rellena la saga.
- [`src/models/comun.js`](../../services/partidos/src/models/comun.js): lo que comparten `Torneo` y `Partido` (JSON con `id` y fechas `creadoEn`/`actualizadoEn`, ids sin repetir).

### API de partidos (T11, [PR #95](https://github.com/PadelCloud/padelcloud/pull/95))

- [`src/routes/v1/partidos.js`](../../services/partidos/src/routes/v1/partidos.js): todas las rutas piden JWT; `POST` solo el rol `jugador`.
- [`src/controllers/partidos.js`](../../services/partidos/src/controllers/partidos.js) (solo HTTP: 201 + `Location`, `X-Total-Count`, 204) y [`src/controllers/paginacion.js`](../../services/partidos/src/controllers/paginacion.js) (`?limit=` 1–100, 20 por defecto; `?offset=` ≥ 0; fuera de rango → 400).
- [`src/services/datosJugadores.js`](../../services/partidos/src/services/datosJugadores.js): añade `datosJugadores` a los partidos justo antes de responder (T59). No se guarda en el partido, y el `PUT` lo ignora. Tests en [`partidosDatosJugadores.test.js`](../../services/partidos/tests/component/partidosDatosJugadores.test.js).
- [`src/services/partidos.js`](../../services/partidos/src/services/partidos.js): `abrir` sigue [Abrir un partido](#abrir-un-partido) (la entrada se valida con las reglas del modelo **antes** de llamar a Reservas); `borrar`, lo descrito en [Otros casos](#estados-de-un-partido), y si la reserva ya no existe (404) también se borra el partido. El listado va del más nuevo al más antiguo.
- Tests: [`tests/component/partidos.test.js`](../../services/partidos/tests/component/partidos.test.js) (66 con los del matchmaking y los de la hora pasada, con Reservas y SPACE mockeados).

### `PUT /partidos/{id}` (T12)

- [`src/services/partidoReemplazo.js`](../../services/partidos/src/services/partidoReemplazo.js): el `PUT` de [Reglas del `PUT`](#estados-de-un-partido): transición, validación, qué se puede cambiar, Reservas, guardar y ELO, en ese orden.
- [`src/services/partidoReserva.js`](../../services/partidos/src/services/partidoReserva.js): todo lo que un partido hace con su reserva (abrir, cerrar, cancelar, cambiar jugadores, mover a otra reserva), con lo que se deshace si algo falla.
- [`src/services/partidoElo.js`](../../services/partidos/src/services/partidoElo.js) y [`src/jobs/eloPendiente.js`](../../services/partidos/src/jobs/eloPendiente.js): resultado, eventos y reintento de los ELO pendientes.
- [`src/models/jugadorMV.js`](../../services/partidos/src/models/jugadorMV.js): el modelo de la vista materializada, que rellena el [consumidor de eventos](#eventos-consumidor-t41). Si falta la ficha de algún jugador, el ELO de ese partido queda pendiente.
- Los eventos salen por el [publicador](#eventos-publicador-t40), sin `await`: nunca rechaza y, con el broker caído, sus reintentos no retrasan la respuesta.
- El modelo usa `optimisticConcurrency`: un `save()` sobre datos antiguos lanza `VersionError` (409 `CONFLICT` si vuelve a pasar al repetirlo).
- Tests: [`tests/component/partidosPut.test.js`](../../services/partidos/tests/component/partidosPut.test.js), con Reservas, Ranking y el publicador mockeados.

### Unirse y salir (T13)

- `POST /partidos/{id}/jugadores` (solo el rol `jugador`) y `DELETE /partidos/{id}/jugadores/{jugadorId}`, según [Unirse y salir](#unirse-y-salir).
- [`src/services/partidoJugadores.js`](../../services/partidos/src/services/partidoJugadores.js): `unirse` y `salir`, con sus comprobaciones. El alta y la baja en Reservas, y cómo se deshace, en [`partidoReserva.js`](../../services/partidos/src/services/partidoReserva.js) (`unirAReserva` y `sacarDeReserva`).
- [`src/models/partidoNivel.js`](../../services/partidos/src/models/partidoNivel.js): `encajaNivel(nivelObjetivo, nivel)`, el rango de ± 0,5. Lo comparte con el listado a través de `rangoNivel(nivel)`.
- [`src/services/concurrencia.js`](../../services/partidos/src/services/concurrencia.js): `repetirSiCambia`, el reintento ante un `VersionError`. También lo usa el `PUT`.
- Quien sale se quita también de `jugadoresReserva`: si vuelve a unirse y el partido se borra, se le quita de la reserva como a los demás.
- Tests: [`tests/component/partidosJugadores.test.js`](../../services/partidos/tests/component/partidosJugadores.test.js) (59, con Reservas mockeado) y [`tests/unit/partidoNivel.test.js`](../../services/partidos/tests/unit/partidoNivel.test.js). Probado además contra el Reservas real de `dev` el 29 dic: 20 partidos con 6 altas a la vez (entran 3 y las otras 3 dan 409), 20 dobles clics y 20 altas con una baja a la vez, siempre con los mismos jugadores en el partido y en la reserva.

### Matchmaking por nivel (T14)

- [`src/services/matchmaking.js`](../../services/partidos/src/services/matchmaking.js): `exigirMatchmaking` (al abrir y en el `PUT`) y `conMatchmaking` (listado, con lo guardado 60 s), según [Matchmaking según el plan](#matchmaking-según-el-plan).
- [`src/clients/space.js`](../../services/partidos/src/clients/space.js): `tieneFuncionalidad(clubId, funcionalidad)`, que evalúa sin consumir.
- [`src/controllers/filtrosPartidos.js`](../../services/partidos/src/controllers/filtrosPartidos.js): lee `?abiertos=` y `?nivel=`.
- Tests: en `partidos.test.js` y `partidosPut.test.js`, y [`tests/unit/matchmaking.test.js`](../../services/partidos/tests/unit/matchmaking.test.js) (los 60 s). Probado además el 29 dic en el compose con el Reservas real y el mock de SPACE: clubes Básico, Pro y Premium, una bajada a Básico y SPACE caído.

### Partidos cuya hora ya ha pasado (T49)

- `inicio` lo ponen `abrir` ([`partidos.js`](../../services/partidos/src/services/partidos.js)), `moverAReservaNueva` ([`partidoReserva.js`](../../services/partidos/src/services/partidoReserva.js)) y `confirmar` ([`torneoSaga.js`](../../services/partidos/src/services/torneoSaga.js)).
- El filtro está en `filtroListado` (`partidos.js`) y vale para la página, `X-Total-Count` y el filtro por nivel. A SPACE ya no se le pregunta por clubes que solo tienen partidos pasados.
- Un partido `aplazado` conserva la fecha de la reserva que se canceló hasta que se reprograma.
- Tests: en `partidos.test.js`, `partidosPut.test.js`, `torneoSaga.test.js` y [`partido.model.test.js`](../../services/partidos/tests/unit/partido.model.test.js). Probado además el 1 ene en el compose con el Reservas real y el mock de SPACE: abrir, esperar a que llegue la hora, reprogramar tras cancelar la reserva y un torneo confirmado y otro rechazado.

### API de torneos (T20 y T21)

- [`src/routes/v1/torneos.js`](../../services/partidos/src/routes/v1/torneos.js): todas las rutas piden JWT; `GET` para cualquiera y `POST`, `PUT` y `DELETE` solo para el rol `admin_club`.
- [`src/controllers/torneos.js`](../../services/partidos/src/controllers/torneos.js) (solo HTTP: 201 + `Location`, `X-Total-Count`, 204) con la misma [paginación](../../services/partidos/src/controllers/paginacion.js) que partidos.
- [`src/services/torneos.js`](../../services/partidos/src/services/torneos.js):
  - `POST`: el `clubId` sale del JWT (admin sin club → 403); `estado`, `clubId` y los `reservaId` del cuerpo se ignoran. Lo guarda y lo lleva a su estado final la saga (abajo).
  - `PUT` reemplaza `nombre`, `categoria`, `plazas` e `inscritos` (si falta alguno, 400). Un torneo `rechazado` → 409 `INVALID_STATE`. `fechaInicio`, `fechaFin`, `partidos` y `estado` se ignoran, como hace Reservas con `jugadores`: ya hay reservas hechas y el estado lo pone la saga.
  - `DELETE`: 409 `INVALID_STATE` si algún partido del torneo está `jugado`; si no, `DELETE /reservas/{id}` de cada reserva de la saga con el JWT del admin (404 cuenta como hecho, 503 si Reservas falla y no se borra nada) y después borra sus partidos y el torneo. Si se corta a medias, repetir el `DELETE` termina el trabajo.
- [`src/services/torneoSaga.js`](../../services/partidos/src/services/torneoSaga.js): la [saga](#crear-torneo-saga) del `POST`, paso a paso. [`src/clients/space.js`](../../services/partidos/src/clients/space.js): `consumir` y `revertir` contra SPACE (infra/pricing/README.md §3.3), con el mismo timeout y circuit breaker que el resto de clientes; ningún 4xx de SPACE es culpa del usuario (→ 500) y un `revert` que SPACE ya no conoce (404) cuenta como hecho.
- [`src/services/permisos.js`](../../services/partidos/src/services/permisos.js): un `admin_club` solo gestiona lo de su club; lo usan partidos y torneos.
- Los errores de validación dentro de una lista dan la ruta completa del campo (`partidos.0.fin`).
- Tests: [`tests/component/torneos.test.js`](../../services/partidos/tests/component/torneos.test.js) (29) y [`tests/component/torneoSaga.test.js`](../../services/partidos/tests/component/torneoSaga.test.js) (19), con Reservas y SPACE mockeados; [`tests/unit/space.test.js`](../../services/partidos/tests/unit/space.test.js) (el cliente) y [`tests/unit/torneo.model.test.js`](../../services/partidos/tests/unit/torneo.model.test.js) (36).

### Resultado y pareja ganadora

Es la regla habitual de los clubes, para poder registrar un partido aunque se acabe la hora de pista. Acordada en la revisión del [PR #15](https://github.com/PadelCloud/padelcloud/pull/15) (14 dic).

- **Set terminado:** 6 con 2 de ventaja (6-0 … 6-4), 7-5 o 7-6, para cualquiera de las dos parejas.
- **Solo el último set puede quedar a medias.** Los anteriores tienen que estar terminados.
- **Un marcador imposible** (8-2, 7-3, 8-6…) siempre es un error, también en el último set. Un super tie-break (10-8) tampoco se admite.
- **Gana** la pareja con más sets terminados. Si van empatadas, la que vaya por delante en el set a medias.
- **Si no gana ninguna, el partido no se puede marcar como `jugado`.** Este caso y los anteriores dan 400 `VALIDATION_ERROR` con `field: resultado`, y el partido no cambia.

| Resultado | Quién gana |
|---|---|
| `6-3, 3-5` | Pareja 1: 1-0 en sets terminados |
| `6-3, 3-6, 4-2` | Pareja 1: 1-1, pero va por delante en el tercero |
| `6-3, 3-6, 2-2` | Nadie → 400 |
| `6-3, 3-6` | Nadie → 400 |
| `4-2` | Pareja 1: va por delante |

### Eventos: publicador (T40)

- [`src/events/publisher.js`](../../services/partidos/src/events/publisher.js): `publicar(type, data, { occurredAt } = {})`, la firma acordada con Juan para T12. Monta el sobre común (`id` UUID, `version: 1`, `source: 'partidos'`, `occurredAt`: el que le pasan o ahora) y lo publica en `padelcloud.events` con el `type` como routing key, persistente, `contentType: application/json` y `messageId` = `id` (infra/rabbitmq/README.md «Publicar»), por un canal de confirmación.
- **Nunca rechaza** (decisión del 27 dic): si RabbitMQ no confirma (o no lo hace en **2 s**, por ejemplo con *flow control*) o no hay conexión, reintenta 3 veces con espera creciente y, si no, lo registra en el log y lo cuenta como `fallido`. **Se llama sin `await`** (`void publicar(...)`): con el broker caído los reintentos tardan unos segundos y no deben retrasar la respuesta (revisión de Juan en la [#155](https://github.com/PadelCloud/padelcloud/pull/155)). No se deshace la operación del usuario (comunicacion.md §8). Se eligió frente a un *outbox* en Mongo como el de Clubes porque perder un `elo.actualizado` se corrige solo (el siguiente lleva el ELO acumulado de la Lambda) y `partido.jugado` no tiene consumidores.
- [`src/events/broker.js`](../../services/partidos/src/events/broker.js): conexión con reconexión automática de `amqplib` (`recovery`); comprueba el exchange con `checkExchange`, nunca lo declara. Partidos arranca y atiende peticiones aunque RabbitMQ no esté. `RABBITMQ_URL` es opcional: sin ella no se publica nada (tests y desarrollo sin broker); **ojo al desplegar (T58)**, porque sin ella Partidos arranca y solo lo avisa en el log. Con `SIGTERM` (así para Kubero el contenedor) o `SIGINT`, [`src/server.js`](../../services/partidos/src/server.js) deja de aceptar peticiones, termina las que hay y cierra RabbitMQ y Mongo.
- Métrica `eventos_publicados_total { type, resultado }` (`publicado`/`fallido`), con las series a 0 desde el arranque, para el panel (T51).
- Tests: [`tests/unit/publisher.test.js`](../../services/partidos/tests/unit/publisher.test.js) y [`tests/unit/broker.test.js`](../../services/partidos/tests/unit/broker.test.js). Probado además contra el RabbitMQ de `infra/rabbitmq`: un `elo.actualizado` llega a `jugadores.events` con su `occurredAt`, y con el broker apagado se registra el fallo sin tirar el proceso.

### Eventos: consumidor (T41)

- [`src/events/consumer.js`](../../services/partidos/src/events/consumer.js) consume `partidos.events` (comunicacion.md §8, infra/rabbitmq/README.md «Consumir»):
  - **Idempotente** por `id`: [`processed_events`](../../services/partidos/src/models/processedEvent.js), que caduca a los 7 días (TTL). Un repetido hace `ack` sin procesarse.
  - `ack` solo después de procesar y guardar. Tipos que no consume y `version` desconocidas: `ack` y log.
  - **Errores:** reenvía una copia a su cola con `x-retries` + 1 (espera 1, 2 y 3 s) y confirma el original; tras 3 reintentos, `nack` sin reencolar → `padelcloud.dlq`. Un mensaje mal formado o con datos inválidos va directo a la DLQ (decisión del 27 dic en §2). Los datos se validan con el modelo **antes** de guardar, porque `updateOne` no comprueba los campos obligatorios que faltan y dejaría fichas a medias (revisión de Juan en la [#156](https://github.com/PadelCloud/padelcloud/pull/156)).
  - Métrica `eventos_consumidos_total { type, resultado }` (`procesado`, `repetido`, `ignorado`, `reintento`, `dlq`), con las series a 0 desde el arranque, para el panel (T51).
- [`src/events/broker.js`](../../services/partidos/src/events/broker.js): canal de consumo propio (separado del de publicación), `prefetch` 10 y `checkQueue` sin declarar nada. Se vuelve a crear en cada reconexión. Si el canal se cierra mientras se procesa un mensaje (por ejemplo, en la espera de un reintento), el error se registra y RabbitMQ reentrega el mensaje al reconectar: Partidos no se cae.
- [`src/services/jugadoresMV.js`](../../services/partidos/src/services/jugadoresMV.js) y el modelo [`JugadorMV`](../../services/partidos/src/models/jugadorMV.js): las reglas de [docs/ranking §4](../ranking/README.md#4-cambios-en-contratos-compartidos). Como el orden no está garantizado, guarda el `occurredAt` del último evento aplicado: `datosActualizadosEn` para `jugador.*` (nombre, nivel y ciudad) y `eloActualizadoEn` para `elo.actualizado` (el ELO). Uno atrasado no pisa a uno más nuevo. Si dos eventos del mismo jugador llegan a la vez sin ficha (`prefetch` 10), los dos intentan crearla y el segundo choca con el índice único: se repite una vez, y ya decide el filtro de fechas. `jugador.eliminado` **no borra** la ficha: la deja `eliminado`, sin datos y con su fecha, para que un `jugador.*` atrasado no la recupere; `elo.actualizado` no la toca y para `POST /elo` cuenta como que no está.
- [`src/services/partidoAplazado.js`](../../services/partidos/src/services/partidoAplazado.js): `reserva.cancelada` pasa a `aplazado` el partido de esa reserva si está `abierto` o `completo`. Sube la versión del documento, así que un `PUT` que estuviera en marcha choca con `VersionError`, se repite con el estado nuevo y no pisa el aplazamiento.
- **`elo.actualizado`** llega a `partidos.events` desde la [#165](https://github.com/PadelCloud/padelcloud/pull/165) de P3; el test de integración del ELO lo comprueba.
- Tests: [`tests/component/eventos.test.js`](../../services/partidos/tests/component/eventos.test.js) (con Mongo en memoria y un canal falso) y [`tests/unit/broker.test.js`](../../services/partidos/tests/unit/broker.test.js). Probado además contra el RabbitMQ de `infra/rabbitmq`: un `jugador.creado` publicado en el exchange crea la ficha, el mismo `id` repetido se ignora y un mensaje que no es JSON acaba en `padelcloud.dlq`. Con Mongo parado y cerrando las conexiones de RabbitMQ durante los reintentos, Partidos sigue vivo y procesa el evento cuando Mongo vuelve.

### Tests de integración (T45)

[`infra/integration/tests/partidos.test.js`](../../infra/integration/tests/partidos.test.js) recorre nuestros flujos a través del gateway, con los servicios de verdad del compose global (Jugadores, Clubes, Reservas, Ranking, RabbitMQ y el mock de SPACE). Lo ejecuta `integration.yml` en cada PR a `dev` y `main` (guía en [docs/infra](../infra/README.md#tests-de-integración-para-todas-las-parejas)):

- **Abrir un partido** desde una reserva: la reserva queda `abierta`, y quien se une entra también en ella (con la `x-internal-key` real de Reservas). Una reserva que ya tiene partido → 409.
- **Resultado → ELO:** 4 jugadores, la reserva (de 1 minuto, para que quepa en el horario del club a cualquier hora) empieza a los pocos segundos (Reservas solo crea reservas futuras y el resultado pide que haya empezado), `PUT` con el resultado → `eloPendiente: false`, y Jugadores recibe `elo.actualizado` y pone 1516/1516/1484/1484 en los perfiles.
- **Matchmaking:** en un club Pro, el partido con nivel sale con `?abiertos=true&nivel=` de ese nivel y no con otro; en un club Básico, pedir un nivel → 403 `FEATURE_NOT_IN_PLAN` y la reserva sigue cerrada.
- **Saga:** un club Pro crea un torneo `confirmado` con sus reservas; con una pista ocupada, el torneo acaba `rechazado` (`PISTA_OCUPADA`) y la reserva que ya se había hecho se borra; un club Básico → 403 `FEATURE_NOT_IN_PLAN`.

Cada test crea su club, su admin (con un login nuevo para que el JWT lleve el `clubId`) y sus jugadores. Registro y login cuentan para el límite del gateway sin token (120 por minuto e IP): una ejecución completa cabe, pero lanzarla varias veces seguidas da 429.

### Métricas (T50)

`GET /metrics` ([middleware](../../services/partidos/src/middlewares/metrics.js)) publica, además de las métricas HTTP comunes (`http_requests_total`, `http_request_duration_seconds`) y las de eventos (`eventos_publicados_total`, `eventos_consumidos_total`), estas propias. Las series que se conocen de antemano nacen a 0 al arrancar: si una serie nace en 1, `increase()` de Prometheus no ve ese primer valor.

| Métrica | Etiquetas | Qué cuenta | Dónde |
|---|---|---|---|
| `dependencia_llamadas_total` | `dependencia` (`reservas`, `ranking`, `space`) · `resultado` | Cada llamada, ya con sus reintentos: `ok`, `error_cliente` (4xx), `caida` (5xx, timeout o sin conexión) o `rechazada` (breaker abierto, no llega a salir) | [`clients/http.js`](../../services/partidos/src/clients/http.js) |
| `dependencia_duracion_segundos` | `dependencia` | Duración de **cada intento** HTTP (histograma de 50 ms a 5 s, el timeout de Ranking). Las llamadas a Ranking son las llamadas a la Lambda | [`clients/http.js`](../../services/partidos/src/clients/http.js) |
| `circuito_estado` | `dependencia` | Circuit breaker: 0 cerrado, 1 semiabierto, 2 abierto | [`clients/http.js`](../../services/partidos/src/clients/http.js) |
| `torneos_saga_total` | `resultado` | Cómo acaba cada saga: `confirmado`, `rechazado` (Reservas rechaza una reserva), `sin_plan` (403 de SPACE), `borrado` (409: el torneo se borró a mitad) o `error` (503/500). Un cuerpo inválido (400) no cuenta | [`services/torneoSaga.js`](../../services/partidos/src/services/torneoSaga.js) |
| `elo_calculos_total` | `origen` (`resultado`, `reintento`) · `resultado` (`calculado`, `pendiente`) | ELO al registrar un resultado (`PUT`) y en el job de pendientes | [`services/partidoElo.js`](../../services/partidos/src/services/partidoElo.js) |

- **La etiqueta `route`** de las métricas HTTP es el patrón (`/api/v1/partidos/:id`), también en los errores: Express deshace `req.baseUrl` al salir del router con un error, así que el prefijo se guarda al entrar (`guardarPrefijo`). Sin él, un 503 salía con `route="/"` y el panel, que filtra por `/api/.*`, no lo contaba. Un 401 lleva solo el prefijo, porque no llega a ninguna ruta. Lo mismo un 404 de una subruta o un método que no existen dentro de `/partidos` o `/torneos`; fuera de ellos, `unmatched`. Tests: [`tests/component/metrics.test.js`](../../services/partidos/tests/component/metrics.test.js).
- Los nombres de las tres primeras son los mismos que en Clubes (docs/clubes §2, 17 dic), para que el panel general enseñe las dependencias de los dos servicios igual.
- Tests: bloque «métricas» de [`tests/unit/httpClient.test.js`](../../services/partidos/tests/unit/httpClient.test.js) (las tres por dependencia, también el paso a semiabierto y cerrado), de [`tests/component/torneoSaga.test.js`](../../services/partidos/tests/component/torneoSaga.test.js) (un caso por resultado) y de [`tests/component/partidosPut.test.js`](../../services/partidos/tests/component/partidosPut.test.js) (ELO), y [`tests/component/app.test.js`](../../services/partidos/tests/component/app.test.js) (`/metrics` las publica desde el arranque).
- **Panel «Partidos (P4)»** (T51, avanzada (j)): [`infra/monitoring/grafana/dashboards/partidos.json`](../../infra/monitoring/grafana/dashboards/partidos.json), con filas de API, saga de torneos, ELO y Lambda (cálculos, latencia y circuito), Reservas y SPACE, eventos y proceso Node.js. Lo carga Grafana solo, en **Dashboards → PadelCloud** (http://localhost:3001 con el compose global). El **panel general** de la aplicación ([`general.json`](../../infra/monitoring/grafana/dashboards/general.json)) también es nuestro, porque la monitorización es de P4 ([infra/monitoring «Paneles»](../../infra/monitoring/README.md#paneles)).

### Frontend de partidos (T53)

Código en [`frontend/src/features/partidos/`](../../frontend/src/features/partidos/). Rutas propias en [`index.jsx`](../../frontend/src/features/partidos/index.jsx):

| Ruta | Pantalla | Quién |
|---|---|---|
| `/partidos?ver=nivel\|todos\|mios` | Partidos a mi nivel, todos los abiertos y los míos | `jugador` |
| `/partidos/nuevo?reservaId=` | Abrir un partido desde una de mis reservas | `jugador` |
| `/partidos/:id` | Detalle, unirse, salir y cancelar | `jugador` y `admin_club` |
| `/partidos/:id/resultado` | Registrar el resultado | El organizador y el `admin_club` del club |

- **Filtro por nivel:** usa el nivel del perfil. La pantalla avisa siempre de que faltan los partidos sin nivel y los de clubes sin `matchmaking`, con un enlace a «Todos». Si SPACE no responde, también enlaza a «Todos», que no lo necesita.
- **Fecha:** sale de `inicio`. La pista y la hora de fin solo se enseñan a quien puede leer la reserva (sus jugadores y el club).
- **Errores** ([`errores.js`](../../frontend/src/features/partidos/errores.js)): un 409 `CONFLICT` al unirse puede ser por varias cosas, así que se vuelve a leer el partido para decir cuál.
- **Reglas repetidas en el frontend** (margen de nivel, sets válidos, quién puede hacer qué): sirven para no ofrecer lo que va a fallar; decide el servicio. Si cambian allí, hay que cambiarlas en `nivel.js`, `resultado.js` y `partido.js`.
- **Peticiones:** 12 partidos por página. Los nombres de los clubes se guardan en memoria, porque el gateway corta a las 120 por minuto, y los de los jugadores vienen en cada partido (`datosJugadores`, T59). A Jugadores solo se le pide el nivel de quien mira, recién leído porque se puede cambiar en el perfil.
- **Límite conocido:** «Mis partidos» enseña los 100 últimos.

### Despliegue en Kubero (T58)

Partidos y Ranking se despliegan como dos apps más del pipeline `padelcloud` de Kubero, igual que el resto de servicios ([docs/infra «CD con Kubero»](../infra/README.md#cd-con-kubero)). Kubero está en un servidor de Jesús Pons (P1); las apps de P4 las crea y configura Jesús Villalba con esta lista. Ranking va, **de forma provisional**, en un contenedor (plan B de [docs/ranking](../ranking/README.md)): el destino final es AWS Lambda (T32), porque sin ella no cuenta la avanzada (h) y nos quedamos sin margen para el 10. Su base está en Atlas desde el principio, para que al pasar a Lambda no haya que mover los datos.

El panel de Kubero está en https://kubero.jesuspons.dev (cuenta de la universidad; las credenciales no van al repo).

> ⚠️ **Kubero cambia la rama a `main` cada vez que se edita una app.** Lo que está desplegado es `stage` con la rama `dev`: después de **cualquier** cambio (variables, add-ons, health check…), volver a poner la rama `dev` antes de guardar. Si no, la app pasa a construir `main`.

**Apps** (fase `stage`, rama `dev`; `production` igual con `main`):

| App | Dockerfile | Base de datos | Sonda de salud |
|---|---|---|---|
| `partidos` | `services/partidos/Dockerfile` | Add-on MongoDB de Kubero (como Clubes): base y usuario `partidos` | `/health/live` ([#196](https://github.com/PadelCloud/padelcloud/pull/196)): responde mientras el proceso funcione. Con `/health`, unos segundos sin Mongo reiniciarían el pod, y con `/` (la de por defecto) da 404 y se reinicia sin parar |
| `ranking` | `services/ranking/Dockerfile` | Base `ranking` en **Atlas** (cluster de P4, con un usuario solo para ella). Es replica set, que hace falta porque `POST /elo` usa transacciones, y la misma base servirá a la Lambda. En Atlas, *Network Access* tiene que dejar entrar al servidor de Kubero | `/health`: abre la conexión a Mongo y da `503` sin ella |

Los dos leen el puerto de `PORT` (Partidos, 3000 por defecto; Ranking, 3010), así que vale el que ponga Kubero.

**Variables de `partidos`.** Todas son obligatorias menos `RABBITMQ_URL` y `ELO_REINTENTO_MS`, y si falta una el contenedor no arranca y lo dice en el log. Los secretos que ya existen en Kubero se copian de otra app; nunca van al repo ni al chat.

| Variable | Valor en `stage` |
|---|---|
| `MONGO_URL` | La del add-on MongoDB de `partidos` |
| `JWT_PUBLIC_KEY` | La misma que tienen el gateway y el resto de servicios |
| `INTERNAL_KEY` | **La misma que la app `reservas`**: sin ella, unirse a un partido da `403` en Reservas |
| `RESERVAS_URL` | `http://reservas-kuberoapp.padelcloud-stage.svc.cluster.local:80` |
| `RABBITMQ_URL` | La misma que usa Reservas (`amqp://<usuario>:<contraseña>@<rabbitmq interno>:5672`). Sin ella Partidos arranca, pero sin eventos: no aplaza partidos por lluvia ni rellena `JugadorMV`, y los jugadores salen sin nombre (T59) |
| `RANKING_URL` | `http://ranking-kuberoapp.padelcloud-stage.svc.cluster.local:80` |
| `RANKING_API_KEY` | Una clave nueva y larga, **la misma en `ranking`** |
| `SPACE_URL` | `https://space.score.us.es` |
| `SPACE_API_KEY` | La de la organización, la misma que en el gateway ([infra/pricing](../../infra/pricing/README.md)) |
| `ELO_REINTENTO_MS` | Opcional; 5 min por defecto |

**Variables de `ranking`:** `MONGO_URL` (la de Atlas, `mongodb+srv://…/ranking`), `RANKING_API_KEY` (la de `partidos`), `SPACE_URL` y `SPACE_API_KEY` (las mismas que `partidos`; `GET /ranking?club=` mira si el club es Premium) y `ELO_K` (opcional, 32).

**En otras apps de Kubero:**

| App | Variable | Valor |
|---|---|---|
| `gateway` | `PARTIDOS_URL` | `http://partidos-kuberoapp.padelcloud-stage.svc.cluster.local:80` |
| `gateway` | `RANKING_URL` | `http://ranking-kuberoapp.padelcloud-stage.svc.cluster.local:80` |
| `prometheus` | `PARTIDOS_TARGET` | `partidos-kuberoapp.padelcloud-stage.svc.cluster.local:80`, sin `http://` ([infra/monitoring](../../infra/monitoring/README.md#en-kubero)) |

RabbitMQ no necesita nada: la cola `partidos.events` y sus enlaces ya están en sus definiciones ([infra/rabbitmq](../../infra/rabbitmq/README.md)).

**Comprobación** desde fuera, a través del gateway (`https://padelclouddev.jesuspons.dev`):

1. `GET /api/v1/partidos` **con token** → `200` y una lista. Sin token no sirve para comprobarlo: el gateway da `401` antes de llamar a Partidos.
2. `GET /api/v1/ranking?ciudad=Sevilla` → `200` (hoy da `503`: el gateway no tiene `RANKING_URL`).
3. Flujo completo con la app: abrir un partido desde una reserva, unirse, registrar el resultado y ver el ELO nuevo en el perfil (`elo.actualizado` llega a Jugadores por RabbitMQ).
4. En Grafana, el panel «Partidos (P4)» con datos y `up{service="partidos"}` a 1.

## 4. Cambios en contratos compartidos

Cambios que afectan a otras parejas (API, eventos, pricing): qué cambia, con quién se acordó y cuándo. Recuerda actualizar también CLAUDE.md.

- **2026-12-10 · Al cancelar un partido, Partidos cancela su reserva** (afecta a P3). Usa `PUT /reservas/{id}`, que Reservas ya tiene. Reservas publica `reserva.cancelada` y Jugadores avisa por email a los jugadores de la reserva. **✅ Acordado con P3 el 11 dic**: 404 si la reserva ya no existe y 409 `INVALID_STATE` si ya estaba cancelada **o ya ha empezado** (ver [Al cancelar](#estados-de-un-partido)).
- **2026-12-11 · Abrir un partido desde una reserva** (afecta a P3; cambia comunicacion.md §7.1). `POST /partidos` ya no crea la reserva: recibe el `reservaId` y Partidos la abre con `PUT` y `abierta: true`. Solo la saga de torneos crea reservas con `POST`. **✅ Acordado con P3 el 11 dic.**
- **2026-12-11 · Campo `abierta` en la reserva y alta del que se une** (afecta a P3, y a P1 porque ahora sí les llegan los emails). Reservas añade `abierta` (false por defecto, **obligatorio en el `PUT`**: si falta, 400) y deja que un jugador se una a una reserva abierta con su JWT y la cabecera `x-internal-key` (`POST /reservas/{id}/jugadores`) y se salga (`DELETE`). El `PUT` ignora `jugadores`. El creador no puede salirse (409). **✅ Acordado con P3 el 11 dic (#16) e implementado por ellos** ([#163](https://github.com/PadelCloud/padelcloud/pull/163)). Partidos lo usa desde T13.
- **2026-12-14 · `CLAUDE.md` raíz actualizado** con lo que llama Partidos (§5 y §6.1) y el modelo `Partido` (`organizadorId`, `cancelado`). La parte de Reservas (§5 de P3: `abierta` y las rutas de jugadores) la actualiza P3 en su PR.
