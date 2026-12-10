#!/bin/sh
# Genera /etc/rabbitmq/definitions.json a partir de la plantilla, con el usuario y la
# contraseña de las variables RABBITMQ_USER y RABBITMQ_PASS (guest/guest si no vienen),
# y arranca RabbitMQ con el entrypoint normal de la imagen. Lo usa infra/rabbitmq/Dockerfile.
# Así ninguna contraseña real vive en el repositorio.
set -eu

USER_NAME="${RABBITMQ_USER:-guest}"
USER_PASS="${RABBITMQ_PASS:-guest}"

# Escapa un valor para meterlo en un string JSON (\ y ") y después para la sustitución de sed (\ & |).
escape() {
  printf '%s' "$1" | sed -e 's/[\\"]/\\&/g' -e 's/[\\&|]/\\&/g'
}

sed -e "s|__PLACEHOLDER_RABBITMQ_USER__|$(escape "$USER_NAME")|g" \
    -e "s|__PLACEHOLDER_RABBITMQ_PASS__|$(escape "$USER_PASS")|g" \
    /etc/rabbitmq/definitions.template.json > /etc/rabbitmq/definitions.json

exec docker-entrypoint.sh rabbitmq-server
