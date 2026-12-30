# Reservas · decisiones de diseño

> **Pareja dueña:** P3 · Alberto Valenzuela Muñoz y Juan Rodríguez Salvador
>
> Esta carpeta la mantiene solo la pareja dueña. Lo que se decida aquí **prevalece** sobre la propuesta inicial de [CLAUDE.md](../../CLAUDE.md#p3--reservas).

## 1. Propuesta inicial

Punto de partida: [CLAUDE.md](../../CLAUDE.md#p3--reservas). Resume aquí lo que se acepta tal cual y lo que se quiere cambiar.

## 2. Decisiones tomadas

| Fecha | Decisión | Alternativas consideradas | Motivo |
|---|---|---|---|
| 2026-12-09 | El JWT se valida en el propio servicio con la clave pública (`src/middlewares/auth.js`), sin llamar a Jugadores; todo `/api/v1/reservas` exige token | Fiarse del gateway | comunicacion.md §5: cada servicio vuelve a validar el token |
| 2026-12-09 | Reglas de la reserva: de 0 a 4 jugadores sin repetidos (0 solo si la crea un `admin_club`, p. ej. la saga de torneos; cambiado el 2026-12-27 a petición de P4), `fin > inicio`, duración máxima 180 min e `inicio` futuro al crear. Solape = otra reserva `confirmada` de la misma pista con `inicio < otraFin` y `fin > otraInicio` (`409 PISTA_OCUPADA`) | — | Las canceladas no ocupan la pista; una reserva justo a continuación de otra es válida |
| 2026-12-09 | Permisos: un jugador crea en cualquier club y se añade solo a `jugadores`; un `admin_club` solo crea en su club y no se añade. Ver una reserva: el creador, sus jugadores o el admin del club. Modificar (`PUT`) y borrar (`DELETE`): el creador o el admin del club; un jugador añadido, si no puede ir, se sale | Que cualquier jugador de la reserva pueda modificarla o cancelarla para todos | El admin reserva para otros (saga de torneos de P4, que compensa con `DELETE` usando el JWT del admin) |
| 2026-12-09 | Listado (`GET /reservas`): un jugador ve siempre las reservas en las que juega (`?jugador=` se ignora); un admin, las de su club, y puede filtrar por `?jugador=`; un admin sin club, lista vacía | Exigir `?jugador=` y dar `403` si no es el propio | Es un filtro de la consulta con `req.user`, no un permiso |
| 2026-12-09 | La entrada HTTP se valida con **express-validator** (reglas en `src/validators/reservas.js`); el middleware `validar` traduce los errores al formato común y deja en `req.datos` solo los campos validados (`matchedData`) | Validadores escritos a mano | Librería estándar de Express, reglas declarativas; los campos que calcula el servidor se ignoran solos |
| 2026-12-09 | Los permisos se comprueban con middlewares en las rutas: `validar` (400) → `cargarReserva` (404) → `autorizar(puede.x)` (403). Las reglas son funciones puras en `src/policies/reservas.js`; el servicio no comprueba permisos | Comprobarlos dentro de cada función del servicio | En las rutas se ve quién puede hacer qué; el servicio lo usan igual el job de lluvia y los consumidores de eventos, que no tienen usuario; se valida antes de autorizar (un dato mal formado da 400, no 403) |
| 2026-12-09 | Jugadores de una reserva: los añade **el creador**, al crear (`POST /reservas` con `jugadores`) o después (`POST /reservas/{id}/jugadores`). El añadido puede salirse cuando quiera (`DELETE /reservas/{id}/jugadores/{jugadorId}`). Un jugador no puede estar en dos reservas confirmadas que se solapen (`409 CONFLICT`): se comprueba al crear (con todos los de `jugadores`, también el creador), al cambiar la hora con `PUT` y al añadir a alguien, con una sola función del servicio (`comprobarJugadoresLibres`), no con un middleware, porque consulta la BD y la usan también el job y los consumidores. El `PUT` ya no cambia `jugadores` | Añadir con `PUT` reemplazando la lista · invitación que el jugador acepta o rechaza | Validaciones propias y sin pisar cambios simultáneos. Es el flujo del mockup y no cambia el contrato con P4. El aviso «te han añadido» queda pendiente: necesita un evento nuevo que hay que acordar con P1 |
| 2026-12-28 | Campo `abierta` (booleano, `false` al crear; el `POST` lo ignora). Solo se cambia con `PUT`, donde es **obligatorio** (`400` si falta o no es booleano), y lo pueden cambiar el creador y el `admin_club` del club (los mismos que modifican). Cerrarla no echa a nadie | Opcional en el `PUT` con `false` por defecto | Acordado con P4 el 11 dic (#16): si un cliente manda el `PUT` sin el campo, no cierra un partido sin querer |
| 2026-12-28 | `POST /reservas/{id}/jugadores { jugadorId }` → `201` con `Location: /reservas/{id}/jugadores/{jugadorId}` y la reserva actualizada. El creador añade a cualquiera (también el `admin_club` a las reservas de torneo que ha creado); un jugador se añade a sí mismo solo si está `abierta` y llega `x-internal-key` = `INTERNAL_KEY` (comparada en tiempo constante y nunca en los logs). `403` en otro caso; `409 INVALID_STATE` si está cancelada o ha empezado; `409 CONFLICT` si ya está dentro, está llena o el jugador tiene otra reserva confirmada que se solapa. Se añade con una actualización condicionada en Mongo. `INTERNAL_KEY` es opcional: sin ella nadie se une por su cuenta | Comprobar y después guardar con `save()` · `INTERNAL_KEY` obligatoria al arrancar | Acordado con P4 en la #16. Con dos altas a la vez del último hueco no se pasa de 4 ni se repite nadie. Sin clave el servicio sigue arrancando, pero sin poder unirse, que es lo seguro |
| 2026-12-28 | `DELETE /reservas/{id}/jugadores/{jugadorId}` → `204`, sin `x-internal-key`. Cada jugador se quita a sí mismo; el creador y el `admin_club` del club quitan a otros; el resto, `403`. El creador no puede salirse (`409 CONFLICT`), lo pida él o el admin. `404` si la reserva no existe o el jugador no está en ella; `400 INVALID_ID` si el id está mal formado. No mira el estado de la reserva | Dar `409 INVALID_STATE` si está cancelada o ya ha empezado | Es lo acordado con P4 en la #16: salir de un partido aplazado (reserva cancelada por lluvia) tiene que funcionar, y P4 cuenta el `404` como hecho. Se quita con un `updateOne` condicionado (`jugadores: jugadorId`) y `matchedCount`: con dos bajas a la vez, una da `204` y la otra `404` |
| 2026-12-28 | Eventos de las operaciones de usuario: `reserva.creada` al crear; `reserva.cancelada` con `motivo: usuario` y `canceladaPor` al cancelar con `PUT`, y con `motivo: eliminada` al borrar con `DELETE`. Se publican **sin hacer esperar** la respuesta. La cancelación con `PUT` guarda `avisoPendiente` y `canceladaPor` en la misma escritura y usa el mismo reintento del job que las de lluvia y pista eliminada; el `DELETE` solo tiene los 3 intentos del publicador, porque la reserva ya no existe. `canceladaPor` no sale en la API | Esperar a que se publique antes de responder · no reintentar los de usuario | Con RabbitMQ caído, la API no tarda más (lo mismo que Jugadores y Partidos) y ningún aviso de cancelación se pierde. `canceladaPor` lo pidió P1 (#119) |
| 2026-12-09 | `GET /reservas/ocupacion?clubId=&desde=&hasta=` → `[{ pistaId, inicio, fin, tuya }]` para pintar las horas ocupadas | Listar las reservas de la pista con `GET /reservas?pistaId=` | El listado solo enseña las reservas propias; así no se exponen los jugadores de otras reservas. Solo lo usa nuestro frontend |
| 2026-12-09 | `precio` es **informativo**: lo calcula el servidor (`precioHora` de la pista × duración) y se paga en el club. No hay cobro online | Pasarela de pago | Los clientes de pago son los clubes (pricing.md); los jugadores usan la app gratis |
| 2026-12-10 | En el frontend se reserva **por horas completas**: inicios de hora en hora desde la apertura del club y duración de 1 o 2 h (1 h por defecto). Las horas salen del `horario` del club y las ya pasadas no se muestran | Partidos de 90 min fijos (mockup) · inicios cada 30 min | Con horas completas no quedan medias horas sueltas entre reservas. El backend no lo impone (acepta hasta 180 min) para no limitar a P4 |
| 2026-12-28 | Previsión de lluvia con OpenWeather: [cliente](../../services/reservas/src/clients/openWeather.js) con caché, rate limit y circuit breaker, y `vaALlover({ geo, inicio, fin })` en [lluvia.js](../../services/reservas/src/services/lluvia.js), que aplica el 70 %. Sin clave, sin respuesta o fuera de la previsión devuelve `false`. `OPENWEATHER_API_KEY` es opcional. Detalle en [APIS-EXTERNAS.md](APIS-EXTERNAS.md) | One Call 3.0 · clave obligatoria al arrancar | El plan gratuito de la previsión de 5 días cubre nuestro uso y OpenWeather va a retirar One Call 3.0. Sin datos no se cancela nada (customer agreement §7), y un fallo del tiempo no debe impedir reservar |
| 2026-12-28 | **Job de lluvia** ([jobs/lluvia.js](../../services/reservas/src/jobs/lluvia.js)), cada hora en punto (`LLUVIA_CRON`). Mira las reservas confirmadas de las próximas 24 h y consulta, por este orden, la pista, el plan del club y el tiempo. Si Clubes, SPACE u OpenWeather fallan, esa reserva no se cancela y se vuelve a mirar en la pasada siguiente. Solo arranca con `OPENWEATHER_API_KEY` y `RABBITMQ_URL` | Consultar primero el tiempo de todas | Así se gastan menos peticiones a OpenWeather. Sin broker se cancelaría sin avisar a nadie |
| 2026-12-28 | Al cancelar por lluvia o por pista eliminada, el aviso se guarda en la propia reserva (`avisoPendiente`, que no sale en la API) y se quita cuando el broker confirma `reserva.cancelada`. El job reintenta los que queden ([cancelaciones.js](../../services/reservas/src/services/cancelaciones.js)) | Solo los 3 intentos del publicador · colección outbox | Si RabbitMQ está caído, los jugadores no se quedan sin saber que su reserva se ha cancelado. En un caso raro el aviso puede llegar dos veces |
| 2026-12-28 | `PistaMV` se rellena con `pista.*` y, si falta una pista, se pide a Clubes. Se ignoran los eventos anteriores a lo guardado y la pista eliminada **se marca**, no se borra ([pistasMV.js](../../services/reservas/src/services/pistasMV.js)) | Borrarla | Un `pista.actualizada` que llegara tarde la recuperaría |
| 2026-12-28 | `/health` no tiene en cuenta RabbitMQ, igual que Jugadores y Partidos | Responder `503` sin broker (comunicacion.md §9) | La API funciona sin broker, y un `503` haría que se reiniciara el contenedor sin motivo |
| 2026-12-30 | Métricas ([metrics.js](../../services/reservas/src/middlewares/metrics.js)): los errores llevan la ruta completa, igual que los aciertos (un `401`, solo `/api/v1/reservas`), y las series conocidas se crean a 0 al arrancar | Dejar la etiqueta que da Express | Express quita el prefijo al salir con un error: un panel que filtre por `/api/.*` no vería ninguno. Una serie que nace en 1 no cuenta en `increase()` |
| 2026-12-30 | `circuito_estado{dependencia}` para OpenWeather, Clubes y SPACE, con el nombre y los valores de Clubes (sustituye a `openweather_circuito_estado`). Del [job de lluvia](../../services/reservas/src/jobs/lluvia.js), `lluvia_job_ultima_pasada_timestamp_seconds` y `lluvia_reservas_revisadas_total{resultado}` | Una métrica por dependencia | Una sola consulta pinta los tres circuitos. La hora de la última pasada permite ver si el job se ha parado |
| 2026-12-30 | Panel propio de Grafana (avanzada j) en [`infra/monitoring/grafana/dashboards/reservas.json`](../../infra/monitoring/grafana/dashboards/reservas.json): API (sin `/health` ni `/metrics`), reservas, job de lluvia, circuit breakers y eventos. Las reservas creadas se cuentan por su evento `reserva.creada`, publicado o fallido | Panel solo HTTP · contarlas por los `POST` con `201` | Que se vean funcionando las otras avanzadas: (b) eventos `pista.*`, (d) consultas a OpenWeather y (g) circuitos. La serie del `201` no nace a 0, así que `increase()` se dejaría la primera reserva |
| 2026-12-30 | El [entorno de mocks](../../services/reservas/docker-compose.mock.yml) incluye con `include:` el RabbitMQ de [infra/rabbitmq/](../../infra/rabbitmq/README.md), y su [nginx](../../services/reservas/dev/mocks/gateway/nginx.conf) resuelve los nombres con el DNS de Docker en cada petición (caché de 5 s) | La imagen oficial de RabbitMQ · reiniciar el nginx a mano | La imagen oficial no tiene el exchange `padelcloud.events` y todos los eventos fallaban. nginx se quedaba con la IP del arranque y daba `502` al recrear Reservas o los mocks |
| 2026-12-30 | Al crear, la pista sale de `PistaMV` (o de Clubes si falta, con circuit breaker): `404` si no existe, está eliminada o es de otro club; `503` (`dependency: clubes`) si Clubes no responde. El `precio` lo calcula el servidor (`precioHora` × horas, a céntimos) y la reserva tiene que caber en una franja del `horario` del club, en hora de España (si no, `400` en `inicio`). En el `PUT` solo se mira la pista si cambia la hora: abrir, cerrar o cancelar no dependen de Clubes | Validar solo el formato del `clubId` · comprobar el horario solo en el frontend | El plan que se aplica es el del club **de la pista** (CLAUDE.md §7), así que el `clubId` del cuerpo no vale sin comprobarlo. Una pista sin `horario` (eventos antiguos) no limita |
| 2026-12-30 | Plan del club de la pista en SPACE ([cliente](../../services/reservas/src/clients/space.js)): la **antelación** (`antelacionDias`, del pricing token con caché de 60 s) la comprueba un middleware genérico, [`limiteDelPlan`](../../services/reservas/src/middlewares/plan.js), al crear y al cambiar la hora; **`reservasMes`** se consume (`reservasOnline`) en el servicio como **último paso antes de guardar**, con [`conConsumo`](../../services/reservas/src/services/plan.js), que revierte el consumo (`revert` + `consumptionId`) si falla el guardado. `403 PLAN_LIMIT_EXCEEDED` si no cabe; `503` (`dependency: space`) si SPACE no responde | Consumir antes de validar y revertir en cada 400/409 · un middleware también para el consumo | Así no se gasta cupo en peticiones que acaban en 400 o 409 (una reserva que choca y además supera el cupo da 409). El consumo necesita deshacerse si falla lo que viene después, y eso solo lo sabe el servicio. Si el `revert` también falla queda en el log y en `space_consumos_revertidos_total{resultado="error"}` (SPACE deja revertir 24 h). Cancelar no devuelve el cupo (infra/pricing §4). Abrir, cerrar o cancelar no llaman a SPACE |
| 2026-12-30 | `GET /reservas/condiciones?clubId=` → `{ clubId, antelacionDias, cancelacionLluvia }`, leído de SPACE (`404` si SPACE no conoce el club, `503` si no responde). La pantalla de Reservar pista lo usa para los días que se pueden elegir y el aviso de lluvia, en vez de la tabla fija de `frontend/src/plan/plans.js`. La antelación cuenta **días de calendario en hora de España** (con 3 días: de hoy al día 3, a cualquier hora) | Que el frontend use la tabla de planes · contar 3 × 24 h exactas | Lo que permite el plan lo dice SPACE, no el frontend: un cambio de límites o de plan se ve sin desplegar la pantalla. Contar horas no coincidía con los días que enseña la pantalla y daba `403` el último día |

## 3. Desarrollo final

Qué se ha implementado al final (endpoints, modelos, eventos, características avanzadas), con enlaces al código.

**Métricas y panel, avanzada (j)**: métricas HTTP, `GET /metrics` y estado de los circuitos en [middlewares/metrics.js](../../services/reservas/src/middlewares/metrics.js). Las de negocio salen de las [cancelaciones](../../services/reservas/src/services/cancelaciones.js), el [job de lluvia](../../services/reservas/src/jobs/lluvia.js), el [cliente de OpenWeather](../../services/reservas/src/clients/openWeather.js) y los eventos [publicados](../../services/reservas/src/events/publisher.js) y [consumidos](../../services/reservas/src/events/consumer.js). Panel propio en [reservas.json](../../infra/monitoring/grafana/dashboards/reservas.json). Tests: [unit/metrics.test.js](../../services/reservas/tests/unit/metrics.test.js), [component/technical.test.js](../../services/reservas/tests/component/technical.test.js) y [component/lluvia.job.test.js](../../services/reservas/tests/component/lluvia.job.test.js).

![Panel de Grafana de Reservas](img/grafana-reservas.png)

La captura es del entorno de mocks con actividad de prueba y el job de lluvia cada minuto (`LLUVIA_CRON`). Para verlo en local, desde `services/reservas/`:

```bash
docker compose -f docker-compose.mock.yml -f ../../infra/monitoring/docker-compose.yml --profile front up -d --build
```

Se abre en http://localhost:3001 (admin / admin), en **Dashboards → PadelCloud → Reservas (P3)**. Con el compose global también sale.

## 4. Cambios en contratos compartidos

Cambios que afectan a otras parejas (API, eventos, pricing): qué cambia, con quién se acordó y cuándo. Recuerda actualizar también CLAUDE.md.

### Jugadores de una reserva y partidos abiertos · acordado con P4 el 11 dic 2026

Un partido se abre desde una reserva que ya existe, y quien se une al partido entra también en la reserva. Así le llegan los emails de cancelación y de lluvia. **Pendiente de implementar** en Reservas.

**Campo `abierta`** (booleano, `false` por defecto): si es `true`, un jugador puede unirse por su cuenta.
- Lo cambian el creador y el `admin_club` del club, con `PUT /reservas/{id}`. Cerrarla no echa a los que ya están.
- En el `PUT` es **obligatorio**: si falta, `400`. Así nadie cierra un partido sin querer.

**El `PUT` ignora `jugadores`**: la lista solo cambia con las rutas de abajo.

**`POST /reservas/{id}/jugadores`** con `{ "jugadorId": "..." }` → `201`
- El **creador** añade a otros jugadores, esté o no abierta.
- Un jugador se añade **a sí mismo** si la reserva está abierta y la petición trae su JWT y la cabecera `x-internal-key`. La clave la manda Partidos, que antes comprueba el nivel; Reservas no lo mira.

| Error | Cuándo |
|---|---|
| `400` | `jugadorId` no válido |
| `403` | No está abierta, falta la clave o no es correcta, o se intenta añadir a otro sin ser el creador |
| `404` | La reserva no existe |
| `409 CONFLICT` | Está llena (4 jugadores), ya está dentro o tiene otra reserva confirmada a esa hora |
| `409 INVALID_STATE` | Está cancelada o ya ha empezado |

**`DELETE /reservas/{id}/jugadores/{jugadorId}`** → `204`, sin `x-internal-key`
- Cada jugador puede quitarse a sí mismo. El creador y el `admin_club` del club pueden quitar a otros; el resto, `403`.
- El creador no puede salirse de su propia reserva: `409 CONFLICT`. Si no va a jugar, la cancela.
- `404` si no existe la reserva o el jugador no está en ella.

**Cancelar** (`PUT` con `estado: cancelada`): `409 INVALID_STATE` si ya estaba cancelada **o ya ha empezado**; `404` si no existe.

**`INTERNAL_KEY`**: variable de entorno con la clave, en Reservas y en Partidos. En el `.env.example` va un valor de desarrollo; el de producción, distinto, solo en Kubero. No se escribe en los logs.

### `canceladaPor` en `reserva.cancelada` · pedido por P1 (#119), 28 dic 2026

Con `motivo: usuario`, `data` lleva además `canceladaPor`: el id de quien canceló con `PUT` (el creador o el `admin_club` del club), para que Jugadores no le mande el email a él mismo. Es **opcional** y solo añade un campo, así que no sube `version`; con los demás motivos no va. Falta apuntarlo en comunicacion.md §8 (lo hace P1 en la #119).
