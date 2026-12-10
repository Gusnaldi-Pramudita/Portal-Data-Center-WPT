# WPTech Security, Backup, and Operations Runbook

This runbook describes repository-side controls and operator actions. It does not configure a live host, deploy containers, send mail, or connect to a production database. See [phase2-operations.md](./phase2-operations.md) for executable staging backup, scheduler, restore, offsite, credential-rotation, and monitoring procedures. Live completion must be recorded separately from local code/test results.

## 1. Architecture and current boundaries

- React/Vite builds to static assets served by the Express backend.
- Express stores business records and reports in JSON/files under `/app/data`; the staging volume is `wptech_staging_data`.
- Production sessions use MariaDB table `sessions` with an eight-hour TTL. Development and tests use in-memory sessions.
- Staging and production Compose templates expose backend port 3000 only to their Docker networks; neither publishes it to the host. MariaDB must not publish port 3306.
- The staging Compose file sets `SMTP_DISABLED=true`. Email settings are retained but no mail is sent in staging.
- JSON persistence and the in-process login limiter support one application instance only. Do not scale the backend horizontally without shared business storage and a shared rate limiter.
- Session DB TLS is currently disabled in both Compose templates. The database is expected to remain on an isolated Docker network; this is not evidence that TLS is enabled.

## 2. Prerequisites and configuration

Use supported Node.js 24 LTS for repository tooling and the backend image. The Ubuntu 24.04 host runtime installation and signature verification procedure is in [phase2-operations.md](./phase2-operations.md). Production/staging deployment also requires Docker Engine and Compose, a dedicated MariaDB database/user, a stable trusted reverse-proxy address, and operator-managed secrets.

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

## 6. Staging backup, scheduler, and retention

The hardened implementation and operator command sequence are maintained in [phase2-operations.md](./phase2-operations.md). The backup uses `/etc/wptech/backup-mariadb.cnf`, root-owned mode `0600`, and `/var/backups/wptech/staging`, root-owned mode `0700`. It uses an exclusive lock, verifies the staging volume/container/image, estimates free-space needs, dumps only `wptech_portal_staging.sessions`, writes checksummed artifacts, and verifies the manifest/archive before success. Database credentials are streamed to the MariaDB container and are not logged or placed in process arguments.

The systemd service/timer templates are under `ops/systemd/`; installing/enabling them is an operator action gated on a successful manual backup, manifest verification, isolated JSON restore, and isolated MariaDB restore. The timer never opts into pruning. Retention is disabled by default; `--prune-approved` requires separate approval. Neither staging execution, scheduling, nor retention deletion has been performed by this repository work.

## 7. Encrypted offsite backup

The implementation encrypts artifacts before remote transfer, uses unique immutable destinations, retrieves the ciphertext, and verifies its checksum. It can optionally decrypt a retrieved test copy only when `WPTECH_AGE_IDENTITY_FILE` is supplied; keep that private identity on an isolated recovery workstation, never in Git or the scheduled staging environment. Remote provider setup, real upload/retrieval/decryption, and restore remain operator-controlled. See [phase2-operations.md](./phase2-operations.md) for copy-ready steps and evidence requirements.

No recipient, remote destination, cloud account, or offsite credential is configured here. Remote upload, retrieval, decryption, and restore are **NOT VERIFIED**. Preserve local plaintext backups until a separately retrieved copy has passed isolated restore verification.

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
- `backend/scripts/backup-status.js` JSON status, age of newest verified local backup, verification failures, and free space;
- age/status of newest remotely retrieved-and-decrypted backup;
- free space on the backup filesystem and Docker host;
- HTTPS certificate expiry and public proxy availability;
- application 5xx rate and authentication 401/403/429 counts.

Suggested initial alert thresholds for operator confirmation: backup older than 26 hours for a daily schedule; free disk below 20%; repeated backend unhealthy checks for 5 minutes; certificate expiry under 21 days; sustained 5xx above the service baseline. Tune to the approved RPO and service SLO. Do not expose unauthenticated metrics publicly.

The Zabbix Agent example and restricted sudoers entry are in `ops/zabbix/`. Install only after reviewing the root-owned script path and validating the sudoers entry with `visudo -c`. No Zabbix/Grafana configuration or test alert receipt is claimed.

Logs must not include passwords, session IDs/tokens, CSRF tokens, SMTP OAuth secrets, backup SQL, or database option-file contents. The login limiter is per-process with a per-IP/email threshold and a higher aggregate per-IP ceiling (10 times the configured per-identity threshold). This avoids immediately locking unrelated users behind a NAT while limiting credential spraying; counters reset on restart and are not shared across instances. Multi-instance deployments need an approved shared limiter.

## 10. SMTP safety and credential rotation

- Keep `SMTP_DISABLED=true` in staging. Automated tests use disabled/mock transport and do not contact SMTP.
- Production email remains available when the production setting is false/absent; do not copy the staging flag blindly.
- Microsoft 365 OAuth is **awaiting operator credentials and real-world validation**. No live email has been sent by this work.
- Before rotating `SESSION_SECRET`, back up and validate both JSON data and sessions; coordinate session invalidation and whether saved encrypted SMTP settings must be re-entered.
- MariaDB application and backup credentials are **potentially exposed** because prior values appeared in terminal/chat output. Administrator password, `SESSION_SECRET`, SMTP OAuth, NPM administration, Git deploy key, and age private key have **no evidence of exposure in this context**; this is not proof they are uncompromised.
- Rotate DB/SMTP/backup credentials through the approved secret store, update the affected environment without printing values, restart only after change approval, then test with synthetic accounts and a non-delivering SMTP mock/staging setting. See the rotation matrix and rollback sequence in [phase2-operations.md](./phase2-operations.md).
- Revoke old credentials only after successful validation and an approved rollback window. Never include new credentials in a commit or incident report.

## 11. CI and rollback

`.github/workflows/ci.yml` runs backend tests, backend JavaScript syntax checks, frontend production build, production dependency audit, and a local Docker image build (including the existing permission smoke test) on Node.js 24. It has read-only repository permissions and no deployment or push step.

Secret scanning is not configured in the workflow; use the organization's approved secret-scanning product or add a reviewed scanner/baseline after assessing existing demo/test literals. A local pattern scan is not a substitute for GitHub secret scanning. CI success is not a substitute for staging/production validation.

For rollback, record the prior image digest, Compose configuration revision, backup ID, and database/volume identifiers before making a change. Roll back application image/config only; do not delete, rename, or downgrade persistent volumes automatically. Restore from backup only through the isolated validation and approval process above.

## 12. Production readiness checklist and current gates

Status reflects local repository validation and this worktree only. No live host, active NPM configuration, production DB, real SMTP, offsite destination, credential rotation, timer installation, or monitoring alert was accessed. The MariaDB 11.4 restore image was absent locally, so the isolated-container restore was not executed.

| Gate | Status | Evidence / remaining work |
|---|---|---|
| G1 — Authentication and authorization | PASS | Local backend regression tests pass, including login/logout, roles, account status, rate limiting, and protected routes. |
| G2 — Customer data isolation | PASS | Local cross-customer inventory, server, ticket, arrival, invoice, report, and PDF tests pass. |
| G3 — Session and CSRF protection | PASS | Local CSRF, secure-cookie, session invalidation/authVersion, and trusted-proxy regression tests pass; live behavior is separate. |
| G4 — HTTPS and reverse proxy | MANUAL VERIFICATION REQUIRED | Local trusted-proxy tests pass; live NPM headers/address, DNS, certificate, and HTTPS were not rechecked. |
| G5 — Docker security | PASS | Compose templates parse with synthetic values and the Node 24 image build passes its non-root permission smoke test. |
| G6 — MariaDB session persistence | MANUAL VERIFICATION REQUIRED | Production session-store tests/config pass; no staging DB persistence/restart or grants were reverified live. |
| G7 — Application-data backup | MANUAL VERIFICATION REQUIRED | Backup hardening and failure-path tests pass; no real staging backup was run. |
| G8 — Automated backup execution | MANUAL VERIFICATION REQUIRED | Validation, lock, output-failure, and retention primitives have isolated tests; the complete script was not run against Docker or staging. |
| G9 — Scheduled backup operation | MANUAL VERIFICATION REQUIRED | Root-controlled local and offsite systemd service/timer templates are present and unit-tested, but not installed, enabled, or observed on Ubuntu staging. |
| G10 — Isolated restore verification | MANUAL VERIFICATION REQUIRED | Synthetic isolated JSON restore passes; MariaDB restore preflight failure is tested. Docker integration was not run because `mariadb:11.4` is not present locally; staging restore is unverified. |
| G11 — Encrypted offsite backup | MANUAL VERIFICATION REQUIRED | Automated scheduler (`backup-offsite-staging.js`), timeout/retry, partial-upload detection, and OAuth error classification pass mocked regression tests; manual `wptech-staging-20261210T022217.701Z` ciphertext retrieval was verified on staging, while scheduled timer execution remains pending Ubuntu acceptance. |
| G12 — Offsite retrieval and restore | MANUAL VERIFICATION REQUIRED | Runbook supports recovery-host retrieval/decryption/isolated restore; no real remote object was decrypted/restored on the recovery workstation. |
| G13 — Credential rotation | MANUAL VERIFICATION REQUIRED | DB credentials are treated as potentially exposed and Google Drive OAuth token expiry risk is documented; no real credential was rotated. |
| G14 — Monitoring and alerting | MANUAL VERIFICATION REQUIRED | Safe local (`backup-status.js`) and offsite (`offsite-backup-status.js`) JSON probes and Zabbix 7.4 guide exist; no live Zabbix Server item/trigger deployment or test alert receipt. |
| G15 — CI and regression validation | PASS | Local backend tests, syntax checks, frontend build, full npm audit, Compose validation, and Docker image build pass. GitHub-hosted CI was not run. |
| G16 — Operational runbooks | PASS | Host runtime, backup, least-privilege DB, scheduler, restore, offsite, rotation, monitoring, rollback, and preflight procedures are documented. |
| G17 — Production deployment preflight | MANUAL VERIFICATION REQUIRED | No production environment, deployment, live secrets, or rollback was accessed. |

WPTech is **NOT declared production ready** while any mandatory recovery, live security, credential, monitoring, or deployment gate remains unresolved.
