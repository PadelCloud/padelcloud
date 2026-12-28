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
| 2026-12-09 | `GET /reservas/ocupacion?clubId=&desde=&hasta=` → `[{ pistaId, inicio, fin, tuya }]` para pintar las horas ocupadas | Listar las reservas de la pista con `GET /reservas?pistaId=` | El listado solo enseña las reservas propias; así no se exponen los jugadores de otras reservas. Solo lo usa nuestro frontend |
| 2026-12-09 | `precio` es **informativo**: lo calcula el servidor (`precioHora` de la pista × duración) y se paga en el club. No hay cobro online | Pasarela de pago | Los clientes de pago son los clubes (pricing.md); los jugadores usan la app gratis |
| 2026-12-10 | En el frontend se reserva **por horas completas**: inicios de hora en hora desde la apertura del club y duración de 1 o 2 h (1 h por defecto). Las horas salen del `horario` del club y las ya pasadas no se muestran | Partidos de 90 min fijos (mockup) · inicios cada 30 min | Con horas completas no quedan medias horas sueltas entre reservas. El backend no lo impone (acepta hasta 180 min) para no limitar a P4 |

## 3. Desarrollo final

Qué se ha implementado al final (endpoints, modelos, eventos, características avanzadas), con enlaces al código.

## 4. Cambios en contratos compartidos

Cambios que afectan a otras parejas (API, eventos, pricing): qué cambia, con quién se acordó y cuándo. Recuerda actualizar también CLAUDE.md.
