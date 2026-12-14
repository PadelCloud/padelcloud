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
| 2026-12-10 | Nuevo campo `organizadorId` en `Partido`: el jugador que lo crea (`sub` del JWT). Solo el organizador o el `admin_club` del club del partido pueden cambiar su estado; cualquier otro → 403 `FORBIDDEN` | Que cualquier jugador del partido pueda cancelarlo | Son las mismas personas que pueden modificar la reserva en Reservas (docs/reservas §2): la reserva la crea Partidos con el JWT del organizador |

### Estados de un partido

| Estado | Qué significa | Se llega desde | Quién lo pone |
|---|---|---|---|
| `abierto` | Faltan jugadores | Al crearlo · `completo`, si alguien se sale (`DELETE /partidos/{id}/jugadores/{jugadorId}`) | Partidos |
| `completo` | Ya hay 4 jugadores | `abierto` | Partidos, al unirse el cuarto |
| `jugado` | Ya tiene resultado. **Final** | Solo `completo` | Organizador o admin del club, con `PUT` |
| `aplazado` | Se cayó la reserva por algo externo (lluvia, pista eliminada) | `abierto`, `completo` | El evento `reserva.cancelada` |
| `cancelado` | El organizador decide no jugarlo. **Final** | `abierto`, `completo`, `aplazado` | Organizador o admin del club, con `PUT` y `estado: cancelado` |

**Reglas del `PUT`:**
- **Idempotente:** repetir el mismo `PUT` (otra vez `cancelado`, o el mismo resultado en un partido `jugado`) devuelve **200 sin efectos**: no se vuelve a cancelar la reserva ni se recalcula el ELO.
- **409 `INVALID_STATE`** solo si el `PUT` intenta **cambiar** algo de un partido `jugado` o `cancelado`, o pide una transición que no está en la tabla (por ejemplo, resultado en un partido `abierto`).

**Al cancelar:**
1. **Primero se cancela la reserva** en Reservas, con circuit breaker. `PUT /reservas/{id}` reemplaza la reserva entera, así que se envía su representación completa con `estado: cancelada`, no solo `{ estado }`.
2. Si Reservas responde 2xx, 404 (la reserva ya no existe) o 409 (la reserva ya estaba cancelada, por ejemplo por lluvia y el evento aún no ha llegado), el partido pasa a `cancelado`.
3. Si Reservas falla (5xx, timeout o circuit breaker abierto) → **503 `SERVICE_UNAVAILABLE`** y el partido **no cambia**. Así nunca queda un partido `cancelado` con la pista ocupada.
4. Un partido `aplazado` se cancela sin llamar a Reservas, porque su reserva ya está cancelada.

**Otros casos:**
- Si llega `reserva.cancelada` de un partido ya `cancelado`, se ignora: no pasa a `aplazado`.
- `DELETE /partidos/{id}` **borra** el partido (no es cancelar). Solo el organizador o el admin del club; el resto → 403. Primero borra su reserva con `DELETE /reservas/{id}`, como la compensación de la saga (404 cuenta como hecho), y así la pista no se queda ocupada. Si Reservas falla → 503 y el partido **no** se borra.
- **Pendiente (T12):** cómo se reprograma un partido `aplazado`.

## 3. Desarrollo final

Qué se ha implementado al final (endpoints, modelos, eventos, características avanzadas), con enlaces al código.

### Modelo `Partido`

- [`src/models/partido.js`](../../services/partidos/src/models/partido.js): `reservaId` (único: una reserva, un partido), `clubId`, `organizadorId`, `torneoId?`, `jugadores` (máx. 4, sin repetidos), `nivelObjetivo?` (1–7), `estado` y `resultado` (sets `{ pareja1, pareja2 }`, máx. 3). Reglas entre campos: `abierto` tiene menos de 4 jugadores, `completo` y `jugado` tienen 4, y solo un partido `jugado` tiene `resultado` (y lo necesita), con una [pareja ganadora](#resultado-y-pareja-ganadora). Fechas `creadoEn`/`actualizadoEn` y `id` en el JSON (comunicacion.md §3).
- **Parejas:** las define el orden de `jugadores`: `jugadores[0]` y `[1]` son la `pareja1`, y `jugadores[2]` y `[3]` la `pareja2`. Es el mismo orden que `parejas` en `POST /elo` (comunicacion.md §7.4), así que quien guarde un partido (también la saga de torneos) tiene que respetarlo.
- [`src/models/partidoEstados.js`](../../services/partidos/src/models/partidoEstados.js): transiciones de [Estados de un partido](#estados-de-un-partido). Las comprueba el servicio antes de guardar (409 `INVALID_STATE`).
- [`src/models/partidoResultado.js`](../../services/partidos/src/models/partidoResultado.js): reglas de [Resultado y pareja ganadora](#resultado-y-pareja-ganadora). `ganadora(sets)` devuelve `0`, `1` o `null`, con los valores de `ganadora` de `POST /elo` (comunicacion.md §7.4). La usa la validación y la usará T12 al llamar a la Lambda.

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

## 4. Cambios en contratos compartidos

Cambios que afectan a otras parejas (API, eventos, pricing): qué cambia, con quién se acordó y cuándo. Recuerda actualizar también CLAUDE.md.

- **2026-12-10 · Al cancelar un partido, Partidos cancela su reserva** (afecta a P3, Reservas). Usa `PUT /reservas/{id}`, que Reservas ya tiene; lo nuevo es que lo llame Partidos (no está en comunicacion.md §7). Como consecuencia, Reservas publica `reserva.cancelada` y Jugadores avisa por email a los jugadores **de la reserva**. **Pendiente:** confirmarlo con P3 y añadir `cancelado` y `organizadorId` al modelo `Partido` del CLAUDE.md raíz.
- **2026-12-10 · Los que se unen a un partido no están en su reserva** (afecta a P3, y a P1 por los emails). Jugadores avisa a los `jugadores` que vienen en `reserva.cancelada`, pero quien se une con `POST /partidos/{id}/jugadores` no está en la reserva, y en Reservas solo el creador puede añadir jugadores (docs/reservas §2): si Partidos lo intenta con el JWT del que se une, recibe 403. Así, ni la cancelación ni el **aviso por lluvia** les llegarían. **Pendiente:** acordar con P3 cómo entra en la reserva el que se une (por ejemplo, que Reservas acepte el alta cuando la pide Partidos). Dependencia de T13.
