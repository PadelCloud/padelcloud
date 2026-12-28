# RabbitMQ · broker de eventos de PadelCloud

> **Pareja dueña:** P3 (Reservas). Contrato de eventos: [comunicacion.md §8](../../docs/entregas/01-diseno/comunicacion.md#8-eventos-asíncronos).

RabbitMQ arranca **ya configurado**: el usuario, el exchange, las colas, los enlaces y la cola de mensajes fallidos se crean solos al iniciar el contenedor a partir de [`definitions.template.json`](definitions.template.json). Ningún servicio tiene que crear nada.

| Fichero | Para qué |
|---|---|
| [`Dockerfile`](Dockerfile) | La imagen oficial `rabbitmq:4-management` con los tres ficheros siguientes dentro. Se construye desde la raíz del repo, igual en local, en la CI y en Kubero |
| [`definitions.template.json`](definitions.template.json) | Usuario, exchanges, colas, enlaces y DLQ. El usuario y la contraseña son huecos (`__PLACEHOLDER_RABBITMQ_USER__`, `__PLACEHOLDER_RABBITMQ_PASS__`) |
| [`entrypoint.sh`](entrypoint.sh) | Al arrancar el contenedor rellena los huecos con `RABBITMQ_USER` y `RABBITMQ_PASS` y arranca RabbitMQ |
| [`20-padelcloud.conf`](20-padelcloud.conf) | Hace que RabbitMQ cargue el `definitions.json` generado |
| [`docker-compose.yml`](docker-compose.yml) | El servicio listo para usar; los demás compose lo incluyen con `include:` |

## Arrancar

```bash
docker compose -f infra/rabbitmq/docker-compose.yml up --build
```

Si cambias algún fichero de esta carpeta, vuelve a construir la imagen (`--build`): los ficheros van dentro de ella.

- AMQP: `amqp://guest:guest@localhost:5672` (desde otro contenedor: `amqp://guest:guest@rabbitmq:5672`). Pásala en la variable `RABBITMQ_URL`.
- Panel web: http://localhost:15672 (guest / guest). Ahí se ven las colas y sus mensajes, y se pueden publicar eventos a mano (Exchanges → `padelcloud.events` → Publish message).

### Usarlo desde el compose de tu servicio (o desde el global)

**No copies el bloque: inclúyelo.** Así, si cambia la configuración (una cola nueva, otro enlace), todos la reciben sin tocar sus ficheros:

```yaml
include:
  - ../../infra/rabbitmq/docker-compose.yml   # ruta relativa desde tu compose

services:
  mi-servicio:
    environment:
      RABBITMQ_URL: amqp://guest:guest@rabbitmq:5672
    depends_on:
      rabbitmq:
        condition: service_healthy
```

- Las rutas del `build` se resuelven desde `infra/rabbitmq/`, da igual desde dónde se incluya.
- Tu compose **no puede tener otro servicio llamado `rabbitmq`**: quita el que tuvieras.
- `RABBITMQ_USER` y `RABBITMQ_PASS` se leen del entorno de la terminal o del CI, no del `.env` de tu servicio.
- Para cambiar algo solo en tu entorno (por ejemplo, los puertos), pasa una lista con un fichero de ajustes: `path: [../../infra/rabbitmq/docker-compose.yml, ./rabbitmq.override.yml]`.

## Qué hay creado

| Elemento | Nombre | Detalle |
|---|---|---|
| Exchange | `padelcloud.events` | `topic`, durable. Aquí se publican **todos** los eventos |
| Cola | `jugadores.events` | Recibe `club.creado`, `club.eliminado`, `reserva.cancelada` y `elo.actualizado` |
| Cola | `reservas.events` | Recibe `pista.*` |
| Cola | `partidos.events` | Recibe `jugador.*`, `reserva.cancelada` y `elo.actualizado` |
| Exchange de fallidos | `padelcloud.dlx` | `fanout`. Las tres colas le mandan los mensajes rechazados |
| Cola de fallidos | `padelcloud.dlq` | Donde acaban los mensajes que un consumidor no ha podido procesar |

Un evento sin consumidores (por ejemplo, `partido.jugado` o `reserva.creada`) se publica sin error, pero no se guarda en ninguna cola.

## Reglas para los servicios

**Publicar**
- Siempre en el exchange `padelcloud.events`, con el `type` del evento como routing key (`reserva.cancelada`).
- Mensajes persistentes, `contentType: 'application/json'` y `messageId` igual al `id` del evento.
- Con `amqplib`: `channel.publish('padelcloud.events', evento.type, Buffer.from(JSON.stringify(evento)), { persistent: true, contentType: 'application/json', messageId: evento.id })`.

**Consumir**
- Cada servicio consume **solo su cola** (`<servicio>.events`) con `channel.consume`.
- **No declaréis colas ni exchanges desde el código** (`assertQueue`, `assertExchange`, `bindQueue`). Ya existen, y si se declaran con argumentos distintos RabbitMQ cierra el canal con `PRECONDITION_FAILED`. Si queréis comprobar que existen al arrancar, usad `checkQueue` / `checkExchange`.
- `ack` solo después de procesar y guardar. Los reintentos (hasta 3, con la cabecera `x-retries`) y la idempotencia (`processed_events`) los programa cada consumidor. Tras el último fallo, `nack(msg, false, false)`: el mensaje va solo a `padelcloud.dlq`.

**Cambios**
- ¿Tu servicio necesita escuchar otro evento? Pide a P3 un enlace nuevo en `definitions.template.json` (y actualizad la tabla de [comunicacion.md §8](../../docs/entregas/01-diseno/comunicacion.md#8-eventos-asíncronos)).

## Credenciales

El usuario sale de las variables de entorno **`RABBITMQ_USER`** y **`RABBITMQ_PASS`**. Si no se definen, es `guest` / `guest`, válido **solo para desarrollo**.

## Despliegue en Kubero

Como el resto de servicios ([docs/infra/README.md](../../docs/infra/README.md#dockerfile-para-todas-las-parejas-kubero)), RabbitMQ es una app de Kubero construida con su Dockerfile:

- **Dockerfile:** `infra/rabbitmq/Dockerfile`, con la raíz del repo como contexto.
- **Variables:** `RABBITMQ_USER` y `RABBITMQ_PASS` con las credenciales de producción. Con ellas, `guest` deja de existir.
- **Puertos:** 5672 (AMQP) solo en la red interna. El panel (15672), si se expone, mejor protegido; nunca el 5672 a internet.
- **Servicios:** su `RABBITMQ_URL` es `amqp://<usuario>:<contraseña>@<host interno de rabbitmq>:5672`.
- **Persistencia:** los mensajes viven en `/var/lib/rabbitmq`. Si Kubero no le da un volumen, un reinicio pierde los mensajes pendientes (la topología no, porque se vuelve a cargar al arrancar).

> ¿Por qué no basta con `RABBITMQ_DEFAULT_USER` / `RABBITMQ_DEFAULT_PASS` de la imagen? Porque RabbitMQ las ignora cuando carga definiciones al arrancar: sin un usuario en el fichero, nadie podría conectarse. Por eso el usuario va en la plantilla y `entrypoint.sh` lo rellena.

## Decisiones

| Decisión | Alternativa | Motivo |
|---|---|---|
| Topología en un fichero de definiciones cargado al arrancar | Que cada servicio declare sus colas | Una sola fuente de verdad; ningún servicio depende de que otro haya arrancado antes |
| Usuario en una plantilla rellenada con variables de entorno al arrancar | Usuario fijo en el fichero · `RABBITMQ_DEFAULT_USER` | Sin contraseñas en el repositorio; las variables de la imagen no funcionan con definiciones |
| Imagen propia (`Dockerfile` desde la raíz) con los ficheros dentro | Montarlos con volúmenes en el compose · addon de Kubero | Kubero no usa compose: solo construye Dockerfiles. Así la misma imagen sirve en local, en la CI y en producción |
| Configuración en `conf.d/20-padelcloud.conf` | Sustituir `rabbitmq.conf` | Se conserva la configuración de la imagen, que permite a `guest` conectarse desde otros contenedores |
| `padelcloud.dlx` de tipo `fanout` | `topic` | Todos los fallidos van a la misma cola, sin enlaces por evento; la routing key original se conserva en el mensaje |
| Colas clásicas durables | Colas quorum | Un único nodo: las quorum no aportan nada aquí y su límite de entregas interferiría con los reintentos propios (`x-retries`) |
