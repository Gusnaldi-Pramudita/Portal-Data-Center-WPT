# WPTech Phase 2 Operations Runbook

This runbook prepares operator-controlled staging backup, recovery, offsite, credential, monitoring, and production-preflight procedures. Repository changes do not access the live host or configure external services. Treat each operator command as a change requiring the stated approval and evidence.

## 1. Host prerequisites and runtime

Use Ubuntu 24.04, a reviewed root-owned code snapshot under `/opt/wptech-staging`, Docker CLI/Engine access, `tar`, `flock`, and the cached helper/database images. The backup process runs as root because `/etc/wptech/backup-mariadb.cnf` is root-readable only and the Docker daemon socket normally grants host-root-equivalent control. It does not expose the Docker socket over TCP or run inside the application container. Do not mount the Docker socket into the backend.

Install the verified Node.js 24 LTS release from the official signed release archive. The commands below use the verified `24.22.3` release and a separate official Node.js release-key repository; review the current supported LTS patch before installing a newer patch. These commands do not change the active application containers.

```bash
set -eu
set -o pipefail
sudo apt-get update
sudo apt-get install -y ca-certificates curl git gnupg xz-utils

NODE_VERSION=24.22.3
case "$(dpkg --print-architecture)" in
  amd64) NODE_ARCH=x64 ;;
  arm64) NODE_ARCH=arm64 ;;
  *) echo "Unsupported Node.js host architecture" >&2; exit 1 ;;
esac
NODE_FILE="node-v${NODE_VERSION}-linux-${NODE_ARCH}.tar.xz"
NODE_URL="https://nodejs.org/dist/v${NODE_VERSION}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
cd "$WORK"
git clone --depth 1 https://github.com/nodejs/release-keys.git release-keys
curl -fsSLO "${NODE_URL}/${NODE_FILE}"
curl -fsSLO "${NODE_URL}/SHASUMS256.txt.asc"
GNUPGHOME="$WORK/release-keys/gpg" gpg --output SHASUMS256.txt --decrypt SHASUMS256.txt.asc
grep " ${NODE_FILE}$" SHASUMS256.txt | sha256sum --check

NODE_HOME="/usr/local/lib/node-v${NODE_VERSION}-linux-${NODE_ARCH}"
if sudo test -e "$NODE_HOME"; then
  echo "$NODE_HOME already exists; inspect it and do not overwrite it automatically." >&2
  exit 1
fi
if sudo test -e /usr/local/bin/node || sudo test -L /usr/local/bin/node ||
   sudo test -e /usr/local/bin/npm || sudo test -L /usr/local/bin/npm; then
  echo "/usr/local/bin/node or npm already exists; inspect it and do not replace it automatically." >&2
  exit 1
fi
sudo install -d -o root -g root -m 0755 "$NODE_HOME"
sudo tar -xJf "$NODE_FILE" --strip-components=1 -C "$NODE_HOME"
sudo ln -s "${NODE_HOME}/bin/node" /usr/local/bin/node
sudo ln -s "${NODE_HOME}/bin/npm" /usr/local/bin/npm
```

`gpg` must report a valid signature and the matching SHA-256 check must pass before extraction. Stop on any mismatch; do not bypass signature verification. Node's release keys and signed checksums are documented by the [Node.js release-keys project](https://github.com/nodejs/release-keys) and the [Node.js v24 release archive](https://nodejs.org/en/download/archive/v24).

Verify the host runtime and distinguish Docker client availability from daemon access:

```bash
/usr/local/bin/node --version
/usr/local/bin/npm --version
docker --version
sudo docker version
```

The first Docker command reports client installation only. `sudo docker version` must show both Client and Server sections and proves that root can reach the local daemon; its success does not make Docker access low-risk. Confirm `wptech-mariadb`, `wptech-backend-staging`, the named volume, and cached images using non-secret inspect commands before proceeding. Recheck the NPM address on `wptech_proxy_network`; `172.21.0.2` is historical only.

Install the reviewed source as root-controlled code, not from an operator-writable home checkout. The unit runs only the JavaScript backup script, which has no runtime npm dependencies. Verify the reviewed commit and make `/opt/wptech-staging` non-writable by non-root users before installing the units.

## 2. MariaDB backup account and option file

Do not print, copy, or inspect the existing option file's contents. First confirm its metadata only:

```bash
sudo stat -c '%a %U:%G %n' /etc/wptech/backup-mariadb.cnf
sudo test ! -L /etc/wptech/backup-mariadb.cnf
```

Expected: mode `600`, owner `root:root`, and no symlink. The script additionally opens with `O_NOFOLLOW` where supported and validates a single `[client]` section, user/password, only approved client options, no duplicates, and no include directives.

Use a dedicated user for `wptech_portal_staging.sessions`. A DBA should first review existing grants without displaying credential values. A candidate minimum grant is table-level `SELECT`; actual requirements depend on MariaDB version, table engine, and dump options. `--single-transaction` avoids table-lock privileges for InnoDB, but [MariaDB's dump documentation](https://mariadb.com/docs/server/clients-and-utilities/backup-restore-and-import-clients/mariadb-dump) notes that some dump configurations may also require `PROCESS` or `RELOAD`. Do not add these privileges automatically or grant global privileges. Test the exact script command and have the DBA justify every additional privilege.

With an approved local MariaDB administrative session, inspect/create the account and grant only after confirming the account does not already exist. `IDENTIFIED BY RANDOM PASSWORD` avoids putting a password in SQL command arguments/history; its generated result is sensitive terminal output. Capture it only into the approved password manager, do not log/record the terminal, then enter it using a protected editor:

```sql
SELECT User, Host FROM mysql.user WHERE User = 'wptech_staging_backup';
CREATE USER 'wptech_staging_backup'@'localhost' IDENTIFIED BY RANDOM PASSWORD;
GRANT SELECT ON wptech_portal_staging.sessions TO 'wptech_staging_backup'@'localhost';
SHOW GRANTS FOR 'wptech_staging_backup'@'localhost';
```

If the account exists, stop and inspect its grants instead of recreating it. If table-level `SELECT` is insufficient, investigate the exact denied operation and the MariaDB documentation for the installed version. Do not use global `SELECT`, `ALL`, or broad backup privileges without a recorded DBA justification.

Create/update the protected file interactively; never use a command-line password or place a password in an environment file:

```bash
sudo install -d -o root -g root -m 0700 /var/backups/wptech/staging
sudo install -d -o root -g root -m 0700 /etc/wptech
sudoedit /etc/wptech/backup-mariadb.cnf
sudo chown root:root /etc/wptech/backup-mariadb.cnf
sudo chmod 0600 /etc/wptech/backup-mariadb.cnf
sudo stat -c '%a %U:%G %n' /etc/wptech/backup-mariadb.cnf
```

The file content must contain only:

```ini
[client]
user=wptech_staging_backup
password=ENTER_ONLY_IN_PROTECTED_EDITOR
protocol=socket
```

Do not commit this file or include its contents in support output. Database passwords have previously appeared in terminal/chat output and must be treated as potentially exposed. Rotate affected application and backup credentials through the controlled process in section 9.

## 3. Manual staging backup and verification

Preconditions: operator-verified Node 24 runtime and Docker client+daemon access, root-owned reviewed code, root-only option file, correct staging volume/container/database, cached `busybox:1.36.1`, free disk, and explicit staging-backup approval. Do not run during a live change unless the operator confirms the effect. Do not use `--prune-approved` for the first backup.

The default managed directory is `/var/backups/wptech/staging`, mode `0700`, owned by `root:root`; artifact and lock modes are `0600`. The script checks the exact staging resources, estimates application volume size, requires at least that amount plus the configured 1 GiB reserve, creates a fail-closed exclusive lock, and streams option-file bytes to the MariaDB container without exposing the password in arguments or logs. It dumps only the `sessions` table. No retention deletion occurs by default.

After confirming the preconditions above, run from the root-owned checkout:

```bash
cd /opt/wptech-staging
sudo env WPTECH_MYSQL_CNF=/etc/wptech/backup-mariadb.cnf /usr/local/bin/node backend/scripts/backup-staging.js
```

Success is a JSON `backup_verified` event, a zero exit status, and a timestamped manifest. Record the backup ID and then verify the exact manifest:

```bash
sudo /usr/local/bin/node backend/scripts/verify-backup.js \
  --manifest /var/backups/wptech/staging/<backup-id>-manifest.sha256
sudo /usr/local/bin/node backend/scripts/backup-status.js
```

Replace `<backup-id>` only with the literal ID from that successful run. Do not copy a placeholder command verbatim. Keep logs limited to JSON summaries; never dump SQL or option-file contents. If a lock exists, check the exact process/unit first. A stale `.backup.lock` is not auto-removed: after proving no process is active and recording evidence, an authorized root operator may remove only `/var/backups/wptech/staging/.backup.lock`.

On failure, preserve prior archives, collect the structured error event and relevant Docker exit status, and fix the root cause. Incomplete files are cleaned where safe; any cleanup warning must be investigated. Do not retry with pruning or delete older archives to make space.

## 4. Isolated restore smoke test

Run only after manifest verification, with approval. The JSON restore target is a new path below a directory named `wptech-restore-tests`; it never targets `/app/data`. Keep the backup intact:

```bash
sudo /usr/local/bin/node /opt/wptech-staging/backend/scripts/restore-app-data.js \
  --manifest /var/backups/wptech/staging/<backup-id>-manifest.sha256 \
  --target /tmp/wptech-restore-tests/wptech-restore-test-<unique-id>
```

For session DB restore, first confirm the MariaDB image is already available. The script starts a UUID-named disposable container with `--network none`, no published ports, and tmpfs-only data. It uses no staging volume/database. It reports only session row count, not session contents:

Mount validation checks the exact `HostConfig.Tmpfs` destinations and options together with `.Mounts`. Docker may report the configured tmpfs in `HostConfig.Tmpfs` while leaving `.Mounts` empty; any volume or bind mount reported in `.Mounts` is rejected.

Readiness requires a query against the configured database to return its exact name; `mariadb-admin ping` alone is not sufficient. Initialization has a bounded 120-second deadline. Import failures report only a diagnostic category, exit status, and optional MariaDB error number; raw stderr is intentionally not logged because it can contain SQL or session values.

```bash
sudo docker image inspect mariadb:11.4
sudo /usr/local/bin/node /opt/wptech-staging/backend/scripts/restore-session-db-smoke.js \
  --manifest /var/backups/wptech/staging/<backup-id>-manifest.sha256
```

Do not proceed to scheduling unless the manual backup, integrity verification, JSON restore, and isolated MariaDB restore all succeed. If both graceful stop and targeted force removal fail, inspect only the exact UUID-named test container before approved cleanup. Never use broad Docker prune commands.

## 5. Daily systemd scheduler

Templates are in `ops/systemd/`. They run as root, use a root-owned reviewed checkout at `/opt/wptech-staging`, read the protected database option-file path from a root-only environment file, force the local Unix Docker socket, allow writes only in the managed backup/runtime paths, and use both `flock` and the script's exclusive lock. The timer never supplies `--prune-approved`.

The service checks `/etc/wptech/backup-mariadb.cnf` with `ExecStartPre=/usr/bin/test -f` before starting the backup. A missing file or a path that does not resolve to a regular file fails this preflight, so the backup does not run. The backup script separately rejects symlinks and validates the protected file's contents.

Do not install or enable the timer until all four prerequisites in section 4 have passed and the operator has approved daily scheduling:

```bash
sudo install -d -o root -g root -m 0700 /etc/wptech
sudo install -o root -g root -m 0600 /opt/wptech-staging/ops/systemd/staging-backup.env.example /etc/wptech/staging-backup.env
sudo install -o root -g root -m 0644 /opt/wptech-staging/ops/systemd/wptech-staging-backup.service /etc/systemd/system/wptech-staging-backup.service
sudo install -o root -g root -m 0644 /opt/wptech-staging/ops/systemd/wptech-staging-backup.timer /etc/systemd/system/wptech-staging-backup.timer
sudo systemd-analyze verify /etc/systemd/system/wptech-staging-backup.service /etc/systemd/system/wptech-staging-backup.timer
sudo systemctl daemon-reload
sudo systemctl start wptech-staging-backup.service
sudo systemctl status wptech-staging-backup.service --no-pager
sudo journalctl -u wptech-staging-backup.service --since today --no-pager
```

The sample environment file is non-secret but must still be root-owned and mode `0600`. After the manually started service succeeds, verify its new backup and isolated restore before enabling the persistent daily timer:

```bash
sudo systemctl enable --now wptech-staging-backup.timer
systemctl list-timers wptech-staging-backup.timer --no-pager
sudo systemctl disable --now wptech-staging-backup.timer
```

The final command disables and stops the timer; use it for an approved pause/rollback. Inspect `systemctl status`, `systemctl list-timers`, and the journal after the first scheduled firing. `Persistent=true` catches up a missed run after the host is available. Do not claim scheduling is operational until a scheduled run is observed and its backup is verified.

## 6. Retention and storage capacity

Configured policy is 7 daily and 4 weekly snapshots, but deletion is opt-in. The script verifies every eligible set, keeps the newest verified snapshot, ignores incomplete/unrecognized sets, and never prunes unless invoked with `--prune-approved`. The timer does not invoke that flag. Automatic pruning must remain disabled until a separately approved retention test.

Review current capacity and backup growth without printing file contents:

```bash
df -h /var/backups/wptech/staging
sudo du -sh /var/backups/wptech/staging
sudo find /var/backups/wptech/staging -maxdepth 1 -type f -printf '%TY-%Tm-%Td %TH:%TM %s %f\n' | sort
sudo /usr/local/bin/node /opt/wptech-staging/backend/scripts/backup-status.js
```

The free-space estimate is current only when measured. If disk is low, let the job fail closed, alert the operator, and increase/migrate storage through an approved plan. Do not delete the only known-good backup or use retention to conceal a capacity problem. Agree a reserve based on measured compressed growth and restore needs; the 1 GiB script reserve is a guardrail, not an SLA.

## 7. Encrypted offsite export, scheduling, and retrieval

Install and maintain `age` (`/usr/local/bin/age` v1.4.0) and `rclone` (`/usr/bin/rclone`) through the approved host package process. Configure the Google Drive remote `wptech-gdrive:` in `/etc/wptech/rclone.conf` (mode `0600`, owner `root:root`) and place only the public age recipient in `/etc/wptech/age-recipient.txt` (owner `root:root`, mode `0600` or `0644`). Create the age private identity on the Windows recovery workstation; never store or copy the private key onto the Ubuntu staging host or into Git.

### 7.1 Manual offsite export (existing verified baseline)

Existing verified manual offsite snapshot: `wptech-staging-20261210T022217.701Z` (`offsite_ciphertext_retrieval_verified`).

For manual export of a specific verified manifest:

```bash
sudo env WPTECH_AGE_RECIPIENT_FILE='/etc/wptech/age-recipient.txt' \
  WPTECH_OFFSITE_REMOTE='wptech-gdrive:WPTech-Backups/staging' \
  RCLONE_CONFIG='/etc/wptech/rclone.conf' \
  /usr/local/bin/node /opt/wptech-staging/backend/scripts/export-offsite-backup.js \
  --manifest /var/backups/wptech/staging/<backup-id>-manifest.sha256
```

The script encrypts all three artifacts (`-data.tar.gz`, `-session.sql.gz`, `-manifest.sha256`) using only the public recipient, uploads via `rclone copyto --immutable`, re-downloads each ciphertext to a temporary mode-`0700` directory, and verifies SHA-256. It records verification state in `/var/backups/wptech/staging/.offsite-status.json` (mode `0600`), recognizes already-verified remote snapshots on rerun, detects partial uploads without overwriting, and never deletes local or remote files.

### 7.2 Automated offsite systemd scheduler

Templates are in `ops/systemd/` (`wptech-staging-offsite-backup.service`, `wptech-staging-offsite-backup.timer`, `staging-offsite-backup.env.example`).

- **Runner:** `/opt/wptech-staging/backend/scripts/backup-offsite-staging.js` dynamically selects the newest verified local manifest, rejects invalid/malformed/stale (`> 26h`) sets, defers if `.backup.lock` is active, acquires `.offsite-backup.lock`, and rejects `WPTECH_AGE_IDENTITY_FILE` if set.
- **Sandboxing:** Runs as `root` with `ProtectSystem=strict`, `NoNewPrivileges=yes`, `PrivateTmp=yes`, `PrivateDevices=yes`, `ProtectHome=yes`, `RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX`, and `ReadWritePaths=/var/backups/wptech/staging /run/lock /etc/wptech/rclone.conf` (allowing `rclone` to persist refreshed OAuth access tokens). No Docker socket access is granted.
- **Schedule & Timezone:** `wptech-staging-backup.timer` fires at `02:15:00` (`RandomizedDelaySec=15min`, `TimeoutStartSec=30min`). `wptech-staging-offsite-backup.timer` fires at `03:30:00` (`RandomizedDelaySec=10min`, `Persistent=true`). Both use the host's local systemd timezone (`timedatectl` — verify e.g. `Asia/Jakarta` WIB UTC+7 or `UTC` before enabling).

Install, verify syntax, and run a manual first execution **before** enabling the timer:

```bash
sudo timedatectl
sudo install -d -o root -g root -m 0700 /etc/wptech
sudo install -o root -g root -m 0600 /opt/wptech-staging/ops/systemd/staging-offsite-backup.env.example /etc/wptech/staging-offsite-backup.env
sudo install -o root -g root -m 0644 /opt/wptech-staging/ops/systemd/wptech-staging-offsite-backup.service /etc/systemd/system/wptech-staging-offsite-backup.service
sudo install -o root -g root -m 0644 /opt/wptech-staging/ops/systemd/wptech-staging-offsite-backup.timer /etc/systemd/system/wptech-staging-offsite-backup.timer
sudo systemd-analyze verify /etc/systemd/system/wptech-staging-offsite-backup.service /etc/systemd/system/wptech-staging-offsite-backup.timer
sudo systemctl daemon-reload
sudo systemctl start wptech-staging-offsite-backup.service
sudo systemctl status wptech-staging-offsite-backup.service --no-pager
sudo journalctl -u wptech-staging-offsite-backup.service --since today --no-pager
sudo /usr/local/bin/node /opt/wptech-staging/backend/scripts/offsite-backup-status.js
```

Only after the manual run succeeds and `offsite-backup-status.js` reports `status: "ok"`:

```bash
sudo systemctl enable --now wptech-staging-offsite-backup.timer
systemctl list-timers wptech-staging-offsite-backup.timer --no-pager
```

Idempotent rollback (pause/remove offsite scheduling without affecting local backups):

```bash
sudo systemctl disable --now wptech-staging-offsite-backup.timer || true
sudo systemctl stop wptech-staging-offsite-backup.service || true
sudo rm -f /etc/systemd/system/wptech-staging-offsite-backup.timer /etc/systemd/system/wptech-staging-offsite-backup.service
sudo systemctl daemon-reload
```

### 7.3 Independent retrieval on the Windows recovery workstation

For independent retrieval on the recovery workstation, fetch all three `<backup-id>-{data.tar.gz,session.sql.gz,manifest.sha256}.age` objects from `wptech-gdrive:WPTech-Backups/staging/<backup-id>/` with `rclone copyto` into a new restricted directory. Decrypt each with `age --decrypt --identity <path-to-age-identity.txt> --output <new-file> <ciphertext-file>`. Then run `verify-backup.js`, `restore-app-data.js` into a new isolated target, and `restore-session-db-smoke.js` with the decrypted manifest. Keep ciphertext and original local backup until validation and approval complete. Never overwrite remote objects or delete remote/local files as cleanup.

Record these separately: encryption implemented; local mocked export test; remote upload/ciphertext retrieval verified (`wptech-staging-20261210T022217.701Z`); scheduled systemd run verified; remote decryption and isolated restore on recovery workstation verified. The last two remain **MANUAL VERIFICATION REQUIRED** until an operator records real evidence.

### 7.4 Adopting a pre-existing verified remote snapshot

If a snapshot was uploaded manually prior to `.offsite-status.json` tracking (for example `wptech-staging-20261210T022217.701Z`), `backup-offsite-staging.js` intentionally fails closed with `remote_already_exists` so it never overwrites an existing remote directory.

**Least-risk recommendation:** Triggering a fresh local backup (`sudo systemctl start wptech-staging-backup.service`) followed by `sudo systemctl start wptech-staging-offsite-backup.service` (or waiting for the next `02:15` local backup window) is the lowest-risk path because it creates a new timestamped snapshot and completes full end-to-end ciphertext verification automatically.

If you need to adopt the existing remote snapshot without waiting for a new local backup:

1. On the **Windows recovery workstation** (where the three `.age` files were downloaded, decrypted with the private key, and verified), generate a SHA-256 checksum file for the three `.age` ciphertext files (format: `<sha256>  <filename>.age`, one per line) and transfer only that public checksum file (never the private key) to `/etc/wptech/adopted-20261210T022217.701Z-ciphertext.sha256` (`0600 root:root`).
2. Run `adopt-offsite-backup.js` on Ubuntu (read-only against Google Drive; downloads and verifies all three `.age` files against the trusted checksum file before writing `.offsite-status.json`):

```bash
sudo env WPTECH_BACKUP_DIR=/var/backups/wptech/staging \
  WPTECH_AGE_RECIPIENT_FILE=/etc/wptech/age-recipient.txt \
  WPTECH_OFFSITE_REMOTE=wptech-gdrive:WPTech-Backups/staging \
  RCLONE_CONFIG=/etc/wptech/rclone.conf \
  /usr/local/bin/node /opt/wptech-staging/backend/scripts/adopt-offsite-backup.js \
  --manifest /var/backups/wptech/staging/wptech-staging-20261210T022217.701Z-manifest.sha256 \
  --checksum-file /etc/wptech/adopted-20261210T022217.701Z-ciphertext.sha256
sudo /usr/local/bin/node /opt/wptech-staging/backend/scripts/offsite-backup-status.js
```

## 8. Monitoring and alerting

The safe local status probe is `backend/scripts/backup-status.js` (`wptech.backup.status`), and the read-only offsite status probe is `backend/scripts/offsite-backup-status.js` (`wptech.backup.offsite.status`). Both print one JSON object and do not display data, credentials, OAuth tokens, or SQL. `ops/zabbix/wptech-backup-userparameter.conf` defines both Zabbix Agent 2 keys, and `ops/zabbix/wptech-backup-status.sudoers.example` permits only those two root-owned Node scripts. See `ops/zabbix/zabbix-7.4-offsite-backup-guide.md` for Zabbix 7.4 item definitions, JSONPath preprocessing, trigger expressions, and recovery guidance. Review the exact release path and use `visudo -c` before installation. Do not expose a public metrics endpoint or alter the existing Telegram action automatically.

After confirming the installed agent's include directory, install the examples and validate them before restarting the agent:

```bash
sudo install -o root -g root -m 0644 /opt/wptech-staging/ops/zabbix/wptech-backup-userparameter.conf /etc/zabbix/zabbix_agent2.d/wptech-backup.conf
sudo install -o root -g root -m 0440 /opt/wptech-staging/ops/zabbix/wptech-backup-status.sudoers.example /etc/sudoers.d/wptech-backup-status
sudo visudo -c
sudo -u zabbix /usr/bin/sudo -n /usr/local/bin/node /opt/wptech-staging/backend/scripts/backup-status.js
sudo -u zabbix /usr/bin/sudo -n /usr/local/bin/node /opt/wptech-staging/backend/scripts/offsite-backup-status.js
```

Only after explicit monitoring-change approval, restart the correct existing agent service and request `wptech.backup.status` using the host's approved Zabbix test path. Confirm the JSON item and deliver a non-production test alert; restore the prior agent config if validation or the alert fails. Do not use the example path/service name without checking the installed agent version.

The probe re-hashes and validates the newest candidate backup, so initially poll no more frequently than every 6 hours and measure host I/O before increasing the frequency. Use journal/service failure signals for faster scheduler-failure alerting; tune all intervals against measured archive size and I/O.

Add Zabbix checks for:

- backend `/api/auth/me` availability from the approved network, MariaDB reachability, and NPM-to-backend connectivity;
- public HTTPS status and certificate expiry;
- container health, restart count, and MariaDB session DB availability;
- local backup status/age, verification failures, free disk and backup growth;
- remote ciphertext upload/retrieval/decryption/restore completion as distinct operator-recorded checks;
- authentication 401/403/429 rates and 5xx rates from existing logs, with no session/token values in log items.

Suggested initial thresholds for review, not guarantees: daily backup older than 26 hours; disk free below 20%; repeated unhealthy backend checks for 5 minutes; certificate expiry under 21 days; authentication/5xx rates above a measured baseline. Test delivery through a non-production test alert and record receipt. No Zabbix/Grafana configuration or alert receipt is claimed here.

## 9. Credential rotation and rollback matrix

No credential is rotated by this repository work. Prior database password values appeared in terminal/chat output; classify the related MariaDB application and backup credentials as **potentially exposed** and schedule controlled rotation. Do not repeat their values.

| Credential | Exposure classification | Priority / dependency |
|---|---|---|
| MariaDB application password | Potentially exposed | High; backend staging/production secret source and DB account |
| MariaDB backup password | Potentially exposed | High; root-only option file and dedicated backup account |
| Administrator password | No evidence of exposure in this context | Rotate if operator audit finds reuse/exposure; preserve emergency admin access |
| `SESSION_SECRET` | No evidence of exposure in this context | Coordinate session invalidation and encrypted SMTP-setting re-entry |
| SMTP OAuth credentials | No evidence of exposure in this context | Rotate at provider if audit finds exposure; staging remains SMTP-disabled |
| NPM administration credential | No evidence of exposure in this context | Rotate through NPM's approved administrative workflow |
| Git deploy key | No evidence of exposure in this context | Rotate/revoke only after verifying all deploy consumers |
| Google Drive OAuth refresh token (`/etc/wptech/rclone.conf`) | High operational risk (expiry/revocation) | Stored root-only `0600`; if Google Cloud OAuth consent is in "Testing" mode, refresh tokens expire every 7 days. Move app to "In production" or monitor `oauth_token_expired` and reconnect via `rclone config reconnect` |
| Age private decryption key | No evidence of exposure in this context | Stored only on Windows recovery workstation; if suspected compromised, create a new keypair/recipient and plan re-encryption of retained backups |

Controlled order: (1) inventory dependent services and approved rollback owners; (2) create/verify a fresh encrypted and isolated backup; (3) create a new least-privilege DB backup account and prove a dump, then update the protected option file and revoke the old account after validation; (4) rotate the application DB account/secret, update the approved secret store, restart only after change approval, verify sessions and health, then revoke the old account; (5) rotate `SESSION_SECRET` in a planned window, expecting all sessions to be invalidated and saved encrypted SMTP settings to need re-entry; (6) rotate provider OAuth/NPM/deploy credentials only with their owners; (7) if the age key is compromised, publish a new recipient, verify new exports and recovery, then handle old ciphertext through an approved incident plan.

For each rotation: capture pre-change health and backup IDs without secret values; map consumers; prepare a time-bounded rollback; apply via secret manager or protected editor, never CLI args/history; verify service and audit logs without printing secrets; revoke old credentials only after successful validation. Roll back configuration/account references, not by exposing old passwords or restoring an untrusted key. Record operator, timestamp, approvals, and evidence in the controlled change system.

## 10. Host-failure and production preflight

On host failure, preserve the old host/volumes for incident review. Provision a replacement with reviewed source, verified Node LTS, Docker, isolated networks, and new isolated data targets. Retrieve/decrypt offsite data on a trusted host; verify checksums, safe archive members, JSON shape, and session dump; restore into isolated JSON and disposable MariaDB resources first. Only after owner/DBA approval, restore to new target storage, configure new secrets, verify SMTP policy, HTTPS, NPM's current trusted proxy IP, login/logout, CSRF, customer isolation, session persistence, health, backup+offsite checks, and monitoring. Do not direct DNS or traffic until the service owner accepts evidence and rollback criteria.

Production preflight requires:

1. Reviewed code and CI evidence for the intended immutable commit.
2. No unresolved critical/high security findings and no committed secrets.
3. Root-owned secrets and least-privilege DB credentials; planned rotation of potentially exposed DB credentials.
4. Verified TLS, live NPM forwarding headers/address, no public backend/DB ports.
5. Docker hardening validated on target host; application and MariaDB persistence confirmed.
6. Successful manual backup, checksum verification, isolated JSON and MariaDB restore.
7. Observed scheduled backup and alert test; retention policy separately approved.
8. Encrypted offsite upload, retrieval, decryption, and isolated restore evidence, or explicit risk acceptance by accountable owners.
9. Approved RPO/RTO, credential rollback, incident contacts, and production deployment/rollback plan.

The repository cannot mark production ready on local tests alone. All unobserved host, external-storage, rotation, monitoring, and deployment controls remain manual verification.
