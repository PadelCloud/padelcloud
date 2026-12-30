# Grafana de PadelCloud: la imagen oficial con la fuente de datos y los paneles dentro.
# Se construye con la raíz del repo como contexto (docs/infra/README.md), igual en local,
# en la CI y en Kubero:  docker build -f infra/monitoring/grafana/Dockerfile -t grafana-padelcloud .
FROM grafana/grafana:11.6.0

COPY infra/monitoring/grafana/provisioning /etc/grafana/provisioning
# Fuera de /var/lib/grafana: si Kubero (o el compose) monta ahí un volumen para los datos, no los tapa.
COPY infra/monitoring/grafana/dashboards /etc/grafana/dashboards

ENV PROMETHEUS_URL=http://prometheus:9090

EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=5s --start-period=20s --retries=10 \
  CMD wget -q -O /dev/null http://localhost:3000/api/health || exit 1
