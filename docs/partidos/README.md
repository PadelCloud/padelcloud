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
| 2026-12-10 | Estado `cancelado` del `Partido`, además de `abierto`, `completo`, `jugado` y `aplazado`. Lo pone el organizador con `PUT /partidos/{id}` y `estado: cancelado`. Partidos libera la reserva con `PUT /reservas/{reservaId}` y `estado: cancelada` (el mismo endpoint público de Reservas, con el JWT del usuario y el circuit breaker del cliente). `jugado` y `cancelado` son finales: cualquier cambio posterior → 409 `INVALID_STATE` | Cancelar con `DELETE /partidos/{id}` · reutilizar `aplazado` | Cancelar no es borrar (comunicacion.md §2): el partido sigue existiendo y se puede consultar. `aplazado` significa que la reserva cayó por una causa externa (lluvia, pista eliminada) y el partido se puede volver a programar; `cancelado` es una decisión del organizador y no vuelve. Si después llega `reserva.cancelada` de un partido `cancelado`, se ignora (no pasa a `aplazado`). `DELETE` sigue borrando el partido |

## 3. Desarrollo final

Qué se ha implementado al final (endpoints, modelos, eventos, características avanzadas), con enlaces al código.

## 4. Cambios en contratos compartidos

Cambios que afectan a otras parejas (API, eventos, pricing): qué cambia, con quién se acordó y cuándo. Recuerda actualizar también CLAUDE.md.

- **2026-12-10 · Partidos llama a `PUT /reservas/{id}` al cancelar un partido** (afecta a P3). Es un endpoint que Reservas ya expone; lo nuevo es que Partidos lo llame (no está en comunicacion.md §7). Reservas publicará `reserva.cancelada` con `motivo: usuario`, así que Jugadores avisará por email a los demás jugadores. **Pendiente de confirmar con P3** y de añadir el estado `cancelado` al modelo `Partido` del CLAUDE.md raíz.
