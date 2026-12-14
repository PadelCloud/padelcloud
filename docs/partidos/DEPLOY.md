# Despliegue de Partidos y la monitorización

> **Para:** P1 (despliegue en Kubero) · **De:** P4 (Jesús Villalba y Juan Ramírez)
>
> **Estado (14 dic 2026):** el servicio arranca y responde en `/health` y `/metrics`, pero aún no tiene rutas de negocio: `/api/v1/partidos` y `/api/v1/torneos` dan 404. El código está en `dev`, todavía no en `main`.

## Resumen

Son **tres apps de Kubero**. Todas se construyen con la **raíz del repo como contexto**.

| App | Dockerfile | Puerto | Comprobación | ¿Pública? |
|---|---|---|---|---|
| `partidos` | `services/partidos/Dockerfile` | 3000 | `/health` | No, solo a través del gateway |
| `prometheus` | `infra/monitoring/prometheus/Dockerfile` | 9090 | `/-/ready` | No: no tiene contraseña |
| `grafana` | `infra/monitoring/grafana/Dockerfile` | 3000 | `/api/health` | Opcional, con la contraseña cambiada |

Dos avisos antes de empezar:

- ⚠️ **`JWT_PUBLIC_KEY` va sin comillas.** En `.env.example` las lleva, pero en Kubero pasarían a formar parte del valor y el servicio no arrancaría ([detalle](#jwt_public_key)).
- ⚠️ **`PORT` se queda en 3000.** Lo más sencillo es no definirla. El `HEALTHCHECK` de la imagen y Prometheus usan el 3000 fijo.

Ranking no va en Kubero: será una Lambda de AWS que desplegamos nosotros.

## Partidos

### Variables de entorno

**Hacen falta ya.** Todas son obligatorias menos `PORT`: si falta una, el servicio no arranca y el log dice cuál es. Las tres últimas lo son desde la [PR #83](https://github.com/PadelCloud/padelcloud/pull/83); ponedlas ya aunque no esté fusionada, porque no molestan.

| Variable | Para qué sirve | ¿Secreta? | Valor |
|---|---|---|---|
| `MONGO_URL` | Conexión a la base de datos de Partidos | **Sí**: lleva usuario y contraseña | `mongodb+srv://<usuario>:<contraseña>@<cluster>/partidos`. **Por decidir** quién la da ([pregunta abierta](#preguntas-abiertas)) |
| `JWT_PUBLIC_KEY` | Validar los tokens que emite Jugadores | No: es una clave pública | La pública de **producción**, la misma que en el gateway. No la de `.env.example`, que es de desarrollo |
| `INTERNAL_KEY` | Identificar a Partidos ante Reservas cuando un jugador se une a una reserva | **Sí** | Aleatoria, por ejemplo `openssl rand -hex 32`. **El mismo valor en Partidos y en Reservas** |
| `PORT` | Puerto del servicio | No | Opcional. Sin definir, es 3000 |
| `RESERVAS_URL` | Llamar a Reservas por la red interna | No | `http://<host interno de reservas>:3000`, **sin barra final** |
| `RANKING_URL` | Llamar a la Lambda de Ranking | No | La URL de la Lambda, **sin barra final** (AWS la da con ella). Os la pasamos nosotros. Hasta que exista, vale una provisional: `http://ranking.invalid` |
| `RANKING_API_KEY` | Autenticarse en la Lambda | **Sí** | Os la pasamos nosotros. Hasta que exista la Lambda, vale cualquier texto |

`NODE_ENV=production` ya viene en la imagen.

**Harán falta más adelante.** El código todavía no las lee, así que no hay que ponerlas aún. Avisaremos en la PR que empiece a usar cada una.

| Variable | Para qué servirá | ¿Secreta? | Valor |
|---|---|---|---|
| `RABBITMQ_URL` | Publicar y recibir eventos | **Sí**: lleva usuario y contraseña | `amqp://<usuario>:<contraseña>@<host interno de rabbitmq>:5672` |
| `SPACE_URL` | Consultar el plan del club | No | La da P2. Nombre propuesto en la PR #41, sin fusionar |
| `SPACE_API_KEY` | Autenticarse en SPACE | **Sí** | La da P2. Nombre propuesto en la PR #41, sin fusionar |

Los secretos van solo en Kubero. Nunca en el repo, en una issue ni en una PR.

### `JWT_PUBLIC_KEY`

En una sola línea, con los `\n` escritos tal cual y **sin comillas** al principio ni al final:

```text
✅  -----BEGIN PUBLIC KEY-----\nMIIB…\n-----END PUBLIC KEY-----
❌  "-----BEGIN PUBLIC KEY-----\nMIIB…\n-----END PUBLIC KEY-----"
```

Con comillas o cortada, el servicio se para al arrancar con este error:

```text
JWT_PUBLIC_KEY no es una clave pública PEM válida
```

En el gateway tampoco puede llevar comillas. Allí no se comprueba al arrancar: con la clave mal puesta, todas las peticiones con token darían 401.

### Dependencias

| Dependencia | ¿Cuándo? | Si no está |
|---|---|---|
| MongoDB | Ya | Al arrancar, reintenta 30 s y se para. Si se cae después, `/health` da 503 |
| Reservas y la Lambda de Ranking | Más adelante, pero sus variables hacen falta ya | El servicio arranca igual. Cuando haya rutas que las usen, esas peticiones darán 503 |
| RabbitMQ y SPACE | Más adelante | Hoy no afecta |

Partidos no llama a Jugadores: valida los tokens con la clave pública.

### Endpoints técnicos

| Ruta | Respuesta |
|---|---|
| `GET /health` | **200** si hay conexión con Mongo: `{"status":"ok","service":"partidos","version":"0.1.0","checks":{"mongo":"ok"}}`<br>**503** si no la hay: `"status":"degraded"` y `"mongo":"down"` |
| `GET /metrics` | **200** con las métricas en formato Prometheus |

Ninguna pide token. Son para la red interna; el gateway no tiene que publicarlas.

Si configuráis sondas, usad `/health` para decidir si el servicio **recibe tráfico** (*readiness*), no para reiniciarlo (*liveness*): si se cae Mongo, reiniciar Partidos no lo arregla.

### En el gateway

| Variable del gateway | Valor | ¿Cuándo? |
|---|---|---|
| `PARTIDOS_URL` | `http://<host interno de partidos>:3000` | Ya. Sirve para `/partidos` y `/torneos` |
| `RANKING_URL` | La URL de la Lambda | Más adelante |

## Prometheus

No necesita variables. Cada 15 s lee `/metrics` de estas direcciones, escritas en [`prometheus.yml`](../../infra/monitoring/prometheus/prometheus.yml):

`gateway:8080` · `jugadores:3000` · `clubes:3000` · `reservas:3000` · `partidos:3000` · `rabbitmq:15692`

⚠️ **Necesitamos que nos confirméis los nombres internos en Kubero.** Esos son los del compose. Si en Kubero son otros, los servicios saldrán como DOWN y tendremos que cambiar el fichero.

El histórico se guarda en `/prometheus`. Sin un volumen ahí, se pierde al reiniciar.

## Grafana

| Variable | Para qué sirve | ¿Secreta? | ¿Cuándo? |
|---|---|---|---|
| `GF_SECURITY_ADMIN_PASSWORD` | Contraseña del administrador. Si no se define, es `admin` | **Sí** | Ya |
| `GF_SECURITY_ADMIN_USER` | Usuario administrador. Si no se define, es `admin` | No | Opcional |
| `PROMETHEUS_URL` | Dirección de Prometheus. En la imagen es `http://prometheus:9090` | No | Solo si el nombre interno es otro |

`GRAFANA_ADMIN_USER` y `GRAFANA_ADMIN_PASSWORD` solo existen en el compose. En Kubero se usan las `GF_…`.

⚠️ **No montéis un volumen en `/var/lib/grafana`.** Los paneles van dentro de la imagen, en esa carpeta, y el volumen los taparía. Sin volumen no se pierde nada importante: los paneles y la conexión con Prometheus se cargan al arrancar.

## Comprobar que funciona

1. **Partidos:** el log dice `partidos escuchando en el puerto 3000`, y `/health` da 200 desde la red interna.
2. **Gateway:** `GET /api/v1/partidos` con un token válido da 404 con `"message":"El recurso no existe"`. Es lo correcto hasta que fusionemos las rutas. Un 503 indica que falta `PARTIDOS_URL` en el gateway o que no llega a Partidos.
3. **Prometheus:** en *Status → Targets*, `partidos` sale como UP.
4. **Grafana:** se entra con la contraseña nueva. La carpeta de paneles aún está vacía.

## Preguntas abiertas

- [ ] **¿Quién crea el cluster de MongoDB Atlas y pasa la `MONGO_URL`?** No nos consta que exista todavía. En [docs/ranking](../ranking/README.md#2-decisiones-tomadas) solo está previsto un cluster de P4 para Ranking y Partidos. Sin base de datos, Partidos no arranca.

## Qué necesitamos de P1

- [ ] Los nombres internos de los servicios en Kubero.
- [ ] La IP de salida de Kubero, si es fija, para permitirla en MongoDB Atlas cuando exista el cluster.
- [ ] Que `INTERNAL_KEY` tenga el mismo valor en Partidos y en Reservas.
