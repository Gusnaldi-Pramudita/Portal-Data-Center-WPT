const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const servicePath = path.join(__dirname, "..", "..", "..", "ops", "systemd", "wptech-staging-backup.service");
const service = fs.readFileSync(servicePath, "utf8");

test("staging backup service checks credentials with a supported fail-closed preflight", () => {
  assert.doesNotMatch(service, /^\s*ConditionPathIsRegular\s*=/m);
  assert.deepEqual(service.match(/^ExecStartPre=.*$/gm), [
    "ExecStartPre=/usr/bin/test -f /etc/wptech/backup-mariadb.cnf",
    "ExecStartPre=/usr/bin/test -x /usr/local/bin/node"
  ]);
  assert.ok(service.indexOf("ExecStartPre=/usr/bin/test -f") < service.indexOf("ExecStart="));
});

test("staging backup service retains its backup command and systemd sandbox", () => {
  for (const directive of [
    "ExecStart=/usr/bin/flock --nonblock --conflict-exit-code=75 /run/lock/wptech-staging-backup.lock /usr/local/bin/node /opt/wptech-staging/backend/scripts/backup-staging.js",
    "NoNewPrivileges=yes",
    "PrivateDevices=yes",
    "PrivateTmp=yes",
    "ProtectHome=yes",
    "ProtectSystem=strict",
    "ProtectKernelTunables=yes",
    "ProtectKernelModules=yes",
    "ProtectKernelLogs=yes",
    "ProtectControlGroups=yes",
    "RestrictSUIDSGID=yes",
    "RestrictAddressFamilies=AF_UNIX",
    "ReadWritePaths=/var/backups/wptech/staging /run/lock /run/wptech-staging-backup"
  ]) {
    assert.ok(service.includes(directive), `Missing preserved unit directive: ${directive}`);
  }
});

const offsiteServicePath = path.join(__dirname, "..", "..", "..", "ops", "systemd", "wptech-staging-offsite-backup.service");
const offsiteTimerPath = path.join(__dirname, "..", "..", "..", "ops", "systemd", "wptech-staging-offsite-backup.timer");
const offsiteService = fs.readFileSync(offsiteServicePath, "utf8");
const offsiteTimer = fs.readFileSync(offsiteTimerPath, "utf8");

test("staging offsite backup service checks tools/configs fail-closed without Docker socket access", () => {
  assert.doesNotMatch(offsiteService, /docker\.sock/);
  assert.doesNotMatch(offsiteService, /WPTECH_AGE_IDENTITY_FILE/);
  assert.deepEqual(offsiteService.match(/^ExecStartPre=.*$/gm), [
    "ExecStartPre=/usr/bin/test -f /etc/wptech/rclone.conf",
    "ExecStartPre=/usr/bin/test -f /etc/wptech/age-recipient.txt",
    "ExecStartPre=/usr/bin/test -x /usr/local/bin/node",
    "ExecStartPre=/usr/bin/test -x /usr/local/bin/age",
    "ExecStartPre=/usr/bin/test -x /usr/bin/rclone"
  ]);
  for (const directive of [
    "After=network-online.target wptech-staging-backup.service",
    "ExecStart=/usr/bin/flock --nonblock --conflict-exit-code=75 /run/lock/wptech-staging-offsite-backup.lock /usr/local/bin/node /opt/wptech-staging/backend/scripts/backup-offsite-staging.js",
    "NoNewPrivileges=yes",
    "ProtectSystem=strict",
    "RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX",
    "ReadWritePaths=/var/backups/wptech/staging /run/lock /etc/wptech/rclone.conf"
  ]) {
    assert.ok(offsiteService.includes(directive), `Missing offsite unit directive: ${directive}`);
  }
});

test("staging offsite backup timer schedules after local backup window", () => {
  assert.ok(offsiteTimer.includes("OnCalendar=*-*-* 03:30:00"));
  assert.ok(offsiteTimer.includes("Persistent=true"));
  assert.ok(offsiteTimer.includes("Unit=wptech-staging-offsite-backup.service"));
});

const billingBackupService = fs.readFileSync(
  path.join(__dirname, "..", "..", "..", "ops", "systemd", "wptech-staging-billing-backup.service"),
  "utf8"
);
const billingBackupTimer = fs.readFileSync(
  path.join(__dirname, "..", "..", "..", "ops", "systemd", "wptech-staging-billing-backup.timer"),
  "utf8"
);
const billingOffsiteService = fs.readFileSync(
  path.join(__dirname, "..", "..", "..", "ops", "systemd", "wptech-staging-billing-offsite.service"),
  "utf8"
);
const billingOffsiteTimer = fs.readFileSync(
  path.join(__dirname, "..", "..", "..", "ops", "systemd", "wptech-staging-billing-offsite.timer"),
  "utf8"
);

test("staging billing backup and offsite services enforce non-overlapping schedules and sandboxing", () => {
  assert.ok(billingBackupService.includes("After=docker.service wptech-staging-backup.service"));
  assert.ok(billingBackupService.includes("flock --nonblock --conflict-exit-code=75 /run/lock/wptech-staging-billing-backup.lock"));
  assert.ok(billingBackupTimer.includes("OnCalendar=*-*-* 02:45:00"));

  assert.doesNotMatch(billingOffsiteService, /docker\.sock/);
  assert.ok(billingOffsiteService.includes("After=network-online.target wptech-staging-billing-backup.service wptech-staging-offsite-backup.service"));
  assert.ok(billingOffsiteService.includes("flock --nonblock --conflict-exit-code=75 /run/lock/wptech-staging-billing-offsite.lock"));
  assert.ok(billingOffsiteTimer.includes("OnCalendar=*-*-* 04:00:00"));
});

