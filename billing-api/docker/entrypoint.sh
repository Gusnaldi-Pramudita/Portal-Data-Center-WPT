#!/bin/sh
set -eu

# Ensure writable directories exist on fresh tmpfs / named volume mounts
mkdir -p \
  /var/www/html/bootstrap/cache \
  /var/www/html/storage/app/private/billing/invoices \
  /var/www/html/storage/framework/cache/data \
  /var/www/html/storage/framework/sessions \
  /var/www/html/storage/framework/views \
  /var/www/html/storage/logs

# Verify all required runtime directories are writable by non-root user
for dir in \
  /var/www/html/bootstrap/cache \
  /var/www/html/storage/app/private/billing/invoices \
  /var/www/html/storage/framework/cache/data \
  /var/www/html/storage/framework/sessions \
  /var/www/html/storage/framework/views \
  /var/www/html/storage/logs
do
  if [ ! -w "$dir" ]; then
    echo "ERROR: Runtime directory $dir is not writable by $(id -un)" >&2
    exit 1
  fi
done

# Wait for MariaDB readiness when DB_HOST is configured (never runs migrations automatically)
if [ -n "${DB_HOST:-}" ] && [ "${SKIP_DB_WAIT:-0}" != "1" ]; then
  echo "Waiting for database readiness on ${DB_HOST}:${DB_PORT:-3306}..."
  attempts=0
  max_attempts="${DB_WAIT_MAX_ATTEMPTS:-30}"
  until php -r '
    $host = getenv("DB_HOST");
    $port = getenv("DB_PORT") ?: "3306";
    $db = getenv("DB_DATABASE");
    $user = getenv("DB_USERNAME");
    $pass = getenv("DB_PASSWORD");
    try {
      new PDO("mysql:host={$host};port={$port};dbname={$db}", $user, $pass, [PDO::ATTR_TIMEOUT => 3]);
      exit(0);
    } catch (Throwable $e) {
      exit(1);
    }
  ' >/dev/null 2>&1; do
    attempts=$((attempts + 1))
    if [ "$attempts" -ge "$max_attempts" ]; then
      echo "ERROR: Database did not become ready after ${max_attempts} attempts." >&2
      exit 1
    fi
    sleep 2
  done
  echo "Database connection verified."
fi

exec "$@"
