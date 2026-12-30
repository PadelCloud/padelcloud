# Infraestructura común · decisiones de diseño

> **Pareja dueña:** P1 compose global y CI/CD · P2 pricing · P3 RabbitMQ · P4 monitorización
>
> Esta carpeta la mantiene solo la pareja dueña. Lo que se decida aquí **prevalece** sobre la propuesta inicial de [CLAUDE.md](../../CLAUDE.md#8-estructura-del-monorepo).

## 1. Propuesta inicial

Punto de partida: [CLAUDE.md](../../CLAUDE.md#8-estructura-del-monorepo). Resume aquí lo que se acepta tal cual y lo que se quiere cambiar.

## 2. Decisiones tomadas

| Fecha | Decisión | Alternativas consideradas | Motivo |
|---|---|---|---|
| 2026-12-07 (P1) | El compose global toma las variables de cada servicio de su `.env.example` (`env_file`) y solo sobrescribe lo propio del entorno (URLs internas, `MONGO_URL`) | Copiar las claves en el compose | Una sola copia del par de desarrollo. El compose es solo para local y CI: **producción** se despliega con Kubero, que construye cada servicio con su `Dockerfile` (las imágenes no incluyen `.env*`) y le pasa sus variables: el par JWT de producción y, en el gateway y en Jugadores, `TRUST_PROXY=loopback, uniquelocal` |
| 2026-12-07 (P1) | Cada pareja añade su pieza al compose por PR: RabbitMQ (P3), SPACE (P2), Prometheus y Grafana (P4) y sus servicios | P1 deja contenedores provisionales | Lo asigna [reparto.md](../entregas/01-diseno/reparto.md) a cada pareja |
| 2026-12-07 (P1) | Los workflows `<servicio>.yml` se ejecutan **en todos los PR y pushes** a `dev`/`main`, y `service.yml` salta lint, tests y build si no ha cambiado la carpeta del servicio (ni `.github/workflows/`) | Filtro `paths` en el `on:` | Con `paths`, un check obligatorio de un servicio que el PR no toca se queda «pendiente» para siempre y bloquea el PR. Así el check siempre informa y se puede marcar como obligatorio |
| 2026-12-07 (P1) | ~~El CD no se programa (`deploy.yml`): Kubero despliega con un webhook de GitHub + deploy keys~~ (sustituida el 2026-12-16). Las variables de entorno de cada microservicio se configuran en Kubero | CD desde GitHub Actions | Kubero despliega al recibir el push sin mirar GitHub Actions; la protección de ramas con checks obligatorios garantiza que solo llegue a `main` código en verde |
| 2026-12-16 (P1) | **CD con [`deploy.yml`](../../.github/workflows/deploy.yml)**: se quita el webhook de GitHub y, cuando la CI de **todas** las piezas está en verde para un push a `dev` (fase `stage`) o `main` (fase `production`), el workflow envía a Kubero el mismo aviso de push, firmado con `KUBERO_WEBHOOK_SECRET`. Kubero sigue construyendo desde el Dockerfile con la deploy key | Subir imágenes a GHCR y desplegar la etiqueta por la API (el repo es privado y Kubero no admite credenciales para descargarlas) · llamar a la API de Kubero con un token (caduca a las 10 h) o con usuario y contraseña | Antes Kubero desplegaba en cada push aunque los tests fallaran. El aviso reconstruye **todas** las apps de la rama, así que se espera a la CI de todas. En GitHub solo se guarda el secreto del webhook, sin usuarios de Kubero |
| 2026-12-16 (P1) | **Un único check obligatorio, «CI completa»** ([`ci.yml`](../../.github/workflows/ci.yml)): en cada PR a `dev` o `main` espera a que terminen todos los workflows de CI de ese commit y falla si alguno falla. Es el único check que exige la protección de ramas | Marcar como obligatorio cada workflow (`jugadores`, `gateway`, …) | Con un check por workflow, cada pareja que añada el suyo tendría que pedir a un administrador que cambie la protección, y un workflow que no existe en la rama del PR dejaría el PR esperando para siempre. Corre solo en `pull_request`: en push no está en la lista de `deploy.yml` y podría bloquear el CD |
| 2026-12-07 (P1) | **Todos los Dockerfile se construyen con la raíz del repo como contexto**: rutas `COPY <carpeta del servicio>/…`, un único `.dockerignore` en la raíz, y compose y CI con `context` en la raíz y `dockerfile` apuntando al del servicio | Dos Dockerfile por servicio (uno para Kubero y otro para compose) | Kubero usa la raíz como contexto. Con `build.context` + `build.dockerfile` el compose usa el mismo Dockerfile, así que basta con uno |
| 2026-12-11 (P4) | **Monitorización** en `infra/monitoring/` con su propio compose, que el global incluye con `include:` (igual que RabbitMQ). Prometheus y Grafana con imágenes propias (configuración copiada dentro, contexto en la raíz) | Montar los ficheros con volúmenes | El mismo Dockerfile sirve en local, en la CI y en Kubero, que no monta ficheros |
| 2026-12-11 (P4) | Prometheus recoge `/metrics` de `gateway`, `jugadores`, `clubes`, `reservas`, `partidos` y `rabbitmq` cada 15 s, con la etiqueta `service`. Grafana arranca con la fuente de datos `Prometheus` y carga los paneles de `infra/monitoring/grafana/dashboards/` | Que cada pareja configure su scraping | Nadie tiene que tocar la configuración: basta con exponer `/metrics` y estar en el compose con su nombre |
| 2026-12-11 (P4) | Métricas HTTP comunes: `http_requests_total` y `http_request_duration_seconds` con `method`, `route` y `status` (las que ya usan Jugadores y el gateway) | Nombres libres por servicio | Así el panel general de la aplicación funciona igual con todos los servicios |
| 2026-12-28 (P1) | **Tests de integración** en `infra/integration/` con Jest contra el gateway, y [`integration.yml`](../../.github/workflows/integration.yml) solo en `pull_request`. Los escenarios de todas las parejas van en esa carpeta, un fichero por servicio | Que cada pareja levante el compose global en su workflow · ejecutarlo también en push | Se levanta el entorno una sola vez por PR. En push no está en la lista de `deploy.yml` y podría bloquear el CD |

## Entorno local completo

Desde la raíz: `docker compose -f infra/docker-compose.yml up --build`

| Servicio | URL en el host |
|---|---|
| Frontend (nginx: SPA + `/api` → gateway) | http://localhost:8081 |
| Gateway | http://localhost:8080 |
| Jugadores | http://localhost:3000 |
| Partidos (solo para leer su `/metrics`: el resto, por el gateway) | http://localhost:3004 |
| Prometheus (Status → Targets) | http://localhost:9090 |
| Grafana (admin / admin) | http://localhost:3001 |

El gateway lleva `TRUST_PROXY=loopback, uniquelocal`, igual que en Kubero, porque las peticiones del navegador le llegan a través del nginx del frontend.

## Dockerfile para todas las parejas (Kubero)

Kubero construye cada servicio con **la raíz del repositorio como contexto**, así que todas las rutas del Dockerfile son desde la raíz. Esto aplica también al frontend. El mismo Dockerfile sirve para Kubero, el compose y la CI.

**Dockerfile** (`services/reservas/Dockerfile`; ejemplo completo en [services/jugadores/Dockerfile](../../services/jugadores/Dockerfile)):

```dockerfile
FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY services/reservas/package.json services/reservas/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY services/reservas/src ./src
USER node
EXPOSE 3000
CMD ["node", "src/server.js"]
```

- **Nunca `COPY . .`**: copiaría todo el monorepo. Copiad solo lo que necesita vuestro servicio.
- **No pongáis `.dockerignore` en vuestra carpeta**: con el contexto en la raíz no se lee. Vale el de la raíz ([.dockerignore](../../.dockerignore)), que excluye `node_modules`, `dist`, `.env*`, `tests`, `coverage`, `docs` y `.git`.
- **Frontend** ([frontend/Dockerfile](../../frontend/Dockerfile)): ya adaptado (`COPY frontend/…`). En Kubero necesita la variable `GATEWAY_URL` (URL interna del gateway). Su CI pasa a ser `frontend.yml` sobre `service.yml`. Si necesitáis excluir algo más, añadidlo ahí por PR.

**Compose del servicio** (`services/reservas/docker-compose.yml`) y **compose global** (`infra/docker-compose.yml`):

```yaml
reservas:
  build:
    context: ../..                            # en infra/docker-compose.yml: ..
    dockerfile: services/reservas/Dockerfile
```

**Build a mano**, siempre desde la raíz: `docker build -f services/reservas/Dockerfile -t reservas .`

**En Kubero**: la ruta del Dockerfile es `services/<servicio>/Dockerfile`, y las variables de entorno de cada servicio se configuran en su app de Kubero (nunca salen de los `.env`).

## CI para todas las parejas

Vuestro `.github/workflows/<servicio>.yml` (sin filtro `paths`; el id del job da nombre al check):

```yaml
name: reservas
on:
  push:
    branches: [main, dev]
  pull_request:
permissions:
  contents: read
jobs:
  reservas:
    uses: ./.github/workflows/service.yml
    with:
      working-directory: services/reservas
      image: reservas
```

Requisitos del servicio: `package-lock.json`, los scripts `lint` y `test` y su `Dockerfile` en la carpeta del servicio con rutas desde la raíz (sección anterior): la CI ejecuta `docker build -f <carpeta>/Dockerfile .` desde la raíz.

**Tests out-of-process (opcional)**: con `outofprocess: true`, `service.yml` levanta además el `docker-compose.yml` del servicio (`up --wait`, sin `.env`) y ejecuta `npm run test:outofprocess`. En `extra-paths` van las otras carpetas que usa ese compose, para que también se ejecute si cambian. Ejemplo: [jugadores.yml](../../.github/workflows/jugadores.yml).

Añadid también el `name` de vuestro workflow a la lista `workflows` de [deploy.yml](../../.github/workflows/deploy.yml) (por PR; `clubes` y `reservas` ya están), para que el despliegue espere a vuestra CI.

**Protección de `main` y `dev`**: el único check obligatorio es «CI completa», que ya espera a vuestro workflow. No hay que añadir nada; ver [Protección de ramas](#protección-de-ramas).

## CD con Kubero

[deploy.yml](../../.github/workflows/deploy.yml) se dispara cada vez que termina un workflow de CI de un push a `dev` o `main`. Si todos los workflows de ese commit han terminado en verde, avisa a Kubero con un webhook de push firmado. Kubero reconstruye y despliega todas las apps que siguen esa rama: `dev` → fase `stage`, `main` → fase `production`. Si alguno falla, no se despliega nada.

**Configuración (una vez):**

1. **Kubero:** un pipeline con las fases `stage` (rama `dev`) y `production` (rama `main`). Cada app conectada al repo por SSH, con estrategia Dockerfile, la ruta `services/<servicio>/Dockerfile` (o la de su pieza) y sus variables de entorno. Es lo que ya hay.
2. **Secreto:** el valor de `KUBERO_WEBHOOK_SECRET` de la instalación de Kubero (variable de entorno del servidor de Kubero). GitHub no deja volver a leerlo desde el webhook.
3. **GitHub → Settings → Secrets and variables → Actions**, a nivel de repositorio (es el mismo para las dos fases): el secreto `KUBERO_WEBHOOK_SECRET` y la variable `KUBERO_WEBHOOK_URL`, con la *Payload URL* del webhook actual (`https://<kubero>/api/repo/webhooks/github`).
4. **GitHub → Settings → Webhooks:** borrar el webhook de Kubero. Si se mantiene, Kubero seguiría desplegando en cada push sin esperar a los tests. La **deploy key se mantiene**: Kubero la usa para clonar.
5. Los entornos `stage` y `production` se crean solos en la primera ejecución. **No se les pone aprobación manual** (*Required reviewers*): el despliegue a producción tiene que ser automático para que cuente como despliegue continuo.

**Avisos:**

- `workflow_run` solo funciona si `deploy.yml` está en la rama por defecto (`main`). Hasta que llegue a `main`, no despliega tampoco desde `dev`.
- Kubero responde `ok` aunque la firma no valga. Si el workflow termina en verde pero no empieza ningún build en Kubero, revisa sus logs (`invalid signature`) y que el secreto y la URL coincidan.
- Si alguien vuelve a conectar o editar el repositorio del pipeline desde el panel de Kubero, este vuelve a crear el webhook en GitHub: hay que borrarlo otra vez.
- Kubero construye la última versión de la rama, no un commit concreto. Si llegan dos pushes seguidos, el despliegue del primero puede construir ya el segundo, que a su vez pasará su propia CI.

## Protección de ramas

`main` y `dev` solo cambian por PR revisado y con la CI en verde (CLAUDE.md §11). Para no tener que tocar la protección cada vez que una pareja añade su workflow, solo se exige **un check: «CI completa»** ([ci.yml](../../.github/workflows/ci.yml), lógica en [.github/scripts/ci-completa.js](../../.github/scripts/ci-completa.js)). En cada PR espera a que terminen todos los workflows que ha lanzado ese commit y falla si alguno falla (`skipped` y `neutral` cuentan como verde). Un workflow nuevo entra solo: basta con que se ejecute en `pull_request`.

**Configuración (una vez, un administrador del repo):** *Settings → Rules → Rulesets → New branch ruleset*, uno para `dev` y otro para `main` (o uno con los dos como *target*):

| Opción | Valor |
|---|---|
| *Enforcement status* | Active |
| *Restrict deletions* · *Block force pushes* | Sí |
| *Require a pull request before merging* | Sí, con **1 aprobación** y **Require review from Code Owners** |
| *Require status checks to pass* | Sí, con **solo** el check **`CI completa`** (aparece en el buscador cuando ha corrido al menos una vez en un PR) |
| *Require branches to be up to date before merging* | No: obligaría a actualizar cada PR con `dev` cada vez que se fusiona otro |
| *Bypass list* | Vacía (también los administradores pasan por PR) |
| *Require deployments to succeed* | No: el despliegue va después de fusionar, no antes |

**Avisos:**

- Si un workflow falla y lo relanzas (*Re-run*) y pasa, relanza también «CI completa»: ya había terminado en rojo y no se repite sola.
- El repo es **público** desde el 2026-12-28: en uno privado, las reglas necesitan un plan de pago de GitHub (Team o GitHub Education). Si vuelve a ser privado sin ese plan, dejan de aplicarse.
- No cambia nada del CD: `deploy.yml` sigue saltando con los push que genera fusionar el PR.

## Documentación de la API (para todas las parejas)

El gateway publica la documentación de cada servicio en `/api/v1/docs/<servicio>/` y la de todos en una sola página, `/api/v1/docs/`, con un desplegable. Para que la vuestra aparezca:

1. Servid Swagger UI en **`/api/v1/docs`** desde vuestro `openapi.yaml` (comunicacion.md §9) y la especificación en JSON en **`/api/v1/docs/openapi.json`**. Ejemplo en [services/jugadores/src/routes/docs.js](../../services/jugadores/src/routes/docs.js):

   ```js
   router.get('/openapi.json', (req, res) => res.json(spec));
   router.use(swaggerUi.serve, swaggerUi.setup(spec));
   // en app.js: app.use('/api/v1/docs', docs);
   ```

2. En `openapi.yaml`, `servers: - url: /` y las rutas completas (`/api/v1/reservas/{id}`): así «Try it out» funciona igual en el puerto del servicio que a través del gateway.
3. Si el `Dockerfile` no copia ya el `openapi.yaml`, añadid `COPY services/<servicio>/openapi.yaml ./`.

No hace falta tocar el gateway: cada servicio con URL configurada aparece en el desplegable.

## Tests de integración (para todas las parejas)

[integration.yml](../../.github/workflows/integration.yml) levanta los servicios del compose global en cada PR a `dev` o `main` y lanza los tests de [infra/integration/](../../infra/integration/) contra el gateway, como si fueran el frontend.

**En local**, desde `infra/integration/` (con el compose global parado, porque usan los mismos puertos):

```bash
npm ci
npm run up      # construye y levanta los servicios
npm test
npm run logs    # si algo falla
npm run down    # para y borra los datos de los tests
```

Usa un proyecto de Compose propio (`padelcloud-integration`), así que `npm run down` no toca los datos del entorno global.

**Para añadir vuestros escenarios:**

1. Cread `infra/integration/tests/<servicio>.test.js`. [jugadores.test.js](../../infra/integration/tests/jugadores.test.js) sirve de ejemplo: [helpers/api.js](../../infra/integration/helpers/api.js) registra cuentas y llama al gateway, y [helpers/waitFor.js](../../infra/integration/helpers/waitFor.js) espera a que llegue un evento.
2. Si necesitáis un servicio que aún no se levanta, añadidlo a [infra/docker-compose.yml](../../infra/docker-compose.yml) y al script `up` de [package.json](../../infra/integration/package.json).
3. Cada test crea sus propios datos: no contéis con una base de datos vacía ni con lo que deje otro test.

El alta de un club usa un Nominatim de mentira que sitúa cualquier dirección en Sevilla. Las fotos y la baja de un club necesitan R2, que aquí no está.

## 3. Desarrollo final

Qué se ha implementado al final (endpoints, modelos, eventos, características avanzadas), con enlaces al código.

## 4. Cambios en contratos compartidos

Cambios que afectan a otras parejas (API, eventos, pricing): qué cambia, con quién se acordó y cuándo. Recuerda actualizar también CLAUDE.md.
