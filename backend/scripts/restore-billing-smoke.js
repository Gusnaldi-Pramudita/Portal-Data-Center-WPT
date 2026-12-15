#!/usr/bin/env node
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { createGunzip } = require("node:zlib");
const { pipeline } = require("node:stream/promises");
const { setTimeout: delay } = require("node:timers/promises");
const { sha256File, verifyGzipFile } = require("./backup-utils");
const {
  assertIsolatedTmpfsMounts,
  runCapture
} = require("./restore-session-db-smoke");

const DATABASE_READY_TIMEOUT_MS = 120000;
const DATABASE_READY_POLL_INTERVAL_MS = 500;

function log(level, event, details = {}) {
  process.stdout.write(`${JSON.stringify({ timestamp: new Date().toISOString(), level, event, ...details })}\n`);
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
      const selectedDatabase = await runCommand("docker", [
        "exec", containerId, "mysql", "--user=root", "--database", databaseName,
        "--connect-timeout=5", "--skip-column-names", "--batch",
        "--execute", "SELECT DATABASE()"
      ], { timeoutMs: Math.min(10000, remainingBeforeAttempt) });
      if (selectedDatabase === databaseName) return { attempts };
    } catch {
      // Retry until deadline
    }

    const remainingMs = deadline - now();
    if (remainingMs <= 0) break;
    await sleep(Math.min(pollIntervalMs, remainingMs));
  }

  throw new Error(`Isolated MySQL initialization timed out after ${timeoutMs} ms (${attempts} attempts).`);
}

async function importMySqlDump(containerId, databaseName, dumpPath, spawnProcess = spawn) {
  const child = spawnProcess("docker", [
    "exec", "-i", containerId, "mysql", "--user=root", "--database", databaseName
  ], { windowsHide: true, stdio: ["pipe", "ignore", "pipe"] });

  child.stderr.on("data", () => {});
  const exitPromise = new Promise((resolve) => {
    child.once("error", () => resolve({ spawnError: true }));
    child.once("close", (code) => resolve({ code }));
  });

  try {
    await pipeline(fs.createReadStream(dumpPath), createGunzip(), child.stdin);
  } catch (error) {
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await exitPromise;
    throw new Error(`MySQL dump stream failed: ${error.message}`);
  }

  const exit = await exitPromise;
  if (exit.spawnError || exit.code !== 0) {
    throw new Error(`MySQL restore failed with exit code ${exit.code ?? "spawn_error"}.`);
  }
}

async function restoreBillingDatabaseSmoke({
  manifestPath,
  env = process.env,
  runCommand = runCapture,
  importDump = importMySqlDump
} = {}) {
  const databaseName = env.WPTECH_BILLING_DB_NAME || "wptech_billing_staging";
  const image = env.WPTECH_RESTORE_MYSQL_IMAGE || "mysql:8.4";
  if (!/^[A-Za-z0-9_]+$/.test(databaseName) || !/^[A-Za-z0-9./:_-]+$/.test(image)) {
    throw new Error("Database name or MySQL image contains unsupported characters.");
  }
  const backup = await verifyBillingManifest(manifestPath);
  const sqlDump = backup.entries.find((entry) => entry.name.endsWith("-db.sql.gz"));
  const containerName = `wptech-billing-restore-test-${randomUUID()}`;
  let containerId;

  try {
    await runCommand("docker", ["image", "inspect", "--format", "{{.Id}}", image]);
    containerId = await runCommand("docker", [
      "run", "--detach", "--rm", "--name", containerName, "--network", "none",
      "--tmpfs", "/var/lib/mysql:rw,noexec,nosuid,size=512m",
      "--tmpfs", "/run/mysqld:rw,noexec,nosuid,size=64m",
      "--env", "MYSQL_ALLOW_EMPTY_ROOT_PASSWORD=1",
      "--env", `MYSQL_DATABASE=${databaseName}`,
      image
    ]);
    const inspectOutput = await runCommand("docker", ["inspect", "--format", "{{json .}}", containerId]);
    assertIsolatedTmpfsMounts(inspectOutput);
    await waitForMySqlReady({ containerId, databaseName, runCommand });
    await importDump(containerId, databaseName, sqlDump.path);
    const invoiceCountText = await runCommand("docker", [
      "exec", containerId, "mysql", "--user=root", "--database", databaseName,
      "--skip-column-names", "--batch", "-e", "SELECT COUNT(*) FROM `invoices`"
    ]);
    if (!/^\d+$/.test(invoiceCountText)) {
      throw new Error("Restored billing invoices table could not be queried.");
    }
    return { backupId: backup.id, restoredInvoiceRows: Number(invoiceCountText) };
  } finally {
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
        log("error", "billing_restore_failed", { message: error.message });
        process.exitCode = 1;
      });
  }
}

module.exports = {
  importMySqlDump,
  restoreBillingDatabaseSmoke,
  verifyBillingManifest,
  waitForMySqlReady
};
