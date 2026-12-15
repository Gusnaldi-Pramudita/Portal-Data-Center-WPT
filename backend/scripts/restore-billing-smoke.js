#!/usr/bin/env node
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { createGunzip } = require("node:zlib");
const { pipeline } = require("node:stream/promises");
const { setTimeout: delay } = require("node:timers/promises");
const readline = require("node:readline");
const { isSafeTarMember, sha256File, verifyGzipFile } = require("./backup-utils");
const {
  assertIsolatedTmpfsMounts,
  runCapture
} = require("./restore-session-db-smoke");

const DATABASE_READY_TIMEOUT_MS = 120000;
const DATABASE_READY_POLL_INTERVAL_MS = 500;
const MAX_IMPORT_STDERR_BYTES = 8192;

function log(level, event, details = {}) {
  process.stdout.write(`${JSON.stringify({ timestamp: new Date().toISOString(), level, event, ...details })}\n`);
}

function classifyMySqlError(stderr) {
  const match = String(stderr || "").match(/^\s*ERROR\s+(\d{4,5})\b/im);
  const mySqlErrorCode = match ? Number(match[1]) : undefined;
  const categories = {
    1044: "database_access_denied",
    1045: "database_access_denied",
    1049: "database_not_found",
    1064: "sql_syntax_error",
    1146: "table_not_found",
    2002: "database_connection_error",
    2003: "database_connection_error",
    2005: "database_connection_error",
    2006: "database_connection_lost",
    2013: "database_connection_lost"
  };
  return {
    category: categories[mySqlErrorCode] || (mySqlErrorCode ? "mysql_error" : "import_process_error"),
    mySqlErrorCode
  };
}

function createMySqlImportError(category, {
  exitCode,
  signal,
  mySqlErrorCode,
  stderrTruncated = false
} = {}) {
  const status = Number.isInteger(exitCode)
    ? `exit code ${exitCode}`
    : signal ? `signal ${signal}` : "no exit status";
  const codeText = Number.isInteger(mySqlErrorCode) ? `; MySQL error ${mySqlErrorCode}` : "";
  const error = new Error(`MySQL restore failed (${category}; ${status}${codeText}).`);
  error.code = "SQL_IMPORT_FAILED";
  error.category = category;
  if (Number.isInteger(exitCode)) error.exitCode = exitCode;
  if (signal) error.signal = signal;
  if (Number.isInteger(mySqlErrorCode)) error.mySqlErrorCode = mySqlErrorCode;
  if (stderrTruncated) error.stderrTruncated = true;
  return error;
}

async function verifyBillingManifest(manifestPath) {
  const resolved = path.resolve(manifestPath);
  const name = path.basename(resolved);
  const match = name.match(/^(wptech-billing-staging-\d{8}T\d{6}\.\d{3}Z)-manifest\.sha256$/);
  if (!match) {
    throw new Error("Billing backup manifest filename is invalid.");
  }
  const dir = path.dirname(resolved);
  const content = await fsp.readFile(resolved, "utf8");
  const lines = content.trim().split(/\r?\n/);
  const expected = [`${match[1]}-pdfs.tar.gz`, `${match[1]}-db.sql.gz`];
  if (lines.length !== expected.length) {
    throw new Error("Billing backup manifest is incomplete.");
  }
  const entries = [];
  for (const line of lines) {
    const parsed = line.match(/^([a-f0-9]{64})  ([A-Za-z0-9._-]+)$/);
    if (!parsed || !expected.includes(parsed[2])) {
      throw new Error("Billing backup manifest contains an invalid entry.");
    }
    const filePath = path.join(dir, parsed[2]);
    if (await sha256File(filePath) !== parsed[1]) {
      throw new Error("Billing backup artifact checksum does not match.");
    }
    await verifyGzipFile(filePath);
    entries.push({ name: parsed[2], path: filePath });
  }
  return { id: match[1], directory: dir, entries };
}

async function verifySafePdfArchive(archivePath) {
  const child = spawn("tar", ["-tzf", archivePath], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  let unsafe = false;
  let fileCount = 0;
  child.stderr.on("data", () => {});
  const exitPromise = new Promise((resolve, reject) => {
    child.once("error", () => reject(new Error("tar is unavailable.")));
    child.once("close", resolve);
  }).then((code) => ({ code }), (error) => ({ error }));
  const lines = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
  for await (const name of lines) {
    if (!isSafeTarMember(name)) unsafe = true;
    if (!name.endsWith("/")) fileCount += 1;
  }
  const exitResult = await exitPromise;
  if (exitResult.error || exitResult.code !== 0 || unsafe) {
    throw new Error("Billing PDF archive failed member-path validation.");
  }
  return fileCount;
}

async function collectMySqlStartupDiagnostics(containerId, runCommand) {
  const parts = [];
  try {
    const status = await runCommand("docker", [
      "inspect", "--format", "{{.State.Status}} (exit={{.State.ExitCode}})", containerId
    ], { timeoutMs: 5000 });
    parts.push(`state=${status}`);
  } catch {
    parts.push("state=unavailable");
  }
  try {
    const logs = await runCommand("docker", [
      "logs", "--tail", "25", containerId
    ], { timeoutMs: 5000 });
    const sanitized = logs
      .split(/\r?\n/)
      .filter((line) => /error|fatal|uninitialized|password|access denied|permission|innodb/i.test(line))
      .slice(-5)
      .join(" | ")
      .slice(0, 400);
    if (sanitized) parts.push(`diagnostics=${sanitized}`);
  } catch {
    // Ignore log capture errors
  }
  return parts.join("; ");
}

async function waitForMySqlReady({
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

  while (now() < deadline) {
    attempts += 1;
    const remainingBeforeAttempt = deadline - now();
    try {
      // Use explicit TCP (127.0.0.1:3306) so we never match MySQL's temporary
      // --skip-networking initialization server that only listens on Unix socket.
      const selectedDatabase = await runCommand("docker", [
        "exec", containerId, "mysql", "--protocol=TCP", "--host=127.0.0.1", "--port=3306",
        "--user=root", "--database", databaseName,
        "--connect-timeout=5", "--skip-column-names", "--batch",
        "--execute", "SELECT DATABASE()"
      ], { timeoutMs: Math.min(10000, remainingBeforeAttempt) });
      if (selectedDatabase === databaseName) return { attempts };
    } catch {
      try {
        const state = await runCommand("docker", [
          "inspect", "--format", "{{.State.Running}}", containerId
        ], { timeoutMs: 3000 });
        if (state === "false") {
          const diagnostics = await collectMySqlStartupDiagnostics(containerId, runCommand);
          throw new Error(`Isolated MySQL container exited during startup (${diagnostics}).`);
        }
      } catch (inspectError) {
        if (inspectError.message.includes("exited during startup")) throw inspectError;
      }
    }

    const remainingMs = deadline - now();
    if (remainingMs <= 0) break;
    await sleep(Math.min(pollIntervalMs, remainingMs));
  }

  const diagnostics = await collectMySqlStartupDiagnostics(containerId, runCommand);
  throw new Error(`Isolated MySQL initialization timed out after ${timeoutMs} ms (${attempts} attempts; ${diagnostics}).`);
}

async function importMySqlDump(containerId, databaseName, dumpPath, spawnProcess = spawn) {
  let child;
  try {
    child = spawnProcess("docker", [
      "exec", "-i", containerId, "mysql", "--protocol=TCP", "--host=127.0.0.1", "--port=3306",
      "--user=root", "--database", databaseName
    ], { windowsHide: true, stdio: ["pipe", "ignore", "pipe"] });
  } catch {
    throw createMySqlImportError("docker_unavailable");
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
  if (exit.spawnError) throw createMySqlImportError("docker_unavailable");

  if (streamError && ["Z_DATA_ERROR", "Z_BUF_ERROR"].includes(streamError.code)) {
    throw createMySqlImportError("invalid_compressed_dump", {
      exitCode: exit.code,
      signal: exit.signal
    });
  }
  if (streamError && exit.code === 0) {
    throw createMySqlImportError("dump_stream_error", {
      exitCode: exit.code,
      signal: exit.signal
    });
  }
  if (exit.code !== 0) {
    const diagnostic = classifyMySqlError(Buffer.concat(stderrChunks).toString("utf8"));
    throw createMySqlImportError(diagnostic.category, {
      exitCode: exit.code,
      signal: exit.signal,
      mySqlErrorCode: diagnostic.mySqlErrorCode,
      stderrTruncated
    });
  }
  if (streamError) {
    throw createMySqlImportError("dump_stream_error", {
      exitCode: exit.code,
      signal: exit.signal
    });
  }
}

async function restoreBillingDatabaseSmoke({
  manifestPath,
  env = process.env,
  runCommand = runCapture,
  importDump = importMySqlDump,
  restorePdfArchive = true,
  verifyPdfArchive = verifySafePdfArchive
} = {}) {
  const databaseName = env.WPTECH_BILLING_DB_NAME || "wptech_billing_staging";
  const image = env.WPTECH_RESTORE_MYSQL_IMAGE || "mysql:8.4";
  if (!/^[A-Za-z0-9_]+$/.test(databaseName) || !/^[A-Za-z0-9./:_-]+$/.test(image)) {
    throw new Error("Database name or MySQL image contains unsupported characters.");
  }
  const backup = await verifyBillingManifest(manifestPath);
  const sqlDump = backup.entries.find((entry) => entry.name.endsWith("-db.sql.gz"));
  const pdfArchive = backup.entries.find((entry) => entry.name.endsWith("-pdfs.tar.gz"));
  const containerName = `wptech-billing-restore-test-${randomUUID()}`;
  const pdfRestoreDir = path.join(os.tmpdir(), "wptech-restore-tests", `wptech-billing-pdf-${randomUUID()}`);
  let containerId;
  let pdfRestoredCount = 0;

  try {
    if (restorePdfArchive && pdfArchive) {
      pdfRestoredCount = await verifyPdfArchive(pdfArchive.path);
      await fsp.mkdir(pdfRestoreDir, { recursive: true, mode: 0o700 });
      await runCommand("tar", ["-xzf", pdfArchive.path, "-C", pdfRestoreDir, "--no-same-owner", "--no-same-permissions"]);
    }

    await runCommand("docker", ["image", "inspect", "--format", "{{.Id}}", image]);
    containerId = await runCommand("docker", [
      "run", "--detach", "--rm", "--name", containerName, "--network", "none",
      "--tmpfs", "/var/lib/mysql:rw,noexec,nosuid,size=512m",
      "--tmpfs", "/run/mysqld:rw,noexec,nosuid,size=64m",
      "--env", "MYSQL_ALLOW_EMPTY_PASSWORD=1",
      "--env", `MYSQL_DATABASE=${databaseName}`,
      image
    ]);
    const inspectOutput = await runCommand("docker", ["inspect", "--format", "{{json .}}", containerId]);
    assertIsolatedTmpfsMounts(inspectOutput);
    await waitForMySqlReady({ containerId, databaseName, runCommand });
    await importDump(containerId, databaseName, sqlDump.path);
    const invoiceCountText = await runCommand("docker", [
      "exec", containerId, "mysql", "--protocol=TCP", "--host=127.0.0.1", "--port=3306",
      "--user=root", "--database", databaseName,
      "--skip-column-names", "--batch", "-e", "SELECT COUNT(*) FROM `invoices`"
    ]);
    if (!/^\d+$/.test(invoiceCountText)) {
      throw new Error("Restored billing invoices table could not be queried.");
    }
    return {
      backupId: backup.id,
      restoredInvoiceRows: Number(invoiceCountText),
      restoredPdfFiles: pdfRestoredCount
    };
  } finally {
    await fsp.rm(pdfRestoreDir, { recursive: true, force: true }).catch(() => {});
    if (containerId) {
      await runCommand("docker", ["stop", "--time", "10", containerId], { timeoutMs: 15000 })
        .catch(() => runCommand("docker", ["rm", "--force", "--volumes", containerId], { timeoutMs: 15000 }))
        .catch(() => {});
    }
  }
}

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== "--manifest") {
    log("error", "billing_restore_failed", { message: "Usage: node restore-billing-smoke.js --manifest <manifest>" });
    process.exitCode = 1;
  } else {
    restoreBillingDatabaseSmoke({ manifestPath: path.resolve(args[1]) })
      .then((result) => log("info", "billing_restore_verified", result))
      .catch((error) => {
        log("error", "billing_restore_failed", {
          message: error.message,
          ...(error.category ? { category: error.category } : {}),
          ...(Number.isInteger(error.mySqlErrorCode) ? { mySqlErrorCode: error.mySqlErrorCode } : {})
        });
        process.exitCode = 1;
      });
  }
}

module.exports = {
  classifyMySqlError,
  collectMySqlStartupDiagnostics,
  importMySqlDump,
  restoreBillingDatabaseSmoke,
  verifyBillingManifest,
  verifySafePdfArchive,
  waitForMySqlReady
};
