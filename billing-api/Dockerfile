FROM composer:2 AS vendor
WORKDIR /app
COPY composer.json composer.lock ./
RUN composer install --no-dev --no-interaction --prefer-dist --optimize-autoloader --no-scripts

FROM php:8.4-fpm-alpine
RUN apk add --no-cache \
    fcgi \
    freetype-dev \
    libjpeg-turbo-dev \
    libpng-dev \
    libxml2-dev \
    oniguruma-dev \
    sqlite-dev \
  && docker-php-ext-configure gd --with-freetype --with-jpeg \
  && docker-php-ext-install -j$(nproc) bcmath dom gd mbstring pcntl pdo_mysql pdo_sqlite xml

WORKDIR /var/www/html
COPY --chown=www-data:www-data . .
COPY --from=vendor --chown=www-data:www-data /app/vendor ./vendor
COPY --chmod=0755 docker/entrypoint.sh /usr/local/bin/wptech-billing-entrypoint
COPY --chmod=0755 docker/fpm-healthcheck.sh /usr/local/bin/wptech-billing-fpm-healthcheck
RUN sed -i 's/\r$//' /usr/local/bin/wptech-billing-entrypoint /usr/local/bin/wptech-billing-fpm-healthcheck

RUN mkdir -p \
    storage/app/private/billing/invoices \
    storage/framework/cache/data \
    storage/framework/sessions \
    storage/framework/views \
    storage/logs \
    bootstrap/cache \
  && chown -R www-data:www-data storage bootstrap/cache \
  && chmod -R 0750 storage bootstrap/cache

USER www-data
EXPOSE 9000
ENTRYPOINT ["/usr/local/bin/wptech-billing-entrypoint"]
CMD ["php-fpm", "-F"]
