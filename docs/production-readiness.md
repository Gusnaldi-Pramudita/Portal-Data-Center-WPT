# WPTech Security, Backup, and Operations Runbook

This runbook describes repository-side controls and operator actions. It does not configure a live host, deploy containers, send mail, or connect to a production database. Live completion must be recorded separately from local code/test results.

## 1. Architecture and current boundaries

- React/Vite builds to static assets served by the Express backend.
- Express stores business records and reports in JSON/files under `/app/data`; the staging volume is `wptech_staging_data`.
- Production sessions use MariaDB table `sessions` with an eight-hour TTL. Development and tests use in-memory sessions.
- Staging and production Compose templates expose backend port 3000 only to their Docker networks; neither publishes it to the host. MariaDB must not publish port 3306.
- The staging Compose file sets `SMTP_DISABLED=true`. Email settings are retained but no mail is sent in staging.
- JSON persistence and the in-process login limiter support one application instance only. Do not scale the backend horizontally without shared business storage and a shared rate limiter.
- Session DB TLS is currently disabled in both Compose templates. The database is expected to remain on an isolated Docker network; this is not evidence that TLS is enabled.

## 2. Prerequisites and configuration

Use Node.js 20 or newer for repository tooling. Production/staging deployment also requires Docker Engine and Compose, a dedicated MariaDB database/user, a stable trusted reverse-proxy address, and operator-managed secrets.

Never commit `.env` files, database credentials, session secrets, SMTP OAuth values, age private keys, or rclone credentials. Use the existing `.env.staging.example` only as a placeholder template and store the completed values on the deployment host with restrictive access.

For production, set a randomly generated `SESSION_SECRET` of at least 32 characters and bootstrap `ADMIN_EMAIL`/`ADMIN_PASSWORD` only when creating a new data file. Existing `/app/data` is preserved on restart. Do not use demo identities or production customer data in staging.

## 3. Reverse proxy and HTTPS

1. Attach the backend only to the intended private database and proxy networks.
2. Set `TRUST_PROXY` to the exact Nginx Proxy Manager (NPM) container IP on `wptech_proxy_network`, or the narrowest justified CIDR. Never use `true`, `*`, or an unreviewed hop count.
3. Container addresses can change after recreation. Assign a stable address using the operator-managed Docker network configuration, or update the allowlist after checking the new address. Re-check the effective address after NPM/backend recreation.
4. Ensure NPM overwrites `X-Forwarded-Proto` with its own `$scheme`; remove custom forwarding overrides. The application trusts forwarded protocol only from the configured proxy.
5. Require HTTPS at the public proxy and verify Secure, HttpOnly, SameSite=Strict cookies, CSRF rejection, and logout over HTTPS.
6. Confirm no host port is published for backend 3000 or MariaDB 3306. Do not modify active NPM hosts as part of this runbook.

The production backend Compose template now requires `TRUST_PROXY` and attaches to the external `wptech_proxy_network`. Confirm that network exists and the configured address matches the live NPM container before applying the template.

Compose configuration can be checked without starting services:

```sh
docker compose --env-file /etc/wptech/staging.env -f docker-compose.staging.yml config -q
```

Use non-secret placeholder values for local validation. Do not print a rendered Compose configuration into CI or a public log because it may contain interpolated secrets.

## 4. Docker hardening

Both backend Compose templates now use a read-only container root, a bounded private `/tmp`, dropped Linux capabilities, `no-new-privileges`, and bounded JSON-file logs. The application data volume remains writable for JSON, reports, and email settings. The Dockerfile's existing non-root permission smoke test remains part of image build and CI.

The templates intentionally do not impose CPU/memory limits or alter volume ownership. Measure PDF generation and application memory on the target host before selecting limits. Confirm the runtime still reports healthy and can write only to `/app/data` and `/tmp`.

Compose environment values can be inspected by a Docker administrator. Prefer Portainer secrets or the host's approved secret injection mechanism; do not treat ordinary environment variables as an encrypted secret store.

## 5. MariaDB permissions and TLS

- Use a separate database and least-privilege user for each environment. Do not point staging at `wptech_portal`.
- Create the session schema through the approved DBA process; the application sets `createDatabaseTable: false` and does not migrate live schemas.
- Confirm the `sessions` table uses InnoDB before relying on `--single-transaction` for a consistent session dump.
- Grant only the session-table operations required by the configured session store and backup method. Do not grant global privileges or `ALL` for convenience.
- Keep MariaDB on a private database network and do not publish 3306.
- `SESSION_DB_SSL=false` is present in the current Compose files. Before routing session traffic outside a host-trusted private network, provision a certificate chain trusted by Node.js, set `SESSION_DB_SSL=true`, and verify that invalid/untrusted certificates fail closed. No DB TLS is claimed by this repository.
- Do not rotate `SESSION_SECRET` casually: it invalidates sessions and is also used to protect stored SMTP settings. Plan and validate that rotation with an approved backup and recovery window.

## 6. Staging backup

### Prerequisites

The host operator must provide Node.js 20+, Docker access, `tar`, the running staging MariaDB container, and a locally available `busybox:1.36.1` image. The backup script does not pull images or start existing services. It reads `wptech_staging_data` using a read-only helper container and dumps only the configured session database.

The script requires a MariaDB option file, not a password argument or environment value. Create it through a protected editor and restrict its permissions:

```sh
sudo install -d -o root -g root -m 0700 /etc/wptech/backup
sudoedit /etc/wptech/backup/staging-client.cnf
sudo chmod 0600 /etc/wptech/backup/staging-client.cnf
sudo stat -c '%a %U:%G %n' /etc/wptech/backup /etc/wptech/backup/staging-client.cnf
```

The option file format is:

```ini
[client]
user=wptech_staging_backup
password=REPLACE_ON_HOST_ONLY
protocol=socket
```

Replace the placeholder using the approved host secret procedure. Do not put a real password in shell history, a command argument, Git, an environment file, or logs. The script refuses group/world-readable option files and include directives. Ask the DBA to grant only what is required for a read-only dump of the staging session database.

### Run a backup

Set the following non-secret configuration in the protected operator environment:

```text
WPTECH_MYSQL_CNF=/etc/wptech/backup/staging-client.cnf
WPTECH_BACKUP_DIR=/var/backups/wptech/staging
WPTECH_APP_VOLUME=wptech_staging_data
WPTECH_MARIADB_CONTAINER=wptech-mariadb
WPTECH_SESSION_DB_NAME=wptech_portal_staging
WPTECH_RETENTION_DAILY=7
WPTECH_RETENTION_WEEKLY=4
```

Then run from a checked-out release:

```sh
umask 077
node backend/scripts/backup-staging.js
```

The backup directory must be private (mode 0700). Each successful set contains a timestamped application tar.gz, compressed MariaDB dump, and SHA-256 manifest; files are mode 0600. The script emits structured logs, verifies gzip/checksums, validates safe tar member paths, rejects links/special files, checks for `portal.json` and the session table, and exits nonzero on failure. It does not log database credentials or SQL contents.

The JSON archive is an online read of a volume. Application writes replace `portal.json` atomically, but reports and settings can change while the archive is traversed, so it is not a transactionally consistent snapshot across all files. For strict cross-file consistency, use an approved filesystem snapshot or a planned maintenance window.

### Retention and scheduling

Retention defaults to 7 daily and 4 weekly snapshots, configurable through the variables above. **No retention deletion occurs by default.** The script will consider retention only after the new backup set has passed verification and the operator explicitly supplies:

```sh
node backend/scripts/backup-staging.js --prune-approved
```

That flag is ongoing approval to delete managed older backup sets outside the configured daily/weekly keep set. The newest verified set is always retained. The script does not delete files with other names or incomplete/unrecognized sets. Inspect the logged `removedSets` and directory permissions after the first approved run.

No schedule is installed by this repository. A systemd timer can be configured after the host path, user, Docker access, and retention approval are reviewed. Keep database passwords out of the unit and its `EnvironmentFile`; `WPTECH_MYSQL_CNF` is only a protected file path. Scheduling and retention are **not verified** until an operator observes successful scheduled runs and tests expiry behavior.

## 7. Encrypted offsite backup

The repository includes `docs/offsite-backup.example` and `backend/scripts/export-offsite-backup.js`. Required tools are maintained `age` and `rclone`; the remote directory and credentials are operator-owned and are intentionally not supplied here.

1. Generate and retain the age private identity on an offline/admin-controlled system. Put only its public `age1...` recipient into the protected operator environment as `WPTECH_AGE_RECIPIENT`.
2. Configure an existing rclone remote and set `WPTECH_OFFSITE_REMOTE` to an already-created destination directory, for example `remote-name:wptech/staging`. Keep any rclone configuration/credentials private and mode 0600.
3. Run only after a local backup is verified:

   ```sh
   node backend/scripts/export-offsite-backup.js --manifest /var/backups/wptech/staging/<backup-id>-manifest.sha256
   ```

4. The script encrypts the data archive, session dump, and manifest before transfer; uses a unique backup-ID folder and immutable uploads; downloads each ciphertext to a temporary directory and compares SHA-256. It never removes local plaintext backups.
5. A successful ciphertext retrieval check does **not** prove decryption or disaster recovery. On a separate restore workstation, retrieve all ciphertexts, decrypt using the offline private identity, and run `node backend/scripts/verify-backup.js --manifest ...` (or `verifyBackupSet` through the repository test tooling) before accepting the set. Record that real retrieval/decryption test.

No recipient, remote destination, cloud account, or offsite credential is configured here. Offsite encryption/transfer/retrieval is **NOT VERIFIED**. If an export partially fails, retain all local files, inspect the unique remote folder, and use a new verified backup ID for the next attempt; do not overwrite or delete remote data without explicit approval.

## 8. Restore and disaster-recovery procedures

### Scenario 1 — Restore JSON data in isolation

Prerequisites: a verified manifest, `tar`, Node.js, free space, and an isolated target that does not contain application data.

```sh
node backend/scripts/restore-app-data.js \
  --manifest /var/backups/wptech/staging/<backup-id>-manifest.sha256 \
  --target /tmp/wptech-restore-tests/wptech-restore-test-<unique-id>
```

The target must be a new direct child of a directory named `wptech-restore-tests`, outside the current working tree and application path. The script verifies checksums/gzip, checks archive paths, extracts only to that new directory, and validates the expected JSON collections. It never overwrites a target. Preserve the output as evidence; remove only that exact isolated test directory after approval and after validation is complete.

### Scenario 2 — Restore MariaDB sessions in an isolated container

Prerequisites: verified backup manifest, Docker, and an already-cached MariaDB image (`mariadb:11.4` by default). The script refuses to pull images, publishes no ports, uses `--network none`, uses tmpfs mounts only, and creates no named volume.

```sh
node backend/scripts/restore-session-db-smoke.js \
  --manifest /var/backups/wptech/staging/<backup-id>-manifest.sha256
```

It imports the dump into an ephemeral isolated MariaDB container, verifies that `sessions` can be queried, and stops only the UUID-named container it created. If the run is interrupted, inspect that exact `wptech-restore-test-*` container before any cleanup. Do not run this against the live MariaDB container.

### Scenario 3 — Application container failure

1. Record container health/log timestamps and identify the affected environment.
2. Confirm the database and application volume are the intended environment; do not recreate volumes.
3. Rebuild the same release image and recreate only the backend service using the operator-approved Compose project and file.
4. Validate health, login/logout, CSRF, session DB connectivity, and a harmless write/read against approved synthetic staging data.
5. Roll back to the last known image only if the release is the cause. Never use `down -v`, prune, or volume deletion.

### Scenario 4 — Suspected JSON corruption

1. Stop application writes only after incident approval; do not edit `portal.json` in place.
2. Preserve a forensic copy/snapshot of the affected volume and record hashes before recovery.
3. Restore the selected backup to an isolated target first and compare structure, expected user/admin presence, and relevant reports.
4. Reconcile the recovery point with the business owner. Restore to a new approved volume or use the formal rollback plan; do not overwrite the active volume until validation and approval.
5. Retain the original corrupt volume snapshot for investigation.

### Scenario 5 — Host failure / offsite recovery

1. Obtain operator-approved replacement host, Docker, DNS, NPM, database, and secret access.
2. Retrieve encrypted files from the configured remote and verify ciphertext hashes. Decrypt off-host using the separately held age private identity.
3. Validate the decrypted manifest, gzip, safe tar members, JSON structure, and MariaDB dump using the isolated procedures above.
4. Provision new isolated networks, database, and volumes; restore only to new targets. Verify HTTPS, trusted proxy, login/session behavior, SMTP policy, and monitoring before any traffic cutover.
5. Keep the failed host/volumes untouched until incident evidence and rollback decisions are complete.

RPO and RTO are **operator-approved targets**, not guarantees made by this repository. Set them with service owners after backup frequency, database write rate, host rebuild time, and offsite retrieval time are measured.

## 9. Monitoring and incident response

The backend already has a Docker health check. Integrate with existing Zabbix/Grafana rather than deploying new services:

- container health/restarts and backend HTTP availability;
- MariaDB reachability, connection failures, and session table growth;
- age of newest verified local backup and backup exit code;
- age/status of newest remotely retrieved-and-decrypted backup;
- free space on the backup filesystem and Docker host;
- HTTPS certificate expiry and public proxy availability;
- application 5xx rate and authentication 401/403/429 counts.

Suggested initial alert thresholds for operator confirmation: backup older than 26 hours for a daily schedule; free disk below 20%; repeated backend unhealthy checks for 5 minutes; certificate expiry under 21 days; sustained 5xx above the service baseline. Tune to the approved RPO and service SLO. Do not expose unauthenticated metrics publicly.

Logs must not include passwords, session IDs/tokens, CSRF tokens, SMTP OAuth secrets, backup SQL, or database option-file contents. The login limiter is per-process with a per-IP/email threshold and a higher aggregate per-IP ceiling (10 times the configured per-identity threshold). This avoids immediately locking unrelated users behind a NAT while limiting credential spraying; counters reset on restart and are not shared across instances. Multi-instance deployments need an approved shared limiter.

## 10. SMTP safety and credential rotation

- Keep `SMTP_DISABLED=true` in staging. Automated tests use disabled/mock transport and do not contact SMTP.
- Production email remains available when the production setting is false/absent; do not copy the staging flag blindly.
- Microsoft 365 OAuth is **awaiting operator credentials and real-world validation**. No live email has been sent by this work.
- Before rotating `SESSION_SECRET`, back up and validate both JSON data and sessions; coordinate session invalidation and whether saved encrypted SMTP settings must be re-entered.
- Rotate DB/SMTP/backup credentials through the approved secret store, update the affected environment without printing values, restart only after change approval, then test with synthetic accounts and a non-delivering SMTP mock/staging setting.
- Revoke old credentials only after successful validation and an approved rollback window. Never include new credentials in a commit or incident report.

## 11. CI and rollback

`.github/workflows/ci.yml` runs backend tests, backend JavaScript syntax checks, frontend production build, production dependency audit, and a local Docker image build (including the existing permission smoke test). It has read-only repository permissions and no deployment or push step.

No GitHub Actions run was initiated by this repository change. Secret scanning is not configured in the workflow; enable the organization's approved secret-scanning product or add a reviewed scanner/baseline after assessing existing demo/test literals. CI success is not a substitute for staging/production validation.

For rollback, record the prior image digest, Compose configuration revision, backup ID, and database/volume identifiers before making a change. Roll back application image/config only; do not delete, rename, or downgrade persistent volumes automatically. Restore from backup only through the isolated validation and approval process above.

## 12. Production readiness checklist and current gates

Status reflects repository tests/configuration in this work only. No live host, active NPM configuration, production DB, real SMTP, or offsite destination was accessed.

| Gate | Status | Evidence / remaining work |
|---|---|---|
| G1 — Authentication and authorization | PASS | Backend regression suite covers login/logout, CSRF, session invalidation, roles, approval states, and protected routes. |
| G2 — Customer data isolation | PASS | Cross-customer and customer-staff permission tests pass. |
| G3 — HTTPS and reverse proxy security | MANUAL VERIFICATION REQUIRED | Trusted-proxy parsing and cookie tests pass; live NPM headers, stable IP, DNS, and certificate are not verified. |
| G4 — Session persistence and logout | MANUAL VERIFICATION REQUIRED | MariaDB store configuration and logout tests exist; current live persistence/restart was not re-tested. |
| G5 — Database and storage integrity | MANUAL VERIFICATION REQUIRED | JSON persistence and isolated restore checks are covered; production DB grants/TLS and live volume integrity require DBA/operator verification. |
| G6 — Docker container security | PASS (repository configuration) | Compose config parses; non-root build smoke test is present. Verify behavior on the target Docker host before rollout. |
| G7 — Backup consistency | MANUAL VERIFICATION REQUIRED | Backup script and unit tests are added; no live staging volume/database backup was created in this task. |
| G8 — Restore verification | MANUAL VERIFICATION REQUIRED | Synthetic isolated JSON restore test is automated. Isolated MariaDB restore script is prepared but not run against live data. |
| G9 — Encrypted offsite backup | BLOCKED | No recipient, remote, or offsite credentials supplied; transfer/retrieval/decryption is not verified. |
| G10 — Credential rotation | MANUAL VERIFICATION REQUIRED | Runbook provided; no real credentials were changed. |
| G11 — Monitoring and alerting | MANUAL VERIFICATION REQUIRED | Integration recommendations/thresholds provided; no monitoring system configured or queried. |
| G12 — Production deployment and rollback | MANUAL VERIFICATION REQUIRED | No deployment or production rollback exercise was authorized or performed. |

WPTech is **NOT declared production ready** while any mandatory recovery, live security, credential, monitoring, or deployment gate remains unresolved.
