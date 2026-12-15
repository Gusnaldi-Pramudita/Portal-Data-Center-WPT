FROM nginxinc/nginx-unprivileged:1.27-alpine

COPY --chown=101:101 docker/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY --chown=101:101 public /var/www/html/public

USER 101
EXPOSE 8080
