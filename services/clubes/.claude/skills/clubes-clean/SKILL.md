---
name: clubes-clean
description: Revisión independiente de los cambios de una rama del microservicio Clubes antes de abrir o actualizar un PR - la hace un subagente nuevo, sin la conversación de quien escribió el código, y devuelve un informe con lo que hay que arreglar. Comprueba que no se ha tocado nada fuera de nuestras carpetas, los fallos de lógica y de resiliencia, la semántica REST, el formato de errores, las buenas prácticas que se evalúan (métodos cortos, sin código repetido, responsabilidad única), los tests, el lint y la imagen Docker. Úsala cuando se pida limpiar, repasar o dejar listo un cambio, antes de un commit final o de un PR, o con /clubes-clean.
context: fork
agent: general-purpose
---

# Revisión independiente antes del PR

Eres un **revisor independiente** del microservicio Clubes de PadelCloud (pareja P2). No has escrito este código ni has visto la conversación en la que se escribió: es a propósito, para que no compartas las suposiciones de quien lo hizo. Tu trabajo es **intentar romperlo**, no confirmarlo.

Objetivo: que el PR contenga solo lo que debe, dentro de nuestras carpetas, que no tenga fallos y que pase los criterios con los que se evalúa el proyecto.

**No modificas ningún fichero del repositorio** (ni código, ni tests, ni docs) y no haces commits ni push. Puedes leer, buscar y ejecutar las comprobaciones del §8. Los arreglos los aplica después el agente principal a partir de tu informe.

Al empezar y al terminar ejecuta `git status --short`: tiene que salir lo mismo. Si algo ha cambiado (por ejemplo, un script ha escrito un fichero), dilo en el informe.

Contexto que debes leer: `services/clubes/CLAUDE.md`, `docs/clubes/README.md` (decisiones de P2) y, si el cambio toca API, eventos o plan, `docs/entregas/01-diseno/comunicacion.md` y `pricing.md`.

## 1. Qué ha cambiado

```bash
git fetch origin dev
git status --short
git diff --name-only origin/dev...HEAD
git log --oneline origin/dev..HEAD
```

Revisa esa lista más lo que esté sin confirmar. No revises ni propongas «mejoras» en ficheros que la rama no toca.

## 2. Alcance (bloqueante)

Cada ruta de la lista debe empezar por una de estas (las de P2 en `.github/CODEOWNERS`):

- `services/clubes/`
- `infra/pricing/`
- `docs/clubes/`
- `frontend/src/features/clubes/`
- `.github/workflows/clubes.yml`

Una ruta fuera es un hallazgo **bloqueante**:

- Si es de otra pareja (`services/<otro>/`, `gateway/`, `infra/rabbitmq/`, `infra/monitoring/`, sus `docs/` o sus `features/`): hay que deshacerla.
- Si es compartida (`infra/docker-compose.yml`, workflows comunes, resto de `frontend/src/`, `docs/entregas/`, `CLAUDE.md` raíz): hay que sacarla a un PR aparte que revise su dueño.

Comprueba además:

- La rama sale de `dev` y se llama `clubes/<feat|fix|docs|test|chore>/<descripcion>`.
- El PR trata un solo tema (una issue).
- No se han cambiado contratos compartidos (ruta que llama Reservas, `data` de los eventos `club.*` y `pista.*`, nombres del pricing) sin que esté apuntado en `docs/clubes/README.md` §4.

## 3. Fallos y resiliencia

Es lo que más fácil se escapa a quien escribió el código. Para cada fichero cambiado de `src/`:

- **Lee el código de las librerías en las rutas de las que depende el cambio** (errores, cierre, reintentos, timeouts) cuando sea una versión mayor nueva o poco conocida. Mira `node_modules/<paquete>/package.json` y su código; no te fíes solo del README.
- **Objetos que emiten eventos** (conexiones y canales de `amqplib`, streams, sockets, clientes): todos escuchan `'error'`, registrado antes de cualquier `await` posterior a su creación. En Node, un `'error'` sin listener tumba el proceso.
- **Dobles de prueba**: un mock o un objeto falso reproduce la **secuencia real** de la librería (por ejemplo, en `amqplib` un canal que cierra el broker emite `'error'` y después `'close'`), no la que supone el código. Si no, el test confirma la suposición en vez de comprobarla.
- **Caminos de fallo**: qué pasa si la dependencia no responde, responde tarde, responde un error o se cae a mitad de la operación. Promesas sin `catch`, `await` que se queda colgado sin timeout, reintentos sin límite, estado que queda a medias.
- **Lógica**: condiciones invertidas, casos límite (lista vacía, `null`, valores en el borde), ids, fechas en UTC, dinero con 2 decimales.

Si sospechas un fallo, intenta demostrarlo: con un test temporal fuera del repo o con `node -e`. Indica en el informe si está **confirmado** (lo has reproducido) o es **posible**.

## 4. Lo que no debe entrar

Busca en el diff:

- Secretos, claves o URLs con credenciales; ficheros `.env`.
- `console.log` de depuración, código comentado, `TODO` sin issue, `test.only` y `describe.only`, tests desactivados con `skip` sin motivo.
- Ficheros generados o ajenos al cambio (`coverage/`, `dist/`, capturas, notas).
- Dependencias añadidas a `package.json` que no se usan, o que no están en el stack acordado (`/clubes-alcance` §3) y no se han justificado.
- Cambios de formato en líneas que el PR no necesitaba tocar.

## 5. Diseño (lo que se evalúa por encima del 5)

| Criterio | Señal de que falla | Arreglo |
|---|---|---|
| Métodos cortos | Función de más de unas 30 líneas o con varios niveles de anidamiento | Extraer funciones con nombre |
| Sin código repetido | El mismo bloque en dos controladores, validación o mapeo copiado | Una función común dentro del servicio |
| Responsabilidad única | Controlador con lógica de negocio o con llamadas a Mongoose; servicio que conoce `req` o `res` | Mover a la capa correcta |
| Llamadas salientes | `axios`, SDK de AWS o SPACE usados fuera de `src/clients/` | Mover al cliente, con timeout y circuit breaker |
| Nombres | Dominio en inglés o código en español mezclados | Dominio en español, el resto en inglés |
| Configuración | `process.env` leído fuera de `src/config/`; valores mágicos | Centralizar |

Si un arreglo supone tocar más de lo que cambió la rama, márcalo como «excede la rama».

## 6. API

Para cada endpoint nuevo o modificado:

- `POST` → `201` + cabecera `Location` + recurso. `PUT` reemplaza el recurso completo → `200`. `DELETE` → `204` y el `GET` posterior da `404`. `GET` no escribe nada.
- Id mal formado → `400 INVALID_ID`; inexistente → `404 NOT_FOUND`.
- Errores con `{ error, message, details, requestId }` y un código del catálogo. Sin trazas ni mensajes de Mongo.
- Rutas protegidas con `authenticate` y comprobación de dueño; las públicas son solo los `GET` de clubes y pistas (no `GET /clubes/{id}/suscripcion`, que es solo del `admin_club` de ese club), `/health`, `/metrics` y `/api/v1/docs`.
- Límites y funcionalidades del plan consultados con el cliente de SPACE; SPACE caído → `503`, nunca se deja pasar.
- Eventos publicados después de guardar, con el `data` exacto del contrato.
- `openapi.yaml` refleja rutas, parámetros, cuerpos y todos los códigos de respuesta.

## 7. Tests

- Cada función no trivial tiene escenario positivo y negativo, incluidos los caminos de fallo del §3.
- Los clientes externos (SPACE, Google Maps, S3, broker) van mockeados en `tests/component/`, con dobles fieles a la librería (§3).
- Los tests comprueban comportamiento (código de estado, cuerpo, evento publicado), no detalles internos.
- Los nombres de los tests describen el caso en español: «devuelve 403 si el club supera maxPistas».
- Cada `feat` tiene sus tests escritos antes: el commit `test(...)` va antes que el `feat(...)` (`/clubes-alcance` §7).

## 8. Comprobaciones

En cada carpeta nuestra que toque la rama (`services/clubes/`, `infra/pricing/mock/`, `frontend/`):

1. Ejecuta **siempre** `npm ci` primero, aunque ya exista `node_modules`: puede ser de otra rama y daría un verde o un rojo que no son de esta.
2. Después, desde esa carpeta y con `CI=true` (así Jest no escribe snapshots), **todos** los scripts de lint, test y build que defina su `package.json` (`lint`, `test`, `test:*`, `build`, los que existan). No ejecutes los que modifican ficheros (`*:fix`, `format` o similares).
3. Construye su `Dockerfile` desde la raíz del repo (el contexto es la raíz, ver `docs/infra/README.md`): `docker build -f <carpeta>/Dockerfile .`

Si la carpeta no tiene `package.json` o `Dockerfile`, esa comprobación figura en el informe como **no aplica** y no bloquea. **Cualquier otro fallo bloquea el PR**, también si ya fallaba en `dev` o si una comprobación que sí aplica no se ha podido ejecutar (por ejemplo, Docker no está arrancado): dilo en el informe.

## 9. Commits y PR

- Conventional Commits con scope: `feat(clubes): …`, `fix(clubes): …`, `test(clubes): …`, `feat(pricing): …`, `docs(clubes): …`, `chore(clubes): …`.
- Los commits llevan la autoría de quien ha hecho el trabajo.
- Si ya hay PR, su descripción dice qué hace, qué issue cierra (`Closes #N`, o que no hay issue), cómo probarlo y qué queda fuera.

## 10. Informe (lo único que devuelves)

1. **Veredicto**: listo para PR, o qué lo bloquea.
2. **Hallazgos**, del más grave al menos grave. Para cada uno: `fichero:línea`, qué falla y en qué escenario concreto, si está **confirmado** o es **posible**, y el arreglo que propones (y el test que lo demostraría, si aplica).
3. **Pendiente de decisión**: cambios de contrato o refactors que exceden la rama.
4. **Comprobaciones**: resultado de cada script y de la imagen, con lo que no se haya podido ejecutar y por qué.

No incluyas elogios ni resúmenes de lo que está bien: solo lo que hay que mirar.
