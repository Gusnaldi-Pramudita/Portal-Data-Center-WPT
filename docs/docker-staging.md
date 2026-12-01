# WPTech Docker Staging Preparation

This file documents preparation only. It does not deploy containers or create databases.

## Prerequisites

- Docker Engine and Docker Compose are available on the staging server.
- The external network `wptech_db_network` exists.
- The external network `wptech_proxy_network` exists and the existing Nginx Proxy Manager container is attached to it.
- The staging backend's `TRUST_PROXY` value is set to the NPM container's stable IP address on `wptech_proxy_network` (prefer a single IP over a subnet).
- MariaDB is reachable as `wptech-mariadb:3306` only through that network.
- A dedicated staging database and staging database user already exist.
- The existing `sessions` table is separate from the production `wptech_portal.sessions` table.
- The staging database credentials are provided through Portainer secrets or environment variables.
- No real customer data is copied into the staging volume.

## Secrets

Use `.env.staging.example` as a non-secret template. Never copy a real password or secret into Git.

Before starting the stack:

```powershell
Copy-Item .env.staging.example .env.staging
```

Fill `.env.staging` on the deployment host only.

## Build locally

Docker must be available on the build host:

```powershell
docker build -t wptech-data-center-backend:staging .
```

The expected build context is the repository root.

## Build and start on the staging server

After explicit deployment approval:

```powershell
docker compose --env-file .env.staging -f docker-compose.staging.yml build
docker compose --env-file .env.staging -f docker-compose.staging.yml up -d
```

The compose template does not publish a host port. It only exposes the backend to its Docker networks. The NPM proxy host must target `wptech-backend-staging:3000` on `wptech_proxy_network`. NPM must overwrite `X-Forwarded-Proto` with its own `$scheme` value; confirm the generated proxy configuration uses `proxy_set_header X-Forwarded-Proto $scheme;` and has no custom client-controlled override. The application trusts forwarded protocol information only from the configured `TRUST_PROXY` address/CIDR.

The upstream NPM default proxy-host template sets `X-Forwarded-Proto` from `$scheme`; the live NPM version and any Advanced/custom configuration are not managed by this repository, so verify its generated configuration before enabling staging access.

## Staging database setup

The dedicated staging database, user, and `sessions` table are out of scope for automatic application startup. Create them manually only after approval.

Required session table columns:

- `session_id VARCHAR(128) PRIMARY KEY`
- `expires INT UNSIGNED NOT NULL`
- `data MEDIUMTEXT`

Do not point `SESSION_DB_NAME` at `wptech_portal`.
Do not use `wptech_app` if it is the production credential.
Do not publish MariaDB port 3306.

## Persistent staging data

The template uses the named volume `wptech_staging_data` mounted at `/app/data`.

The application can write:

- `/app/data/portal.json`
- `/app/data/reports/`
- `/app/data/email-settings.json`

Do not mount a production portal JSON file or production report directory into the staging container.
The container root filesystem is read-only; only `/app/data` and the bounded `/tmp` tmpfs are writable. Linux capabilities are dropped, privilege escalation is disabled, and Docker JSON logs rotate at the configured size/count. Validate these restrictions against the release's runtime writes before enabling traffic.

For a new staging volume, let the application initialize synthetic demo data only in development/test; production with `NODE_ENV=production` requires `ADMIN_EMAIL` and `ADMIN_PASSWORD`.

## Verification before enabling public access

1. Confirm `wptech-backend-staging` is connected to both `wptech_db_network` and `wptech_proxy_network`, with no published host port.
2. Confirm DNS resolves `wptech-mariadb`.
3. Confirm the container status and health check.
4. Confirm login/logout with synthetic accounts.
5. Confirm the staging session row appears and expires correctly.
6. Confirm a restart preserves valid sessions.
7. Confirm CSRF and authVersion behavior.
8. Confirm no public host port is published.
9. Confirm no production database or business volume is mounted.
10. Confirm the application stays healthy with its read-only root and can create/read an isolated test report under `/app/data/reports`.
