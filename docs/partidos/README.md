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
| 2026-12-10 | **Nuevo estado `cancelado`** para el partido. Estados: `abierto`, `completo`, `jugado`, `aplazado` y `cancelado`. **Cómo se cancela:** el organizador hace `PUT /partidos/{id}` con `estado: cancelado`; Partidos cancela también la reserva (`PUT /reservas/{reservaId}` con `estado: cancelada`). **Estados finales:** un partido `jugado` o `cancelado` ya no se puede cambiar (409 `INVALID_STATE`) | Cancelar con `DELETE` · usar `aplazado` también para esto | **Cancelar no es borrar** (comunicacion.md §2): el partido se sigue pudiendo consultar. `DELETE` sigue existiendo, pero para borrarlo. **`cancelado` ≠ `aplazado`:** `cancelado` lo decide el organizador y es definitivo; `aplazado` pasa cuando la reserva se cae por algo externo (lluvia, pista eliminada) y el partido se puede reprogramar. Si llega `reserva.cancelada` de un partido ya `cancelado`, se ignora |

## 3. Desarrollo final

Qué se ha implementado al final (endpoints, modelos, eventos, características avanzadas), con enlaces al código.

## 4. Cambios en contratos compartidos

Cambios que afectan a otras parejas (API, eventos, pricing): qué cambia, con quién se acordó y cuándo. Recuerda actualizar también CLAUDE.md.

- **2026-12-10 · Al cancelar un partido, Partidos cancela su reserva** (afecta a P3, Reservas). Usa `PUT /reservas/{id}`, que Reservas ya tiene; lo nuevo es que lo llame Partidos (no está en comunicacion.md §7). Como consecuencia, Reservas publica `reserva.cancelada` y Jugadores avisa por email a los demás jugadores. **Pendiente:** confirmarlo con P3 y añadir `cancelado` al modelo `Partido` del CLAUDE.md raíz.
