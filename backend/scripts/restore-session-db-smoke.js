#!/usr/bin/env node
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { createGunzip } = require("node:zlib");
const { pipeline } = require("node:stream/promises");
const { setTimeout: delay } = require("node:timers/promises");
const {
  verifyBackupSet
} = require("./backup-utils");

const DATABASE_READY_TIMEOUT_MS = 120000;
const DATABASE_READY_POLL_INTERVAL_MS = 500;
const MAX_IMPORT_STDERR_BYTES = 8192;

function log(level, event, details = {}) {
  process.stdout.write(`${JSON.stringify({ timestamp: new Date().toISOString(), level, event, ...details })}\n`);
}

function safeErrorDetails(error) {
  const details = { message: error.message };
  if (error.code === "SQL_IMPORT_FAILED") {
    details.category = error.category;
    details.exitCode = error.exitCode;
    details.mariaDbErrorCode = error.mariaDbErrorCode;
    details.stderrTruncated = error.stderrTruncated || undefined;
  } else if (error.code === "MARIADB_INIT_TIMEOUT") {
    details.category = "database_initialization_timeout";
    details.attempts = error.attempts;
    details.lastExitCode = error.lastExitCode;
  }
  return details;
}

function runCapture(command, args, { timeoutMs } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    const output = [];
    let length = 0;
    let timedOut = false;
    let timeout;
    const clearTimeoutHandle = () => {
      if (timeout) clearTimeout(timeout);
    };
    child.stdout.on("data", (chunk) => {
      length += chunk.length;
      if (length <= 1024 * 1024) output.push(chunk);
      else child.kill();
    });
    child.stderr.on("data", () => {});
    child.once("error", () => {
      clearTimeoutHandle();
      const error = timedOut
        ? new Error(`${command} timed out.`)
        : new Error(`${command} is unavailable.`);
      error.code = timedOut ? "COMMAND_TIMEOUT" : "COMMAND_UNAVAILABLE";
      reject(error);
    });
    child.once("close", (code) => {
      clearTimeoutHandle();
      if (timedOut) {
        const error = new Error(`${command} timed out.`);
        error.code = "COMMAND_TIMEOUT";
        reject(error);
      }
      else if (code !== 0) {
        const error = new Error(`${command} exited with code ${code}.`);
        error.code = "COMMAND_FAILED";
        error.exitCode = code;
        reject(error);
      }
      else resolve(Buffer.concat(output).toString("utf8").trim());
    });
    if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
      timeout = setTimeout(() => {
        timedOut = true;
        child.kill();
      }, timeoutMs);
    }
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

async function waitForDatabaseReady({
  containerId,
  databaseName,
  runCommand,
  timeoutMs = DATABASE_READY_TIMEOUT_MS,
  pollIntervalMs = DATABASE_READY_POLL_INTERVAL_MS,
  sleep = delay,
  now = Date.now
}) {
  const deadline = now() + timeoutMs;
  let attempts = 0;
  let lastExitCode;

  while (now() < deadline) {
    attempts += 1;
    const remainingBeforeAttempt = deadline - now();
    try {
      const selectedDatabase = await runCommand("docker", [
        "exec", containerId, "mariadb", "--user=root", "--database", databaseName,
        "--connect-timeout=5", "--skip-column-names", "--batch",
        "--execute", "SELECT DATABASE()"
      ], { timeoutMs: Math.min(10000, remainingBeforeAttempt) });
      if (selectedDatabase === databaseName) return { attempts };
    } catch (error) {
      if (error && error.code === "COMMAND_UNAVAILABLE") {
        throw new Error("Docker is unavailable while waiting for isolated MariaDB initialization.");
      }
      if (error && Number.isInteger(error.exitCode)) lastExitCode = error.exitCode;
    }

    const remainingMs = deadline - now();
    if (remainingMs <= 0) break;
    await sleep(Math.min(pollIntervalMs, remainingMs));
  }

  const lastExitMessage = Number.isInteger(lastExitCode)
    ? ` Last query exited with code ${lastExitCode}.`
    : "";
  const error = new Error(
    `Isolated MariaDB initialization timed out after ${timeoutMs} ms (${attempts} attempts) ` +
    `waiting for database "${databaseName}" to accept queries.${lastExitMessage}`
  );
  error.code = "MARIADB_INIT_TIMEOUT";
  error.attempts = attempts;
  if (Number.isInteger(lastExitCode)) error.lastExitCode = lastExitCode;
  throw error;
}

function classifyMariaDbError(stderr) {
  const match = stderr.match(/^\s*ERROR\s+(\d{4,5})\b/im);
  const mariaDbErrorCode = match ? Number(match[1]) : undefined;
  const categories = {
    1044: "database_access_denied",
    1045: "database_access_denied",
    1049: "database_not_found",
    1064: "sql_syntax_error",
    1146: "table_not_found",
    2002: "database_connection_error",
    2003: "database_connection_error",
    2005: "database_connection_error"
  };
  return {
    category: categories[mariaDbErrorCode] || (mariaDbErrorCode ? "mariadb_error" : "import_process_error"),
    mariaDbErrorCode
  };
}

function createImportError(category, {
  exitCode,
  signal,
  mariaDbErrorCode,
  stderrTruncated = false
} = {}) {
  const status = Number.isInteger(exitCode)
    ? `exit code ${exitCode}`
    : signal ? `signal ${signal}` : "no exit status";
  const mariaDbCode = Number.isInteger(mariaDbErrorCode)
    ? `; MariaDB error ${mariaDbErrorCode}`
    : "";
  const error = new Error(`SQL restore failed (${category}; ${status}${mariaDbCode}).`);
  error.code = "SQL_IMPORT_FAILED";
  error.category = category;
  if (Number.isInteger(exitCode)) error.exitCode = exitCode;
  if (signal) error.signal = signal;
  if (Number.isInteger(mariaDbErrorCode)) error.mariaDbErrorCode = mariaDbErrorCode;
  if (stderrTruncated) error.stderrTruncated = true;
  return error;
}

async function importSql(containerId, databaseName, dumpPath, spawnProcess = spawn) {
  let child;
  try {
    child = spawnProcess("docker", [
      "exec", "-i", containerId, "mariadb", "--user=root", "--database", databaseName
    ], { windowsHide: true, stdio: ["pipe", "ignore", "pipe"] });
  } catch {
    throw createImportError("docker_unavailable");
  }

  const stderrChunks = [];
  let stderrBytes = 0;
  let stderrTruncated = false;
  child.stderr.on("data", (chunk) => {
    const remaining = MAX_IMPORT_STDERR_BYTES - stderrBytes;
    if (remaining > 0) {
      const captured = chunk.subarray(0, remaining);
      stderrChunks.push(captured);
      stderrBytes += captured.length;
    }
    if (chunk.length > remaining) stderrTruncated = true;
  });

  const exitPromise = new Promise((resolve) => {
    child.once("error", () => resolve({ spawnError: true }));
    child.once("close", (code, signal) => resolve({ code, signal }));
  });
  let streamError;
  try {
    await pipeline(fs.createReadStream(dumpPath), createGunzip(), child.stdin);
  } catch (error) {
    streamError = error;
    if (child.exitCode === null && child.signalCode === null) child.kill();
  }
  const exit = await exitPromise;
  if (exit.spawnError) throw createImportError("docker_unavailable");

  if (streamError && ["Z_DATA_ERROR", "Z_BUF_ERROR"].includes(streamError.code)) {
    throw createImportError("invalid_compressed_dump", {
      exitCode: exit.code,
      signal: exit.signal
    });
  }
  if (streamError && exit.code === 0) {
    throw createImportError("dump_stream_error", {
      exitCode: exit.code,
      signal: exit.signal
    });
  }
  if (exit.code !== 0) {
    const diagnostic = classifyMariaDbError(Buffer.concat(stderrChunks).toString("utf8"));
    throw createImportError(diagnostic.category, {
      exitCode: exit.code,
      signal: exit.signal,
      mariaDbErrorCode: diagnostic.mariaDbErrorCode,
      stderrTruncated
    });
  }
  if (streamError) {
    throw createImportError("dump_stream_error", {
      exitCode: exit.code,
      signal: exit.signal
    });
  }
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
    await waitForDatabaseReady({ containerId, databaseName, runCommand });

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
        await runCommand("docker", ["stop", "--time", "10", containerId], { timeoutMs: 15000 });
      } catch {
        try {
          await runCommand("docker", ["rm", "--force", "--volumes", containerId], { timeoutMs: 15000 });
          log("warn", "isolated_database_force_removed", { containerId, stage });
        } catch {
          log("error", "isolated_database_cleanup_failed", { containerId, stage });
          if (!operationError) {
            throw new Error("Isolated MariaDB restore completed, but its temporary container could not be stopped or removed.");
          }
        }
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
    log("error", "isolated_session_database_restore_failed", safeErrorDetails(error));
    process.exitCode = 1;
  });
}

module.exports = {
  assertIsolatedTmpfsMounts,
  importSql,
  runCapture,
  restoreSessionDatabaseSmoke,
  waitForDatabaseReady
};
