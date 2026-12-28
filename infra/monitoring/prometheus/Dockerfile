# Prometheus de PadelCloud: la imagen oficial con nuestra configuración dentro.
# Se construye con la raíz del repo como contexto (docs/infra/README.md), igual en local,
# en la CI y en Kubero:  docker build -f infra/monitoring/prometheus/Dockerfile -t prometheus-padelcloud .
FROM prom/prometheus:v3.5.0

COPY infra/monitoring/prometheus/prometheus.template.yml /etc/prometheus/prometheus.template.yml
COPY infra/monitoring/prometheus/entrypoint.sh /usr/local/bin/padelcloud-entrypoint.sh

EXPOSE 9090
HEALTHCHECK --interval=10s --timeout=5s --start-period=10s --retries=10 \
  CMD wget -q -O /dev/null http://localhost:9090/-/ready || exit 1

# Genera prometheus.yml con las direcciones de las variables <SERVICIO>_TARGET y arranca Prometheus.
# Al cambiar el ENTRYPOINT se pierde el CMD de la imagen: se repiten sus argumentos.
ENTRYPOINT ["sh", "/usr/local/bin/padelcloud-entrypoint.sh"]
CMD ["--config.file=/etc/prometheus/prometheus.yml", "--storage.tsdb.path=/prometheus"]
