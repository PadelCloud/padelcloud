# RabbitMQ de PadelCloud: la imagen oficial + la topología y el arranque propios.
# Se construye con la raíz del repo como contexto (docs/infra/README.md), igual en local,
# en la CI y en Kubero:  docker build -f infra/rabbitmq/Dockerfile -t rabbitmq-padelcloud .
FROM rabbitmq:4-management

COPY infra/rabbitmq/definitions.template.json /etc/rabbitmq/definitions.template.json
COPY infra/rabbitmq/20-padelcloud.conf /etc/rabbitmq/conf.d/20-padelcloud.conf
COPY infra/rabbitmq/entrypoint.sh /usr/local/bin/padelcloud-entrypoint.sh

EXPOSE 5672 15672
# Sano solo cuando los puertos aceptan conexiones (y las definiciones ya están cargadas):
# `ping` responde antes y un servicio con depends_on podría conectarse demasiado pronto.
HEALTHCHECK --interval=5s --timeout=10s --start-period=20s --retries=20 \
  CMD rabbitmq-diagnostics -q check_port_connectivity

# Genera las definiciones con RABBITMQ_USER / RABBITMQ_PASS y arranca RabbitMQ.
ENTRYPOINT ["sh", "/usr/local/bin/padelcloud-entrypoint.sh"]
