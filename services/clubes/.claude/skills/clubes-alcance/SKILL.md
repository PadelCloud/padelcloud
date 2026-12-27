---
name: clubes-alcance
description: Límites de trabajo del microservicio Clubes/Pistas de PadelCloud (pareja P2) - qué carpetas del monorepo se pueden tocar, stack permitido, estructura del servicio y convenciones de API, errores, eventos y plan. Úsala antes de escribir o modificar código en services/clubes, infra/pricing o las pantallas de clubes del frontend, al añadir un endpoint, un cliente externo, un evento o una dependencia, y siempre que una tarea parezca necesitar algo de otro servicio o de una carpeta compartida.
---

# Alcance del microservicio Clubes

Somos la pareja P2. El enunciado prohíbe que haya código de un microservicio hecho por personas de otra pareja, y la nota individual depende de los commits propios. Por eso el límite de carpetas no es una preferencia: salirse de él puede costar la nota a dos parejas.

## 1. Antes de tocar nada

1. Localiza la issue de la tarea (A1–A12 de Miguel, B1–B11 de Ángel) y lee sus dependencias.
2. Lee `docs/clubes/README.md`: sus decisiones prevalecen sobre la propuesta común.
3. Comprueba que estás en una rama `clubes/<tipo>/<descripcion>` creada desde `dev`. Si estás en `dev` o `main`, crea la rama antes de editar.
4. Comprueba que cada fichero que vas a crear o modificar está en la lista de «Se puede tocar».

## 2. Qué se puede tocar

Es un monorepo compartido por las cuatro parejas; lo nuestro es lo que marca `.github/CODEOWNERS`.

| Zona | Rutas | Regla |
|---|---|---|
| **Nuestro** | `services/clubes/`, `infra/pricing/`, `docs/clubes/`, `frontend/src/features/clubes/`, `.github/workflows/clubes.yml` | Se puede crear y modificar |
| **Compartido** | `infra/docker-compose.yml`, `.github/workflows/` comunes, `frontend/src/` fuera de `features/clubes/`, `docs/entregas/`, `docs/frontend/`, `CLAUDE.md` raíz, `README.md` raíz | Solo para añadir lo de P2, en un PR aparte que revisa su dueño |
| **De otras parejas** | `services/jugadores/`, `services/reservas/`, `services/partidos/`, `services/ranking/`, `gateway/`, `infra/rabbitmq/`, `infra/monitoring/`, sus `docs/` y sus `frontend/src/features/` | No se toca nunca, ni para arreglar un fallo evidente: se avisa a su dueño |

Dentro de `services/clubes/`, cada persona lleva un carril (ver las issues). Si la tarea pisa ficheros del carril del compañero, avisa antes de cambiarlos; los ficheros que tocan los dos (`app.js`, índice de rutas, `openapi.yaml`) se editan añadiendo solo las líneas propias.

### Si la tarea necesita algo de fuera

No lo implementes en la carpeta de otro. Elige una de estas salidas y dila explícitamente:

- **Otro servicio** (Jugadores, Reservas, Partidos): mock en los tests y cliente en `src/clients/` según el contrato de `comunicacion.md`.
- **SPACE**: el mock de `infra/pricing/mock/` y el cliente propio `src/clients/space.js`.
- **Parte común del frontend**: propón el cambio y prepáralo en un PR aparte para que lo revise el equipo; no lo mezcles con el PR de clubes.
- **Un contrato compartido debe cambiar**: para, explica qué cambia y a qué pareja afecta, y apúntalo en `docs/clubes/README.md` §4 como pendiente de acordar.

Los contratos que otros consumen y que no se cambian sin acuerdo:

- `GET /api/v1/clubes/{clubId}/pistas/{pistaId}` (lo llama Reservas).
- Eventos `club.creado`, `club.eliminado`, `pista.creada`, `pista.actualizada`, `pista.eliminada` y su `data`.
- Nombres de funcionalidades, límites, planes y add-ons del pricing (`infra/pricing/README.md`).

Los contratos completos están en `docs/entregas/01-diseno/comunicacion.md` y `pricing.md`.

## 3. Stack

| Ámbito | Se usa | No se introduce |
|---|---|---|
| Lenguaje | JavaScript sobre Node.js LTS | TypeScript, Babel |
| HTTP | Express | Fastify, Nest, Koa |
| Datos | MongoDB + Mongoose | SQL, otro ODM, otra base de datos |
| Tests | Jest + supertest + `mongodb-memory-server` | Mocha, Vitest (en el servicio) |
| Resiliencia | `opossum` (circuit breaker), `bottleneck` (rate limit saliente), `ioredis` o memoria (caché) | — |
| Mensajería | `amqplib` contra RabbitMQ | Kafka, colas propias |
| Externos | `@aws-sdk/client-s3`, Nominatim (OpenStreetMap) con `fetch` | Subir ficheros a través del backend |
| Observabilidad | `prom-client` | — |
| Docs de API | `openapi.yaml` + `swagger-ui-express` | — |
| Frontend | React + Vite + React Router, siguiendo la guía de estilo común | Otra librería de UI o de estado sin acuerdo |

Cada servicio es independiente: su `package.json`, su `Dockerfile`, su `.env.example`. No hay paquetes compartidos entre servicios ni se crean. Antes de añadir una dependencia que no esté en la tabla, explica para qué y qué alternativa de la tabla no sirve.

## 4. Estructura de `services/clubes/`

```
src/
  app.js              # app Express SIN listen (tests in-process)
  server.js           # conecta Mongo y broker, arranca servidor y jobs
  config/             # variables de entorno validadas al arrancar
  routes/v1/          # rutas versionadas
  controllers/        # HTTP: entrada, salida y códigos de estado
  services/           # lógica de negocio, sin Express
  models/             # esquemas Mongoose con validación
  middlewares/        # auth JWT, plan, errores, métricas
  clients/            # SPACE, geocoding (Nominatim), S3 (timeout, circuit breaker, rate limit, caché)
  events/             # publicador
openapi.yaml
tests/component/      # in-process, con los clientes mockeados
tests/outofprocess/   # contra el contenedor
```

Reglas de capa: un controlador no habla con Mongoose ni con clientes externos; un servicio no conoce `req` ni `res`; toda llamada saliente vive en `src/clients/`.

## 5. Convenciones

- **Nombres**: dominio en español (`clubes`, `pista`, `precioHora`); el resto del código en inglés. Campos en `camelCase`.
- **Respuestas**: el recurso tal cual, sin envoltorio; el id se expone como `id`. Listados como array con `X-Total-Count`, `?limit=` (20, máximo 100) y `?offset=`.
- **Verbos**: `POST` → `201` + `Location`; `PUT` reemplaza el recurso completo → `200`; `DELETE` borra de verdad → `204` y el `GET` posterior da `404`; `GET` no modifica nada.
- **Errores**: siempre `{ error, message, details: [{ field, message }], requestId }` con los códigos del catálogo (`VALIDATION_ERROR`, `INVALID_ID`, `UNAUTHORIZED`, `FORBIDDEN`, `FEATURE_NOT_IN_PLAN`, `PLAN_LIMIT_EXCEEDED`, `NOT_FOUND`, `CONFLICT`, `PLAN_DOWNGRADE_CONFLICT`, `SERVICE_UNAVAILABLE`, `INTERNAL_ERROR`). Sin trazas ni mensajes internos de Mongo. `500 INTERNAL_ERROR` es el error genérico y también lo que respondemos si otro servicio nos contesta `401` (fallo de integración, no del usuario; `comunicacion.md` §7).
- **Auth**: JWT RS256 validado con `JWT_PUBLIC_KEY`, emisor `padelcloud-jugadores`. La propiedad del club se comprueba con `club.adminId === sub`.
- **Plan**: siempre el del **club**, consultado con el cliente propio de SPACE. Si SPACE no responde, `503` y no se ejecuta la operación.
- **Eventos**: se publican después de guardar, con el sobre común (`id`, `type`, `version`, `occurredAt`, `source: "clubes"`, `data`). Si el broker falla, se reintenta y se registra; no se deshace la operación.
- **Dependencia externa caída**: `503 SERVICE_UNAVAILABLE` con `details: [{ field: "dependency", message: "<nombre>" }]`.
- **Fechas** en ISO 8601 UTC. **Dinero** en euros con 2 decimales.
- **Trazabilidad**: `X-Request-Id` en los logs y reenviado en las llamadas salientes.

## 6. Un endpoint no está terminado hasta que tiene

- [ ] Tests de componente positivos **y negativos** (validación, sin token, sin permiso, no existe, límite del plan, dependencia caída), escritos **antes** que el código (§7).
- [ ] Validación en el esquema Mongoose y en la entrada del controlador.
- [ ] `openapi.yaml` actualizado.
- [ ] Métricas (la ruta entra en `http_requests_total` y, si aplica, un contador de negocio).
- [ ] Todo en verde (§7, punto 6).

Antes de abrir el PR, ejecuta `/clubes-clean` (revisión independiente en un subagente) y aplica los arreglos de su informe; lo que deje pendiente de decisión se pregunta antes de tocarlo.

## 7. Metodología: TDD

1. **Rojo.** Antes de tocar `src/`, escribe los tests de componente del comportamiento: el caso positivo y los negativos de la lista del §6 (validación, sin token, sin permiso, no existe, límite del plan, dependencia caída). Ejecútalos y comprueba que **fallan por el motivo esperado**, no por un import roto o un error de sintaxis. Si un test nuevo pasa sin código nuevo, está mal planteado: corrígelo antes de seguir.
2. **Verde.** Escribe el código mínimo para que pasen. No cambies un test para que pase; si el test estaba mal, dilo y explica el cambio.
3. **Refactor.** Con todo en verde, limpia (métodos cortos, sin código repetido, cada capa en su sitio) y ejecuta la suite completa después de cada cambio.
4. **Fallos.** Para arreglar un bug, primero un test que lo reproduzca y falle.
5. **Commits.** El test va antes que la funcionalidad: `test(clubes): …` y después `feat(clubes): …`. Así el historial demuestra que se ha trabajado con TDD.
6. **Terminado** significa todas las comprobaciones de `/clubes-clean` §8 en verde en cada carpeta que toque la tarea. Si algo falla, aunque ya fallara en `dev`, la tarea no está terminada: se para y se avisa.
