# Monitorización · Prometheus + Grafana de PadelCloud

> **Pareja dueña:** P4 (Partidos/Ranking). Decisiones en [docs/infra/README.md](../../docs/infra/README.md#2-decisiones-tomadas).

**Prometheus** recoge cada 15 s las métricas (`GET /metrics`) de todos los servicios y **Grafana** las muestra en paneles. Los dos arrancan **ya configurados**: Grafana viene conectado a Prometheus y carga solo los paneles de esta carpeta.

| Fichero | Para qué |
|---|---|
| [`prometheus/prometheus.yml`](prometheus/prometheus.yml) | Qué servicios se vigilan y cada cuánto |
| [`prometheus/Dockerfile`](prometheus/Dockerfile) | Imagen oficial `prom/prometheus` con esa configuración dentro |
| [`grafana/provisioning/`](grafana/provisioning/) | Conecta Grafana a Prometheus y le dice dónde están los paneles |
| [`grafana/dashboards/`](grafana/dashboards/) | **Los paneles** (un JSON por panel). Aquí añade cada pareja el suyo |
| [`grafana/Dockerfile`](grafana/Dockerfile) | Imagen oficial `grafana/grafana` con lo anterior dentro |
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

| Servicio | Dirección | Pareja |
|---|---|---|
| `gateway` | `gateway:8080/metrics` | P1 |
| `jugadores` | `jugadores:3000/metrics` | P1 |
| `clubes` | `clubes:3000/metrics` | P2 |
| `reservas` | `reservas:3000/metrics` | P3 |
| `partidos` | `partidos:3000/metrics` | P4 |
| `rabbitmq` | `rabbitmq:15692/metrics` (plugin de la imagen) | P3 |

Cada serie lleva la etiqueta **`service`** con el nombre del servicio. Úsala en las consultas de Grafana, por ejemplo: `sum by (service) (rate(http_requests_total[1m]))`.

## Para cada pareja

**1. Que Prometheus lea tu servicio.** Expón `GET /metrics` con `prom-client` (ejemplo: [services/jugadores/src/middlewares/metrics.js](../../services/jugadores/src/middlewares/metrics.js)) y añade tu servicio al compose global con el nombre de la tabla y el puerto 3000. No hace falta tocar nada aquí.

Para que el panel general funcione igual con todos, usad los **mismos nombres de métricas HTTP** que Jugadores y el gateway:

| Métrica | Tipo | Etiquetas |
|---|---|---|
| `http_requests_total` | Counter | `method`, `route`, `status` |
| `http_request_duration_seconds` | Histogram | `method`, `route`, `status` |

Las métricas propias de cada servicio (por ejemplo, reservas canceladas por lluvia) llevan el nombre que queráis.

**2. Tu panel de Grafana** (avanzada (j): cada pareja necesita **uno propio**):

1. Créalo en http://localhost:3001 con la fuente de datos `Prometheus`.
2. **Share → Export → Export as JSON** (sin marcar «Export for sharing externally»).
3. Guárdalo como `infra/monitoring/grafana/dashboards/<servicio>.json` y ábrelo en un PR.
4. Tras `up --build` aparece en **Dashboards → PadelCloud**.
