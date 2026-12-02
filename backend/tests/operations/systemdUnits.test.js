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
