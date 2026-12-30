#!/bin/sh
# Genera /etc/prometheus/prometheus.yml a partir de la plantilla con la dirección (host:puerto) de cada
# servicio, que sale de <SERVICIO>_TARGET o, si no viene, del nombre del compose global. Después arranca
# Prometheus con los argumentos del CMD. Lo usa infra/monitoring/prometheus/Dockerfile.
set -eu

# Escapa un valor para la sustitución de sed (\ & |).
escape() {
  printf '%s' "$1" | sed -e 's/[\\&|]/\\&/g'
}

sed -e "s|__PLACEHOLDER_GATEWAY_TARGET__|$(escape "${GATEWAY_TARGET:-gateway:8080}")|" \
    -e "s|__PLACEHOLDER_JUGADORES_TARGET__|$(escape "${JUGADORES_TARGET:-jugadores:3000}")|" \
    -e "s|__PLACEHOLDER_CLUBES_TARGET__|$(escape "${CLUBES_TARGET:-clubes:3000}")|" \
    -e "s|__PLACEHOLDER_RESERVAS_TARGET__|$(escape "${RESERVAS_TARGET:-reservas:3000}")|" \
    -e "s|__PLACEHOLDER_PARTIDOS_TARGET__|$(escape "${PARTIDOS_TARGET:-partidos:3000}")|" \
    -e "s|__PLACEHOLDER_RABBITMQ_TARGET__|$(escape "${RABBITMQ_TARGET:-rabbitmq:15692}")|" \
    /etc/prometheus/prometheus.template.yml > /etc/prometheus/prometheus.yml

exec /bin/prometheus "$@"
