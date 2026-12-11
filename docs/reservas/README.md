# Reservas · decisiones de diseño

> **Pareja dueña:** P3 · Alberto Valenzuela Muñoz y Juan Rodríguez Salvador
>
> Esta carpeta la mantiene solo la pareja dueña. Lo que se decida aquí **prevalece** sobre la propuesta inicial de [CLAUDE.md](../../CLAUDE.md#p3--reservas).

## 1. Propuesta inicial

Punto de partida: [CLAUDE.md](../../CLAUDE.md#p3--reservas). Resume aquí lo que se acepta tal cual y lo que se quiere cambiar.

## 2. Decisiones tomadas

| Fecha | Decisión | Alternativas consideradas | Motivo |
|---|---|---|---|
| | | | |

## 3. Desarrollo final

Qué se ha implementado al final (endpoints, modelos, eventos, características avanzadas), con enlaces al código.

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
