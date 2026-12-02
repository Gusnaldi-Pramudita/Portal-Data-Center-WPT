#!/usr/bin/env node
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { createGunzip } = require("node:zlib");
const { pipeline } = require("node:stream/promises");
const {
  verifyBackupSet
} = require("./backup-utils");

function log(level, event, details = {}) {
  process.stdout.write(`${JSON.stringify({ timestamp: new Date().toISOString(), level, event, ...details })}\n`);
}

function runCapture(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    const output = [];
    let length = 0;
    child.stdout.on("data", (chunk) => {
      length += chunk.length;
      if (length <= 1024 * 1024) output.push(chunk);
      else child.kill();
    });
    child.stderr.on("data", () => {});
    child.once("error", () => reject(new Error(`${command} is unavailable.`)));
    child.once("close", (code) => {
      if (code !== 0) reject(new Error(`${command} exited with code ${code}.`));
      else resolve(Buffer.concat(output).toString("utf8").trim());
    });
  });
}

const expectedTmpfsMounts = new Map([
  ["/var/lib/mysql", ["rw", "noexec", "nosuid", "size=512m"]],
  ["/run/mysqld", ["rw", "noexec", "nosuid", "size=64m"]]
]);

function assertIsolatedTmpfsMounts(inspectOutput) {
  let inspect;
  try {
    inspect = JSON.parse(inspectOutput);
  } catch {
    throw new Error("Isolated MariaDB container returned malformed Docker inspect output.");
  }

  const tmpfs = inspect && inspect.HostConfig && inspect.HostConfig.Tmpfs;
  const mounts = inspect && inspect.Mounts;
  if (!tmpfs || typeof tmpfs !== "object" || Array.isArray(tmpfs) ||
    !Array.isArray(mounts) || Object.keys(tmpfs).length !== expectedTmpfsMounts.size) {
    throw new Error("Isolated MariaDB container has an unsafe or unexpected mount configuration.");
  }

  for (const [destination, expectedOptions] of expectedTmpfsMounts) {
    const options = tmpfs[destination];
    if (typeof options !== "string") {
      throw new Error("Isolated MariaDB container has an unsafe or unexpected mount configuration.");
    }
    const actualOptions = options.split(",");
    if (actualOptions.length !== expectedOptions.length ||
      expectedOptions.some((option) => !actualOptions.includes(option))) {
      throw new Error("Isolated MariaDB container has an unsafe or unexpected mount configuration.");
    }
  }

  const mountedDestinations = new Set();
  for (const mount of mounts) {
    if (!mount || typeof mount !== "object" || Array.isArray(mount) ||
      mount.Type !== "tmpfs" || !expectedTmpfsMounts.has(mount.Destination) ||
      mountedDestinations.has(mount.Destination)) {
      throw new Error("Isolated MariaDB container has an unsafe or unexpected mount configuration.");
    }
    mountedDestinations.add(mount.Destination);
  }
  if (mounts.length > 0 && mountedDestinations.size !== expectedTmpfsMounts.size) {
    throw new Error("Isolated MariaDB container has an unsafe or unexpected mount configuration.");
  }
}

async function importSql(containerId, databaseName, dumpPath) {
  const child = spawn("docker", [
    "exec", "-i", containerId, "mariadb", "--user=root", "--database", databaseName
  ], { windowsHide: true, stdio: ["pipe", "ignore", "pipe"] });
  child.stderr.on("data", () => {});
  const importPromise = pipeline(fs.createReadStream(dumpPath), createGunzip(), child.stdin);
  const exitPromise = new Promise((resolve, reject) => {
    child.once("error", () => reject(new Error("docker is unavailable.")));
    child.once("close", (code) => {
      if (code !== 0) reject(new Error("SQL restore command failed."));
      else resolve();
    });
  });
  await Promise.all([importPromise, exitPromise]);
}

async function restoreSessionDatabaseSmoke({
  manifestPath,
  env = process.env,
  runCommand = runCapture,
  importDump = importSql
} = {}) {
  if (!manifestPath) throw new Error("A verified backup manifest is required.");
  const databaseName = env.WPTECH_SESSION_DB_NAME || "wptech_portal_staging";
  const image = env.WPTECH_RESTORE_MARIADB_IMAGE || "mariadb:11.4";
  if (!/^[A-Za-z0-9_]+$/.test(databaseName) || !/^[A-Za-z0-9./:_-]+$/.test(image)) {
    throw new Error("Database name or MariaDB image contains unsupported characters.");
  }
  const backup = await verifyBackupSet(manifestPath);
  const sqlDump = backup.entries.find((entry) => entry.name.endsWith("-session.sql.gz"));
  const containerName = `wptech-restore-test-${randomUUID()}`;
  let containerId;
  let stage = "preflight";
  let operationError;

  try {
    await runCommand("docker", ["image", "inspect", "--format", "{{.Id}}", image]);
    stage = "start_isolated_database";
    containerId = await runCommand("docker", [
      "run", "--detach", "--rm", "--name", containerName, "--network", "none",
      "--tmpfs", "/var/lib/mysql:rw,noexec,nosuid,size=512m",
      "--tmpfs", "/run/mysqld:rw,noexec,nosuid,size=64m",
      "--env", "MARIADB_ALLOW_EMPTY_ROOT_PASSWORD=1",
      "--env", `MARIADB_DATABASE=${databaseName}`,
      image
    ]);

    const inspectOutput = await runCommand("docker", [
      "inspect", "--format", "{{json .}}", containerId
    ]);
    assertIsolatedTmpfsMounts(inspectOutput);

    stage = "wait_for_database";
    let ready = false;
    for (let attempt = 0; attempt < 60; attempt += 1) {
      try {
        await runCommand("docker", ["exec", containerId, "mariadb-admin", "--user=root", "ping", "--silent"]);
        ready = true;
        break;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }
    if (!ready) throw new Error("Isolated MariaDB did not become ready.");

    stage = "restore_session_dump";
    await importDump(containerId, databaseName, sqlDump.path);
    stage = "verify_restored_sessions";
    const rowCountText = await runCommand("docker", [
      "exec", containerId, "mariadb", "--user=root", "--database", databaseName,
      "--skip-column-names", "--batch", "-e", "SELECT COUNT(*) FROM `sessions`"
    ]);
    if (!/^\d+$/.test(rowCountText)) throw new Error("Restored sessions table could not be queried.");
    return { backupId: backup.id, restoredSessionRows: Number(rowCountText) };
  } catch (error) {
    operationError = error;
    throw error;
  } finally {
    if (containerId) {
      try {
        await runCommand("docker", ["stop", "--time", "10", containerId]);
      } catch (error) {
        log("error", "isolated_database_cleanup_failed", { containerId, stage, message: error.message });
        if (!operationError) throw new Error("Isolated MariaDB restore succeeded, but its temporary container could not be stopped.");
      }
    }
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== "--manifest") {
    throw new Error("Usage: node restore-session-db-smoke.js --manifest <backup-manifest>");
  }
  const result = await restoreSessionDatabaseSmoke({ manifestPath: path.resolve(args[1]) });
  log("info", "isolated_session_database_restore_verified", result);
}

if (require.main === module) {
  main().catch((error) => {
    log("error", "isolated_session_database_restore_failed", { message: error.message });
    process.exitCode = 1;
  });
}

module.exports = { assertIsolatedTmpfsMounts, restoreSessionDatabaseSmoke };
