# Monitorización · Prometheus + Grafana de PadelCloud

> **Pareja dueña:** P4 (Partidos/Ranking). Decisiones en [docs/infra/README.md](../../docs/infra/README.md#2-decisiones-tomadas).

**Prometheus** recoge cada 15 s las métricas (`GET /metrics`) de todos los servicios y **Grafana** las muestra en paneles. Los dos arrancan **ya configurados**: Grafana viene conectado a Prometheus y carga solo los paneles de esta carpeta.

| Fichero | Para qué |
|---|---|
| [`prometheus/prometheus.template.yml`](prometheus/prometheus.template.yml) | Qué servicios se vigilan y cada cuánto. Las direcciones se rellenan al arrancar ([abajo](#en-kubero)) |
| [`prometheus/entrypoint.sh`](prometheus/entrypoint.sh) | Genera `prometheus.yml` con las direcciones de las variables `<SERVICIO>_TARGET` y arranca Prometheus |
| [`prometheus/Dockerfile`](prometheus/Dockerfile) | Imagen oficial `prom/prometheus` con esa configuración dentro |
| [`grafana/provisioning/`](grafana/provisioning/) | Conecta Grafana a Prometheus y le dice dónde están los paneles |
| [`grafana/dashboards/`](grafana/dashboards/) | **Los paneles** (un JSON por panel). Aquí añade cada pareja el suyo |
| [`grafana/Dockerfile`](grafana/Dockerfile) | Imagen oficial `grafana/grafana` con lo anterior dentro. Los paneles van en `/etc/grafana/dashboards`, fuera de `/var/lib/grafana`, para que un volumen montado ahí no los tape |
| [`docker-compose.yml`](docker-compose.yml) | Los dos servicios listos para usar; el compose global los incluye con `include:` |

Las imágenes se construyen desde la raíz del repo, igual en local, en la CI y en Kubero.

## Arrancar

Con toda la aplicación (lo normal):

```bash
docker compose -f infra/docker-compose.yml up --build
```

Solo la monitorización (los servicios saldrán como DOWN):

```bash
docker compose -f infra/monitoring/docker-compose.yml up --build
```

| Qué | URL | Para qué |
|---|---|---|
| Prometheus | http://localhost:9090 | **Status → Targets**: qué servicios responden (UP) y cuáles no (DOWN) |
| Grafana | http://localhost:3001 (admin / admin) | Paneles en **Dashboards → PadelCloud** |

Si cambias algún fichero de esta carpeta, vuelve a construir con `--build`: los ficheros van dentro de las imágenes.

## Qué se vigila

| Servicio | Dirección por defecto (compose) | Variable para cambiarla | Pareja |
|---|---|---|---|
| `gateway` | `gateway:8080/metrics` | `GATEWAY_TARGET` | P1 |
| `jugadores` | `jugadores:3000/metrics` | `JUGADORES_TARGET` | P1 |
| `clubes` | `clubes:3000/metrics` | `CLUBES_TARGET` | P2 |
| `reservas` | `reservas:3000/metrics` | `RESERVAS_TARGET` | P3 |
| `partidos` | `partidos:3000/metrics` | `PARTIDOS_TARGET` | P4 |
| `rabbitmq` | `rabbitmq:15692/metrics` (plugin de la imagen) | `RABBITMQ_TARGET` | P3 |

Cada serie lleva la etiqueta **`service`** con el nombre del servicio. Úsala en las consultas de Grafana, por ejemplo: `sum by (service) (rate(http_requests_total[1m]))`.

### En Kubero

Allí los servicios no se llaman como en el compose. Cada dirección se pone como `host:puerto`, sin `http://` ni `/metrics`, en una variable de la app de Prometheus en Kubero. Por ejemplo:

```
CLUBES_TARGET=clubes-kuberoapp.padelcloud-stage.svc.cluster.local:80
```

Las que no se pongan usan el valor del compose. Para ver qué ha quedado, mira **Status → Targets** o `/etc/prometheus/prometheus.yml` dentro del contenedor.

- `RABBITMQ_TARGET` necesita que el servicio de RabbitMQ en Kubero exponga el puerto **15692** (el de sus métricas), no solo el 5672.

Variables de la app de **Grafana** en Kubero:

| Variable | Para qué | Si no se pone |
|---|---|---|
| `PROMETHEUS_URL` | Dirección de Prometheus, **con** `http://` y puerto (p. ej. `http://prometheus-kuberoapp.padelcloud-stage.svc.cluster.local:80`) | Busca `http://prometheus:9090` y los paneles salen vacíos |
| `GF_SECURITY_ADMIN_PASSWORD` | Contraseña del usuario `admin`. **Obligatoria en la nube**, como secreto de Kubero, nunca en el repo | Se queda `admin` / `admin`, accesible para cualquiera |
| `GF_SECURITY_ADMIN_USER` | Nombre del administrador | `admin` |

Grafana solo usa la contraseña **la primera vez que arranca** con el volumen vacío: si se cambia después, hay que cambiarla también desde Grafana (**Administration → Users**) o con `grafana cli admin reset-admin-password`.

Los datos de Grafana (usuarios, preferencias) se pueden guardar en un volumen en `/var/lib/grafana`, y los paneles siguen apareciendo.

## Paneles

| Panel | Fichero | Qué enseña |
|---|---|---|
| **PadelCloud · general** | [`general.json`](grafana/dashboards/general.json) | Si cada servicio responde a Prometheus; peticiones, errores 5xx y latencia p95 por servicio; throttling del gateway (429); los circuit breakers de todos los servicios y las llamadas a dependencias que fallan; eventos publicados, fallidos y en la DLQ, y mensajes en las colas de RabbitMQ; y un resumen de negocio (cancelaciones por lluvia, altas de clubes, torneos y emails) |
| Jugadores (P1) | [`jugadores.json`](grafana/dashboards/jugadores.json) | El de Jugadores |
| Reservas (P3) | [`reservas.json`](grafana/dashboards/reservas.json) | El de Reservas |
| Partidos (P4) | [`partidos.json`](grafana/dashboards/partidos.json) | API, saga de torneos, ELO con la Lambda de Ranking, Reservas y SPACE, eventos y proceso ([docs/partidos «Métricas (T50)»](../../docs/partidos/README.md#métricas-t50)) |

El general lee las métricas comunes (`http_*`, `eventos_*`, `dependencia_*`, `circuito_estado`) de todos los servicios, así que una pareja que las use aparece en él sin tocarlo. Las métricas por dependencia van con los nombres que estrenó Clubes: `dependencia_llamadas_total { dependencia, resultado }` (`caida` y `rechazada` son los fallos que enseña), `dependencia_duracion_segundos { dependencia }` y `circuito_estado { dependencia }` (0 cerrado, 1 semiabierto, 2 abierto). `sendgrid_circuito_estado` (Jugadores) también sale en los circuit breakers.

## Para cada pareja

**1. Que Prometheus lea tu servicio.** Expón `GET /metrics` con `prom-client` (ejemplo: [services/jugadores/src/middlewares/metrics.js](../../services/jugadores/src/middlewares/metrics.js)) y añade tu servicio al compose global con el nombre de la tabla y el puerto 3000. No hace falta tocar nada aquí.

Para que el panel general funcione igual con todos, usad los **mismos nombres de métricas HTTP** que Jugadores y el gateway:

| Métrica | Tipo | Etiquetas |
|---|---|---|
| `http_requests_total` | Counter | `method`, `route`, `status` |
| `http_request_duration_seconds` | Histogram | `method`, `route`, `status` |

Las métricas propias de cada servicio (por ejemplo, reservas canceladas por lluvia) llevan el nombre que queráis. Si tenéis circuit breakers o llamadas a otros servicios, usad los nombres por dependencia de [Paneles](#paneles) y saldrán también en el general.

**2. Tu panel de Grafana** (avanzada (j): cada pareja necesita **uno propio**):

1. Créalo en http://localhost:3001 con la fuente de datos `Prometheus`.
2. **Share → Export → Export as JSON** (sin marcar «Export for sharing externally»).
3. Guárdalo como `infra/monitoring/grafana/dashboards/<servicio>.json` y ábrelo en un PR.
4. Tras `up --build` aparece en **Dashboards → PadelCloud**.
