# API Gateway · decisiones de diseño

> **Pareja dueña:** P1 · Jesús Pons Moris y Esteban López Pérez
>
> Esta carpeta la mantiene solo la pareja dueña. Lo que se decida aquí **prevalece** sobre la propuesta inicial de [CLAUDE.md](../../CLAUDE.md#3-stack-y-decisiones-técnicas).

## 1. Propuesta inicial

Punto de partida: [CLAUDE.md](../../CLAUDE.md#3-stack-y-decisiones-técnicas). Servicio Node propio con `http-proxy-middleware`, validación JWT, throttling por plan y enrutado por prefijo a los cinco destinos. Se acepta tal cual; abajo las decisiones de implementación.

## 2. Decisiones tomadas

| Fecha | Decisión | Alternativas consideradas | Motivo |
|---|---|---|---|
| 2026-12-07 | `http-proxy-middleware` **v3** (3.0.11) | v4 (última) | v4 es solo ESM y este proyecto es CommonJS con Jest sin modo ESM (decisión de Jugadores): Jest no puede `require` un paquete ESM-only. v3 es dual CJS/ESM y mantiene la misma API (`on.error`, `pathFilter`) |
| 2026-12-07 | Destino caído o sin respuesta → **503 `SERVICE_UNAVAILABLE`** con `details: [{ field: "dependency" }]`, no 502 | 502 Bad Gateway | El catálogo de errores de [comunicacion.md §4](../entregas/01-diseno/comunicacion.md#4-errores) no define 502: "un servicio del que depende no responde" es 503 |
| 2026-12-07 | Las URLs de destino son **opcionales**: un prefijo sin URL responde 503 con su dependencia | Obligar a las 5 variables al arrancar | El compose global levanta con el gateway aunque Clubes/Reservas/Partidos/Ranking aún no existan; el 503 indica cuál falta |
| 2026-12-07 | Orden del pipeline: `X-Request-Id` → métricas → `/health` y `/metrics` → **JWT → throttling → proxy** | Throttling antes del JWT | La clave del throttling es el `sub` del token (comunicacion.md §6), así que el JWT hay que validarlo antes. Las rutas públicas de §5 pasan sin token |
| 2026-12-07 | Throttling fijo de **120/min** por `sub` o IP con cabeceras `RateLimit-Limit/Remaining/Reset` (`standardHeaders: 'draft-6'` de express-rate-limit v8) | draft-7/draft-8 | El ejemplo de §6 usa las cabeceras separadas, que son el formato draft-6; draft-7 y draft-8 las empaquetan en una sola `RateLimit` |
| 2026-12-16 | Throttling **por plan** para `admin_club` con `clubId` en el token: la clave es `club:<clubId>` (todos los admin del club comparten cuota) y el límite es `padelcloud-peticionesMinuto` del pricing token de SPACE (60 / 300 / 1.000, add-ons incluidos). Jugadores y admin sin club siguen con 120 por `sub` o IP | Un límite por admin · evaluar `padelcloud-apiAccess` en cada petición | comunicacion.md §6 y infra/pricing §4: la cuota es del club. El valor no se consume, así que se lee del token y no hace falta una evaluación por petición |
| 2026-12-16 | Cliente propio de SPACE ([src/clients/space.js](../../gateway/src/clients/space.js)) con `fetch`, timeout de 3 s, `opossum` y **caché de 60 s por club** (infra/pricing §3.2). Solo `5xx`, red y timeout abren el circuito; un `404` (club sin contrato) o `401` (API key) no | Sin caché · verificar la firma ES256 del token | Sin caché habría una llamada a SPACE por petición. El token llega de SPACE por la red interna, así que basta con leer el payload |
| 2026-12-16 | Si SPACE no responde, no está configurado (`SPACE_URL` vacía) o el club no tiene contrato, el admin recibe el **límite del plan Básico (60/min)** | Responder `503` como en las comprobaciones de plan de los servicios · dejar 120 | Es una cuota extrafuncional, no una funcionalidad: con el mínimo no se regala el plan (CLAUDE.md §6.1) y el panel del club sigue funcionando aunque SPACE esté caído |
| 2026-12-07 | El gateway **no parsea el cuerpo** de las peticiones | `express.json()` global | El proxy reenvía el stream tal cual al servicio de destino; sin body parser no hay que reescribir `Content-Length` ni el cuerpo (nada de `fixRequestBody`) |
| 2026-12-07 | `proxyTimeout` de 3 s (5 s para la Lambda de Ranking y, desde el 2026-12-28, 10 s para Partidos) | Sin timeout | Mismos valores que las llamadas entre servicios (comunicacion.md §7). Partidos necesita más porque `POST /torneos` hace una reserva por partido y el `PUT` de un resultado espera a la Lambda hasta 5 s ([#159](https://github.com/PadelCloud/padelcloud/issues/159)). Al vencer, el proxy emite error y el gateway responde su 503 |
| 2026-12-07 | `GET /health` del gateway responde siempre `200 ok` | Comprobar los destinos en el health | El gateway no tiene dependencias con estado (ni BD ni broker); la disponibilidad de cada servicio se comprueba al enrutar |
| 2026-12-07 | En métricas, las peticiones proxy se etiquetan por **prefijo de servicio** (`/api/v1/reservas`), no por la URL completa | Etiquetar `unmatched` todo lo proxy | Un cliente con URLs aleatorias no puede inflar la cardinalidad de Prometheus; los valores posibles son los 7 prefijos + `/health` + `/metrics` + `unmatched` |
| 2026-12-07 | `trust proxy` configurable con `TRUST_PROXY`: vacío = ninguno, un número = saltos de proxy, o redes de confianza de Express (`loopback, uniquelocal`). **En Kubero: `TRUST_PROXY=loopback, uniquelocal`** | Activarlo siempre · no activarlo nunca · solo número de saltos | Detrás del ingress y del nginx del frontend todas las peticiones anónimas llegarían con la IP interna y compartirían un único cupo de 120/min. Confiar en las redes privadas del clúster da la IP real del cliente aunque cambie el número de saltos, y no se puede falsear: el cliente solo controla lo que queda a la izquierda de la IP que añade el ingress. Activarlo sin proxy delante permitiría falsear `X-Forwarded-For` |
| 2026-12-07 | El proxy añade la IP del cliente a `X-Forwarded-For` (`xfwd: true`) al reenviar | No reenviarla | Los servicios que limitan por IP (el login de Jugadores) necesitan la IP real del cliente y no la del gateway. Cada servicio la lee con su propio `TRUST_PROXY=loopback, uniquelocal` |
| 2026-12-07 | Documentación a través del gateway: `/api/v1/docs/<servicio>/…` se reenvía al `/api/v1/docs/…` de ese servicio, y `/api/v1/docs/` es una **página única** de Swagger UI con un desplegable que carga el `/api/v1/docs/<servicio>/openapi.json` de cada servicio con URL. Todo `GET /api/v1/docs…` es público | Fusionar todas las especificaciones en una · exponer solo la de cada servicio | Cada servicio mantiene su `/api/v1/docs` (comunicacion.md §9) y su especificación; el gateway solo las reúne. Fusionarlas obligaría a resolver choques de nombres (todos tienen un esquema `Error`) |
| 2026-12-07 | La página única se monta **después** de los proxies, y `/api/v1/docs/<servicio>` (sin barra) lo redirige el propio gateway a `/api/v1/docs/<servicio>/` | Montarla antes · dejar la redirección al servicio | swagger-ui-express sirve su `swagger-ui-init.js` en cualquier ruta que acabe así y se quedaría con el de los servicios. El servicio redirigiría a `/api/v1/docs/`, que en el gateway es la página única |
| 2026-12-07 | CI con un **workflow reutilizable** (`.github/workflows/service.yml`, `workflow_call`): `npm ci` → lint → tests → `docker build` | Un workflow copiado por servicio | Las demás parejas solo escriben 10 líneas en su `<servicio>.yml` con su carpeta y su imagen. Detalle de la CI en [docs/infra](../infra/README.md) |
| 2026-12-07 | El **CD no se programa** (`deploy.yml`): despliegue con webhook de GitHub + deploy keys en el servidor | CD desde GitHub Actions | Decisión de P1: el webhook salta con cualquier push a `main`, así que la protección de ramas (checks obligatorios en `main` y `dev`) es lo que garantiza que solo se despliegue código en verde |

## 3. Desarrollo final

Qué se ha implementado al final (endpoints, modelos, eventos, características avanzadas), con enlaces al código.

Estado actual (esqueleto del gateway, diciembre 2026):

- Enrutado por prefijo con `http-proxy-middleware` ([src/proxy.js](../../gateway/src/proxy.js)): `/jugadores` y `/auth` → Jugadores · `/clubes` → Clubes · `/reservas` → Reservas · `/partidos` y `/torneos` → Partidos · `/ranking` → Lambda de Ranking. El path y la query llegan intactos al destino.
- Validación JWT RS256 (`iss: padelcloud-jugadores`) con `JWT_PUBLIC_KEY` antes de enrutar ([src/middlewares/auth.js](../../gateway/src/middlewares/auth.js)); rutas públicas las de comunicacion.md §5.
- Throttling 120/min por `sub` o IP con la respuesta 429 de §6 ([src/middlewares/throttle.js](../../gateway/src/middlewares/throttle.js)). Con `TRUST_PROXY` la IP es la del cliente real que reenvían el ingress y el nginx del frontend. Los `admin_club` con club tienen el límite `peticionesMinuto` del plan de su club, compartido por el club, leído de SPACE con [su cliente](../../gateway/src/clients/space.js) (caché de 60 s y circuit breaker; si SPACE falla, 60/min). Variables: `SPACE_URL` y `SPACE_API_KEY` (en Kubero, las del SPACE real).
- `X-Request-Id` generado/reenviado al destino; errores con el formato de §4; `/health` y `/metrics` con `prom-client`.
- Documentación de todos los servicios en `/api/v1/docs/` y la de cada uno en `/api/v1/docs/<servicio>/` ([src/routes/docs.js](../../gateway/src/routes/docs.js)).
- 65 tests de componente ([tests/component/](../../gateway/tests/component/)): enrutado con backends simulados, 401/404/503/429, throttling por plan con SPACE simulado, `trust proxy` y el formato de errores.
- Tests out-of-process en [tests/outofprocess/](../../gateway/tests/outofprocess/): 401, enrutado a Jugadores, 429, 503 y documentación contra el contenedor. Desde `gateway`: `docker compose up --build --wait` (levanta también Jugadores, con su Mongo y RabbitMQ) y `npm run test:outofprocess` (`BASE_URL`, por defecto `http://localhost:8080`). `npm test` no los incluye.
- Compose global del monorepo en [infra/docker-compose.yml](../../infra/docker-compose.yml) (frontend + gateway + jugadores + mongo).
- CI: [jugadores.yml](../../.github/workflows/jugadores.yml) y [gateway.yml](../../.github/workflows/gateway.yml) sobre el workflow reutilizable [service.yml](../../.github/workflows/service.yml).

## 4. Cambios en contratos compartidos

Cambios que afectan a otras parejas (API, eventos, pricing): qué cambia, con quién se acordó y cuándo. Recuerda actualizar también CLAUDE.md.

**2026-12-07 · Documentación de la API** (comunicacion.md §5 ya listaba `/api/v1/docs` como pública): el gateway publica la de cada servicio en `/api/v1/docs/<servicio>/` y todas juntas en `/api/v1/docs/`. Requisitos para cada pareja en [docs/infra](../infra/README.md#documentación-de-la-api-para-todas-las-parejas). Hay que avisar a P2, P3 y P4.

Por lo demás, el gateway cumple comunicacion.md tal cual. Recordatorio para todas las parejas: los servicios siguen validando el JWT aunque el gateway ya lo haya validado (§5), y el enrutado de `/api/v1/torneos` hacia Partidos y `/api/v1/ranking` hacia la Lambda sigue el reparto de CLAUDE.md §5.
