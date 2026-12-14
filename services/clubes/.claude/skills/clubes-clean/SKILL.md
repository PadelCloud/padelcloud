---
name: clubes-clean
description: Revisión y limpieza de los cambios de una rama del microservicio Clubes antes de abrir o actualizar un PR - comprueba que no se ha tocado nada fuera de nuestras carpetas, la semántica REST, el formato de errores, las buenas prácticas que se evalúan (métodos cortos, sin código repetido, responsabilidad única), los tests, el lint y la imagen Docker. Úsala cuando se pida limpiar, repasar o dejar listo un cambio, antes de un commit final o de un PR, o con /clubes-clean.
---

# Limpieza antes del PR

Objetivo: que el PR contenga solo lo que debe, dentro de nuestras carpetas, y que pase los criterios con los que se evalúa el proyecto. Esta revisión **no añade funcionalidad ni cambia comportamiento**: si encuentras un fallo de lógica, lo señalas y preguntas antes de reescribir.

## 1. Qué ha cambiado

```bash
git fetch origin dev
git status --short
git diff --name-only origin/dev...HEAD
```

Trabaja sobre esa lista más lo que esté sin confirmar. No revises ni «mejores» ficheros que la rama no toca.

## 2. Alcance (bloqueante)

Cada ruta de la lista debe empezar por una de estas (las de P2 en `.github/CODEOWNERS`):

- `services/clubes/`
- `infra/pricing/`
- `docs/clubes/`
- `frontend/src/features/clubes/`
- `.github/workflows/clubes.yml`

Si hay una sola ruta fuera, **para**: enséñala y no la arregles por tu cuenta.

- Si es de otra pareja (`services/<otro>/`, `gateway/`, `infra/rabbitmq/`, `infra/monitoring/`, sus `docs/` o sus `features/`): hay que deshacerla.
- Si es compartida (`infra/docker-compose.yml`, workflows comunes, resto de `frontend/src/`, `docs/entregas/`, `CLAUDE.md` raíz): propón sacarla a un PR aparte para que la revise su dueño.

Comprueba además:

- La rama sale de `dev` y se llama `clubes/<feat|fix|docs|test|chore>/<descripcion>`.
- El PR trata un solo tema (una issue). Si mezcla dos, propón dividirlo.
- No se han cambiado contratos compartidos (ruta que llama Reservas, `data` de los eventos `club.*` y `pista.*`, nombres del pricing) sin que esté apuntado en `docs/clubes/README.md` §4.

## 3. Lo que no debe entrar

Busca en el diff y elimina:

- Secretos, claves o URLs con credenciales; ficheros `.env`.
- `console.log` de depuración, código comentado, `TODO` sin issue, `test.only` y `describe.only`, tests desactivados con `skip` sin motivo.
- Ficheros generados o ajenos al cambio (`coverage/`, `dist/`, capturas, notas).
- Dependencias añadidas a `package.json` que no se usan, o que no están en el stack acordado y no se han justificado.
- Cambios de formato en líneas que el PR no necesitaba tocar.

## 4. Diseño (lo que se evalúa por encima del 5)

Revisa cada fichero cambiado de `src/`:

| Criterio | Señal de que falla | Arreglo |
|---|---|---|
| Métodos cortos | Función de más de unas 30 líneas o con varios niveles de anidamiento | Extraer funciones con nombre |
| Sin código repetido | El mismo bloque en dos controladores, validación o mapeo copiado | Una función común dentro del servicio |
| Responsabilidad única | Controlador con lógica de negocio o con llamadas a Mongoose; servicio que conoce `req` o `res` | Mover a la capa correcta |
| Llamadas salientes | `axios`, SDK de AWS o SPACE usados fuera de `src/clients/` | Mover al cliente, con timeout y circuit breaker |
| Nombres | Dominio en inglés o código en español mezclados | Dominio en español, el resto en inglés |
| Configuración | `process.env` leído fuera de `src/config/`; valores mágicos | Centralizar |

Si un arreglo de esta tabla supone tocar más de lo que cambió la rama, no lo hagas: apúntalo en el informe.

## 5. API

Para cada endpoint nuevo o modificado:

- `POST` → `201` + cabecera `Location` + recurso. `PUT` reemplaza el recurso completo → `200`. `DELETE` → `204` y el `GET` posterior da `404`. `GET` no escribe nada.
- Id mal formado → `400 INVALID_ID`; inexistente → `404 NOT_FOUND`.
- Errores con `{ error, message, details, requestId }` y un código del catálogo. Sin trazas ni mensajes de Mongo.
- Rutas protegidas con `authenticate` y comprobación de dueño; las públicas son solo los `GET` de clubes y pistas (no `GET /clubes/{id}/suscripcion`, que es solo del `admin_club` de ese club), `/health`, `/metrics` y `/api/v1/docs`.
- Límites y funcionalidades del plan consultados con el cliente de SPACE; SPACE caído → `503`, nunca se deja pasar.
- Eventos publicados después de guardar, con el `data` exacto del contrato.
- `openapi.yaml` refleja rutas, parámetros, cuerpos y todos los códigos de respuesta.

## 6. Tests

- Cada función no trivial tiene escenario positivo y negativo.
- Los clientes externos (SPACE, Google Maps, S3, broker) van mockeados en `tests/component/`.
- Los tests comprueban comportamiento (código de estado, cuerpo, evento publicado), no detalles internos.
- Los nombres de los tests describen el caso en español: «devuelve 403 si el club supera maxPistas».
- Cada `feat` tiene sus tests escritos antes (el commit `test(...)` va antes que el `feat(...)`, ver `/clubes-alcance` §7). Si no es así, se indica en el informe.

## 7. Comprobaciones

En cada carpeta nuestra que toque la rama (`services/clubes/`, `infra/pricing/mock/`, `frontend/`):

1. Ejecuta, desde esa carpeta, **todos** los scripts de lint, test y build que defina su `package.json` (`lint`, `test`, `test:*`, `build`, los que existan). No pidas scripts que la carpeta no tiene.
2. Construye su `Dockerfile` desde la raíz del repo (el contexto de build es la raíz, ver `docs/infra/README.md`):

```bash
docker build -f <carpeta>/Dockerfile .
```

**Cualquier fallo bloquea el PR**, también si ya fallaba en `dev` o si una comprobación no se ha podido ejecutar (por ejemplo, Docker no está arrancado). Arregla lo que sea consecuencia del cambio de la rama; lo demás se para y se avisa.

## 8. Commits y PR

- Conventional Commits con scope: `feat(clubes): …`, `fix(clubes): …`, `test(clubes): …`, `feat(pricing): …`, `docs(clubes): …`.
- Los commits llevan la autoría de quien ha hecho el trabajo. No reescribas el historial de commits ya subidos ni cambies su autor.
- Descripción del PR: qué hace, issue que cierra (`Closes #N`), cómo probarlo y qué queda fuera.
- No hagas push ni abras el PR si no te lo han pedido.

## 9. Informe

Termina con un resumen corto:

1. **Veredicto**: listo para PR, o qué lo bloquea (cualquier comprobación del §7 en rojo o sin ejecutar).
2. **Arreglado en esta pasada**: lista breve.
3. **Pendiente de decisión**: fallos de lógica, cambios de contrato o refactors que exceden la rama.
4. **Comprobaciones**: resultado de lint, tests e imagen, con lo que no se haya podido ejecutar.
