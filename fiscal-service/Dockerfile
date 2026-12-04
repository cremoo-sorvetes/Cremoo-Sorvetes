FROM php:8.4-cli-bookworm
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates libcurl4-openssl-dev libxml2-dev libpng-dev libsqlite3-dev libonig-dev libzip-dev \
    && docker-php-ext-install curl soap gd pdo_sqlite mbstring zip \
    && rm -rf /var/lib/apt/lists/*
COPY --from=composer:2 /usr/bin/composer /usr/local/bin/composer
WORKDIR /app
COPY composer.* ./
RUN composer install --no-dev --no-interaction --prefer-dist --optimize-autoloader \
    && mkdir -p /var/lib/cremoo-fiscal && chown www-data:www-data /var/lib/cremoo-fiscal
COPY src/ src/
COPY assets/ assets/
USER www-data
EXPOSE 8080
CMD ["php", "-S", "0.0.0.0:8080", "src/index.php"]
