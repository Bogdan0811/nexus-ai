# NEXUS AI — сайт, Bank API (PHP + SQLite) и серверные функции api/*.php в одном контейнере.
#   docker compose up --build   →  http://localhost:8080/stage.html
# Секреты не попадают в образ (.dockerignore): ключи — только через переменные окружения (.env, см. .env.example).
FROM php:8.3-apache

# В официальном образе уже есть pdo_sqlite, curl, mbstring, openssl. Включаем .htaccess (красивые адреса Bank API).
RUN a2enmod rewrite headers \
 && sed -ri 's#(<Directory /var/www/>[^<]*)AllowOverride None#\1AllowOverride All#' /etc/apache2/apache2.conf \
 && php -m | grep -qi pdo_sqlite

WORKDIR /var/www/html
COPY . .

# Данные Bank API — вне корня сайта, в томе; кэш озвучки и комнаты связи — в api/
ENV NEXUS_DATA_DIR=/var/lib/nexus NEXUS_STORE=sqlite
RUN mkdir -p /var/lib/nexus api/tts-cache api/relay-data \
 && chown -R www-data:www-data /var/lib/nexus api/tts-cache api/relay-data
VOLUME ["/var/lib/nexus"]

HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD php -r 'exit(strpos(@file_get_contents("http://127.0.0.1/bank-api/v1/index.php?route=/health"), "\"ok\"") === false ? 1 : 0);'

EXPOSE 80
