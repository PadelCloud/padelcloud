# Partidos/Torneos + Ranking · P4 (Jesús Villalba @jesvii · Juan Ramírez @Juanramire)

> Contexto propio de P4. Se suma al `CLAUDE.md` de la raíz (no lo repite). Orden de prioridad: `docs/partidos/` y `docs/ranking/` > `docs/entregas/01-diseno/` > `CLAUDE.md` raíz.
> Objetivo: **nivel 9 asegurado, 10 con margen** → 6 avanzadas de microservicio entre Partidos y Ranking + la saga como avanzada de aplicación.

Decisiones de P4 (se cargan siempre):
@../../docs/partidos/README.md
@../../docs/ranking/README.md

Antes de tocar la API o los eventos, lee `docs/entregas/01-diseno/comunicacion.md` (§2 semántica de verbos, §4 errores, §7.1, §7.2, §7.4 y §7.5 llamadas de P4, §8 eventos, §10 flujos de torneo y resultado). No se importa aquí porque ocupa 24 KB de contexto.

## Alcance

- Solo se escribe en: `services/partidos/`, `services/ranking/`, `infra/monitoring/`, `docs/partidos/`, `docs/ranking/`, `frontend/src/features/partidos/`, `.github/workflows/partidos.yml` y `ranking.yml`.
- Reservas, Jugadores, Clubes y SPACE **no se tocan**: se usan por su contrato desde `src/clients/` y se mockean en los tests.
- Lo compartido (`infra/docker-compose.yml`, workflows comunes, parte común del frontend) solo se toca para añadir lo de P4, en un PR aparte.

## Recursos y reglas REST (una semántica incorrecta limita la nota a 4)

| Recurso | Notas |
|---|---|
| `/api/v1/partidos` | `POST` 201 + `Location` · `PUT` **reemplaza el partido entero** (el cliente envía la representación completa, también al registrar el resultado) · `DELETE` 204 · `GET` nunca modifica |
| `/api/v1/torneos` | `POST` arranca la saga y responde 201 con el estado final (`confirmado` o `rechazado`) |
| `/api/v1/ranking` | Lo sirve la Lambda. `?club=` → 403 si el club no tiene `rankingClub` |

- **Unirse a un partido:** `POST /partidos/{id}/jugadores` (201). **Salir:** `DELETE /partidos/{id}/jugadores/{jugadorId}` (204). Nada de verbos en la URL (`/unirse` está prohibido). Detalles en `docs/partidos/README.md` §2.
- **Cancelar un partido no es borrarlo:** `PUT /partidos/{id}` con `estado: cancelado`, solo el organizador o el admin del club. Primero se cancela la reserva; si Reservas falla, 503 y el partido no cambia. El estado `aplazado` solo lo pone el evento `reserva.cancelada` (lluvia, etc.). Detalles en `docs/partidos/README.md` §2.
- `PUT` debe ser **idempotente**: repetir el mismo `PUT` devuelve 200 sin efectos (no recalcula el ELO ni vuelve a cancelar la reserva); 409 solo si intenta cambiar un partido `jugado` o `cancelado`. Solo se llama a Ranking y se publican `partido.jugado`/`elo.actualizado` cuando el estado **pasa** a `jugado`.
- Errores con el formato y los códigos de comunicacion.md §4.

## Arquitectura interna (responsabilidad única)

`routes/v1` → `controllers` (solo HTTP) → `services` (lógica, sin Express) → `models` (Mongoose con validación). Clientes en `src/clients/`: `reservas.js` y `ranking.js` con `opossum` y timeout; `space.js` propio. Eventos en `src/events/`. La saga va en su propio `services/torneoSaga.js`, no en el controlador.

- Funciones cortas; nada de lógica duplicada entre partidos y torneos.
- Plan del **club** del partido (`clubId` que devuelve Reservas), nunca del jugador: `torneos`, `torneosMes`, `matchmaking`, `rankingClub` (nombres exactos en `infra/pricing/`).

## Avanzadas previstas (qué cuenta y dónde se ve)

(a) rutas en `frontend/src/features/partidos/` · (b) `JugadorMV` alimentada por `jugador.*` y `elo.actualizado` · (f) JWT RS256 validado con `JWT_PUBLIC_KEY` · (g) circuit breaker hacia Reservas y Ranking · (h) Ranking en Lambda · (i) feature toggle **de rendimiento** (no el del plan) que apaga matchmaking/recálculo si la Lambda va lenta · (j) `/metrics` + **panel propio** de Grafana.
Cada una debe acabar enlazada al código en `docs/partidos/ENTREGA.md`.

## Tests

- Mínimo **30 de componente** (asumimos por microservicio), positivos y negativos, en `tests/component/` (in-process, `mongodb-memory-server`, clientes mockeados) y `tests/outofprocess/` contra el contenedor.
- Casos obligatorios de la saga: todas las reservas OK → `confirmado`; falla una → `DELETE` de las creadas y `rechazado`; Reservas caído → `503`.
- Antes de dar algo por terminado: `npm test` y `npm run lint` en `services/partidos/` y `docker build -f services/partidos/Dockerfile .` desde la raíz.

## Despliegue

Kubero (docs/infra/README.md): Dockerfile con la raíz del repo como contexto (`COPY services/partidos/…`, nunca `COPY . .`), variables en la app de Kubero, nunca en el repo. La Lambda de Ranking se despliega aparte y se protege con `x-api-key`.

## Git

Ramas `partidos/feat/<desc>` o `ranking/feat/<desc>` desde `dev`, PR a `dev` revisado por la otra persona de la pareja. Commits Conventional con scope: `feat(partidos): …`, `test(ranking): …`. Nunca push directo a `dev` ni a `main`.
