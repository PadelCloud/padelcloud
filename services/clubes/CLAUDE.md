# Clubes/Pistas + Pricing · P2 (Ángel Manuel Ferrer @angelmanuelferrer · Miguel Regidor @mregidorgarcia)

> Contexto propio de P2. Se suma al `CLAUDE.md` de la raíz (no lo repite). Orden de prioridad: `docs/clubes/` > `docs/entregas/01-diseno/` > `CLAUDE.md` raíz.
> Solo se carga al trabajar en las carpetas de P2: no afecta al resto de parejas.

Decisiones de P2 (se cargan siempre):
@../../docs/clubes/README.md

Antes de tocar la API, los eventos o el plan, lee de `docs/entregas/01-diseno/`: `comunicacion.md` (§2 verbos, §4 errores, §5 autenticación, §7.3 y §7.6 llamadas que nos afectan, §8 eventos, §10 alta de club) y `pricing.md` (§3 nombres, §5 cambios de plan).

## Reglas que se aplican siempre

1. **Solo se escribe en lo nuestro**: `services/clubes/`, `infra/pricing/`, `docs/clubes/`, `frontend/src/features/clubes/` y `.github/workflows/clubes.yml`. Es lo que marca `.github/CODEOWNERS`.
2. **Jugadores, Reservas, Partidos, Ranking, el gateway, RabbitMQ y la monitorización no se tocan.** Lo que haga falta de ellos se usa por su contrato desde `src/clients/` y se mockea en los tests.
3. **Lo compartido** (`infra/docker-compose.yml`, workflows comunes, parte común del frontend, `docs/entregas/`, `CLAUDE.md` raíz) solo se toca para añadir lo de P2 y en un PR aparte que revisa su dueño.
4. **Un cambio en un contrato compartido** (`GET /clubes/{clubId}/pistas/{pistaId}` que llama Reservas, eventos `club.*` y `pista.*`, nombres del pricing) no se hace sin avisar: se para, se explica a qué pareja afecta y se apunta en `docs/clubes/README.md` §4.
5. **Stack fijo**: Node.js LTS + Express en JavaScript, MongoDB con Mongoose, Jest + supertest. Una dependencia nueva se justifica antes de instalarla.
6. **Ramas** desde `dev` con el formato `clubes/<feat|fix|docs|test|chore>/<descripcion>`; PR a `dev`, nunca push directo. **Commits** en Conventional Commits con scope (`feat(clubes): …`, `feat(pricing): …`) y con la autoría de quien hace el trabajo: se evalúa la contribución individual. **No se reescriben commits ya subidos** (`--amend`, `rebase`, `push --force`) ni se cambia su autor: los arreglos van en commits nuevos. **Única excepción:** rebasar la rama sobre `dev` antes de fusionarla, para que el historial de `dev` quede lineal. Antes de hacerlo se pregunta a quien lleva la rama cómo quiere fusionar la PR, y el push se hace con `--force-with-lease`, nunca con `--force` a secas.
7. **TDD siempre**: no se escribe funcionalidad sin un test previo que falle. Ciclo rojo → verde → refactor (detalle en `/clubes-alcance` §7). Una tarea no está terminada hasta que las comprobaciones de `/clubes-clean` §8 (scripts del `package.json` de cada carpeta tocada e imagen Docker si la carpeta tiene `Dockerfile`) están en verde.

## Skills de P2

- `/clubes-alcance`: límites de carpetas, stack, estructura y convenciones al detalle. Leerla antes de empezar una tarea de código.
- `/clubes-clean`: revisión independiente antes de abrir o actualizar un PR. La hace un subagente nuevo, sin la conversación en la que se escribió el código, y devuelve solo un informe. Los arreglos los aplica el agente principal (el `fix` con su test antes, como siempre) y después vuelve a ejecutar las comprobaciones. Si el informe deja algo pendiente de decisión, se pregunta antes de tocarlo.

## Reparto interno

Dos carriles para no bloquearnos: **A · Miguel** (esqueleto, JWT, publicador, clubes, geocoding, listado, eventos `club.*`, métricas, Docker y CI) y **B · Ángel** (pricing, mock y cliente de SPACE, pistas y eventos `pista.*`, suscripción, fotos con S3). Las tareas y sus dependencias están en las issues A1–A12 y B1–B11 del [tablero](https://github.com/orgs/PadelCloud/projects/1). Los ficheros que tocan los dos (`app.js`, índice de rutas, `openapi.yaml`) se editan añadiendo solo las líneas propias.

## Comandos (desde `services/clubes/`)

`npm run dev` · `npm test` · `npm run test:component` · `npm run test:outofprocess` · `npm run test:space-real` (el cliente de SPACE contra el real, con `infra/pricing/.env`) · `npm run lint` · `docker compose up --build`

Un solo fichero: `npx jest tests/component/clubes.test.js` · Un solo test: `npx jest -t "nombre del test"`
