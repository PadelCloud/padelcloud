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
| 2026-12-11 | **Unirse entra también en la reserva**: Reservas añade a la reserva el campo `abierta` y Partidos une al jugador en Reservas con **su** JWT (ver [Unirse y salir](#unirse-y-salir)) | Que Reservas acepte el alta con una cabecera secreta de Partidos | Así a quien se une le llegan los emails de cancelación y de lluvia. Es la opción que eligió P3 el 11 dic |
| 2026-12-11 | Los partidos de torneo se reservan **por horas completas** (1 o 2 h, empezando a en punto), igual que en la pantalla de Reservas | Duraciones libres | Lo preguntó P3 el 11 dic; así las reservas de la saga son iguales que las demás |

### Abrir un partido

1. El organizador elige una de **sus** reservas y el nivel que busca: `POST /partidos { reservaId, nivelObjetivo }`.
2. Partidos hace `GET /reservas/{reservaId}` con el JWT del organizador: la reserva tiene que ser suya, estar `confirmada` y no haber empezado. Toma el `clubId` de ahí.
3. Comprueba en SPACE si el club tiene `matchmaking`, si se pide un nivel.
4. Abre la reserva: `PUT /reservas/{reservaId}` con la reserva completa y `abierta: true`.
5. Guarda el partido (`abierto`, `organizadorId`, `jugadores` = los de la reserva) y responde 201 + `Location`.

- Si Reservas falla (5xx, timeout o circuit breaker abierto) → 503 y no se crea el partido. Los 403, 404 y 409 de Reservas se devuelven tal cual (comunicacion.md §7).
- Si falla al guardar el partido, se vuelve a cerrar la reserva (`PUT` con `abierta: false`).
- Una reserva solo puede tener un partido: si ya lo tiene → 409 `CONFLICT`.

### Unirse y salir

**Unirse** (`POST /partidos/{id}/jugadores`):
1. Partidos comprueba lo suyo: partido `abierto`, nivel dentro del rango y que no sea `admin_club` (403 si no). **Reservas no mira el nivel.**
2. **Primero se une en Reservas**: `POST /reservas/{reservaId}/jugadores { jugadorId }` con el JWT del que se une.
3. Si va bien, se guarda en el partido (pasa a `completo` con el cuarto jugador) y responde 201.
4. Si falla al guardar en el partido, se deshace con `DELETE /reservas/{reservaId}/jugadores/{jugadorId}`.

Errores de Reservas al unirse (se devuelven tal cual): 403 si la reserva no está abierta · 409 `CONFLICT` si está llena, ya está dentro o tiene otra reserva a esa hora · 409 `INVALID_STATE` si está cancelada o ya ha empezado · 404 si no existe. Si Reservas falla → 503.

**Salir** (`DELETE /partidos/{id}/jugadores/{jugadorId}`): primero `DELETE /reservas/{reservaId}/jugadores/{jugadorId}` con el JWT del que se sale (404 cuenta como hecho), y después se quita del partido (un `completo` vuelve a `abierto`).

**Siempre que Partidos haga `PUT /reservas/{id}`**, manda la reserva completa **con `abierta`**: si falta, Reservas la deja en `false` y nadie más podría unirse.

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
2. Si Reservas responde 2xx o 404 (la reserva ya no existe), el partido pasa a `cancelado`.
3. Si responde **409 `INVALID_STATE`**, puede ser por dos cosas, así que se hace `GET /reservas/{id}`:
   - la reserva **ya estaba cancelada** (por ejemplo por lluvia y el evento aún no ha llegado) → el partido pasa a `cancelado`;
   - la reserva **ya ha empezado** (sigue `confirmada`) → se devuelve el 409 y el partido **no cambia**.
4. Si Reservas falla (5xx, timeout o circuit breaker abierto) → **503 `SERVICE_UNAVAILABLE`** y el partido **no cambia**. Así nunca queda un partido `cancelado` con la pista ocupada.
5. Un partido `aplazado` se cancela sin llamar a Reservas, porque su reserva ya está cancelada.

**Otros casos:**
- Si llega `reserva.cancelada` de un partido ya `cancelado`, se ignora: no pasa a `aplazado`.
- `DELETE /partidos/{id}` **borra** el partido (no es cancelar). Solo el organizador o el admin del club; el resto → 403. Primero borra su reserva con `DELETE /reservas/{id}`, como la compensación de la saga (404 cuenta como hecho), y así la pista no se queda ocupada. Si Reservas falla → 503 y el partido **no** se borra.
- **Pendiente (T12):** cómo se reprograma un partido `aplazado`.

## 3. Desarrollo final

Qué se ha implementado al final (endpoints, modelos, eventos, características avanzadas), con enlaces al código.

## 4. Cambios en contratos compartidos

Cambios que afectan a otras parejas (API, eventos, pricing): qué cambia, con quién se acordó y cuándo. Recuerda actualizar también CLAUDE.md.

- **2026-12-10 · Al cancelar un partido, Partidos cancela su reserva** (afecta a P3). Usa `PUT /reservas/{id}`, que Reservas ya tiene. Reservas publica `reserva.cancelada` y Jugadores avisa por email a los jugadores de la reserva. **✅ Acordado con P3 el 11 dic**: 404 si la reserva ya no existe y 409 `INVALID_STATE` si ya estaba cancelada **o ya ha empezado** (ver [Al cancelar](#estados-de-un-partido)).
- **2026-12-11 · Abrir un partido desde una reserva** (afecta a P3; cambia comunicacion.md §7.1). `POST /partidos` ya no crea la reserva: recibe el `reservaId` y Partidos la abre con `PUT` y `abierta: true`. Solo la saga de torneos crea reservas con `POST`. **✅ Acordado con P3 el 11 dic.**
- **2026-12-11 · Campo `abierta` en la reserva y alta del que se une** (afecta a P3, y a P1 porque ahora sí les llegan los emails). Reservas añade `abierta` (false por defecto) y deja que un jugador se una a una reserva abierta con su JWT (`POST /reservas/{id}/jugadores`) y se salga (`DELETE`). **✅ Acordado con P3 el 11 dic; lo están implementando ellos.** Dependencia de T13.
- **Pendiente:** añadir `cancelado` y `organizadorId` al modelo `Partido` del CLAUDE.md raíz.
