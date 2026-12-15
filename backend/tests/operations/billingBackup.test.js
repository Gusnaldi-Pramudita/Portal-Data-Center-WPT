const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { gzipSync } = require("node:zlib");
const { afterEach, test } = require("node:test");
const { readBillingBackupConfig } = require("../../scripts/backup-billing-staging");
const {
  importMySqlDump,
  restoreBillingDatabaseSmoke,
  verifyBillingManifest,
  waitForMySqlReady
} = require("../../scripts/restore-billing-smoke");
const {
  DEFAULT_NEXTCLOUD_BILLING_REMOTE,
  exportBillingOffsite,
  validateRemoteTarget
} = require("../../scripts/export-billing-offsite");
const { runScheduledBillingOffsiteBackup } = require("../../scripts/backup-billing-offsite-staging");
const { getBillingOffsiteStatus } = require("../../scripts/billing-offsite-status");

const tempDirs = [];
const hasTar = spawnSync("tar", ["--version"], { stdio: "ignore" }).status === 0;
const TEST_RECIPIENT = `age1${"q".repeat(58)}`;

async function makeTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "wptech-billing-bkp-"));
  tempDirs.push(dir);
  return dir;
}

async function createBillingFixture(dir) {
  const id = "wptech-billing-staging-20261215T030000.000Z";
  const pdfPath = path.join(dir, `${id}-pdfs.tar.gz`);
  const dbPath = path.join(dir, `${id}-db.sql.gz`);
  const manifestPath = path.join(dir, `${id}-manifest.sha256`);

  if (hasTar) {
    const src = path.join(dir, "pdfs-src");
    await fs.mkdir(src, { recursive: true });
    await fs.writeFile(path.join(src, "INV-2026-000001.pdf"), "%PDF-1.4 synthetic");
    execFileSync("tar", ["-czf", pdfPath, "-C", src, "."]);
    await fs.rm(src, { recursive: true, force: true });
  } else {
    await fs.writeFile(pdfPath, gzipSync("synthetic-pdf-tar"));
  }

  await fs.writeFile(dbPath, gzipSync("CREATE TABLE `invoices` (`id` bigint);"));
  const pdfHash = crypto.createHash("sha256").update(await fs.readFile(pdfPath)).digest("hex");
  const dbHash = crypto.createHash("sha256").update(await fs.readFile(dbPath)).digest("hex");
  await fs.writeFile(manifestPath, `${pdfHash}  ${path.basename(pdfPath)}\n${dbHash}  ${path.basename(dbPath)}\n`);
  return { id, pdfPath, dbPath, manifestPath };
}

afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("billing backup config validates MySQL identifiers and requires option file", () => {
  assert.throws(() => readBillingBackupConfig({}), /WPTECH_BILLING_MYSQL_CNF/);
  assert.throws(() => readBillingBackupConfig({
    WPTECH_BILLING_MYSQL_CNF: "/etc/wptech/billing-backup-mysql.cnf",
    WPTECH_BILLING_DB_NAME: "bad-db;drop"
  }), /unsupported characters/);

  const cfg = readBillingBackupConfig({
    WPTECH_BILLING_MYSQL_CNF: "/etc/wptech/billing-backup-mysql.cnf"
  });
  assert.equal(cfg.billingDbName, "wptech_billing_staging");
  assert.equal(cfg.mysqlContainer, "wptech-mysql-staging");
  assert.equal(cfg.pdfVolume, "wptech_billing_staging_pdfs");
});

test("billing isolated restore uses MYSQL_ALLOW_EMPTY_PASSWORD and restores both MySQL and PDFs", { skip: !hasTar }, async () => {
  const dir = await makeTempDir();
  const { id, manifestPath } = await createBillingFixture(dir);
  const verified = await verifyBillingManifest(manifestPath);
  assert.equal(verified.id, id);

  const inspectJson = JSON.stringify({
    HostConfig: {
      Tmpfs: {
        "/var/lib/mysql": "rw,noexec,nosuid,size=512m",
        "/run/mysqld": "rw,noexec,nosuid,size=64m"
      }
    },
    Mounts: []
  });

  const calls = [];
  const result = await restoreBillingDatabaseSmoke({
    manifestPath,
    runCommand: async (cmd, args) => {
      calls.push({ cmd, args });
      if (cmd === "tar") return "";
      if (args[0] === "image") return "sha256:mysql84";
      if (args[0] === "run") return "billing-mysql-restore-cid";
      if (args[0] === "inspect") return inspectJson;
      if (args[0] === "exec" && args.includes("SELECT DATABASE()")) return "wptech_billing_staging";
      if (args[0] === "exec" && args.includes("SELECT COUNT(*) FROM `invoices`")) return "5";
      if (args[0] === "stop") return "";
      throw new Error(`Unexpected command: ${cmd} ${args.join(" ")}`);
    },
    importDump: async () => {}
  });

  const runArgs = calls.find((c) => c.cmd === "docker" && c.args[0] === "run").args;
  assert.ok(runArgs.includes("mysql:8.4"));
  assert.ok(runArgs.includes("MYSQL_ALLOW_EMPTY_PASSWORD=1"));
  assert.equal(runArgs.includes("MYSQL_ALLOW_EMPTY_ROOT_PASSWORD=1"), false);
  assert.deepEqual(result, { backupId: id, restoredInvoiceRows: 5, restoredPdfFiles: 1 });
});

test("billing MySQL restore reports startup diagnostics when container exits early", async () => {
  await assert.rejects(
    waitForMySqlReady({
      containerId: "dead-mysql",
      databaseName: "wptech_billing_staging",
      timeoutMs: 1000,
      sleep: async () => {},
      runCommand: async (_cmd, args) => {
        if (args[0] === "exec") throw new Error("container is not running");
        if (args[0] === "inspect" && args.includes("{{.State.Running}}")) return "false";
        if (args[0] === "inspect") return "exited (exit=1)";
        if (args[0] === "logs") return "[ERROR] Database is uninitialized and password option is not specified";
        return "";
      }
    }),
    /exited during startup.*Database is uninitialized/
  );
});

test("billing offsite export fails closed until TLS is verified, rejects --no-check-certificate, and exports to Nextcloud only", async () => {
  assert.equal(DEFAULT_NEXTCLOUD_BILLING_REMOTE, "wptech-cloud:WPTech-Portal/Backups/staging-billing");
  assert.throws(
    () => validateRemoteTarget("wptech-cloud:WPTech-Portal/Backups --no-check-certificate", "WPTECH_BILLING_OFFSITE_REMOTE"),
    /never disable TLS certificate verification/
  );

  const dir = await makeTempDir();
  const { id, manifestPath } = await createBillingFixture(dir);
  const recipientFile = path.join(dir, "age-recipient.txt");
  const rcloneConf = path.join(dir, "rclone.conf");
  await fs.writeFile(recipientFile, `${TEST_RECIPIENT}\n`, { mode: 0o600 });
  await fs.writeFile(rcloneConf, "[wptech-cloud]\ntype=webdav\n", { mode: 0o600 });

  // Fail closed when WPTECH_NEXTCLOUD_OFFSITE_ENABLED is false
  await assert.rejects(
    runScheduledBillingOffsiteBackup({
      env: {
        WPTECH_BILLING_BACKUP_DIR: dir,
        WPTECH_AGE_RECIPIENT_FILE: recipientFile,
        RCLONE_CONFIG: rcloneConf,
        WPTECH_NEXTCLOUD_OFFSITE_ENABLED: "false"
      }
    }),
    (err) => err.category === "tls_verification_required"
  );

  const blockedStatus = await getBillingOffsiteStatus({ directory: dir });
  assert.equal(blockedStatus.status, "critical");
  assert.equal(blockedStatus.errorCategory, "tls_verification_required");

  const remoteObjects = new Map();
  const runCommand = async (cmd, args) => {
    if (cmd === "age" && args[0] === "--recipient") {
      await fs.writeFile(args[3], Buffer.concat([Buffer.from("AGE:"), await fs.readFile(args[4])]));
      return "";
    }
    if (cmd === "rclone" && args[0] === "lsf") return "";
    if (cmd === "rclone" && args[0] === "copyto" && args[1] === "--immutable") {
      remoteObjects.set(args[3], await fs.readFile(args[2]));
      return "";
    }
    if (cmd === "rclone" && args[0] === "copyto") {
      await fs.writeFile(args[2], remoteObjects.get(args[1]));
      return "";
    }
    throw new Error(`Unexpected command: ${cmd}`);
  };

  const result = await exportBillingOffsite({
    manifestPath,
    env: {
      WPTECH_AGE_RECIPIENT_FILE: recipientFile,
      RCLONE_CONFIG: rcloneConf,
      WPTECH_NEXTCLOUD_OFFSITE_ENABLED: "true",
      WPTECH_OFFSITE_RETRY_DELAY_MS: "1"
    },
    runCommand,
    sleep: async () => {}
  });

  assert.equal(result.backupId, id);
  assert.equal(result.destination, `wptech-cloud:WPTech-Portal/Backups/staging-billing/${id}`);
  assert.equal(remoteObjects.size, 3);

  const okStatus = await getBillingOffsiteStatus({
    directory: dir,
    now: Date.parse("2026-12-15T04:00:00.000Z")
  });
  assert.equal(okStatus.status, "ok");
  assert.equal(okStatus.latestOffsiteBackupId, id);
  assert.equal(okStatus.latestLocalCoveredByOffsite, true);
});

test("waitForMySqlReady requires TCP readiness and skips temporary socket-only init server", async () => {
  let tcpChecks = 0;
  const res = await waitForMySqlReady({
    containerId: "mysql-init-cid",
    databaseName: "wptech_billing_staging",
    timeoutMs: 5000,
    pollIntervalMs: 1,
    sleep: async () => {},
    runCommand: async (_cmd, args) => {
      if (args[0] === "exec") {
        assert.ok(args.includes("--protocol=TCP"));
        assert.ok(args.includes("--host=127.0.0.1"));
        tcpChecks += 1;
        if (tcpChecks < 3) throw new Error("Can't connect to MySQL server on '127.0.0.1:3306'");
        return "wptech_billing_staging";
      }
      if (args[0] === "inspect" && args.includes("{{.State.Running}}")) return "true";
      return "";
    }
  });
  assert.equal(res.attempts, 3);
});

test("importMySqlDump captures sanitized MySQL error codes without leaking SQL or secrets", async () => {
  const dir = await makeTempDir();
  const dumpPath = path.join(dir, "bad.sql.gz");
  await fs.writeFile(dumpPath, gzipSync("INSERT INTO `invoices` VALUES ('SECRET_CUSTOMER_TOKEN');"));

  const { spawn } = require("node:child_process");
  const fakeSpawn = (_cmd, args) => {
    assert.ok(args.includes("--protocol=TCP"));
    assert.ok(args.includes("--host=127.0.0.1"));
    return spawn(process.execPath, [
      "-e",
      "process.stdin.resume(); process.stderr.write('ERROR 1064 (42000) at line 1: syntax near SECRET_CUSTOMER_TOKEN\\n'); process.exit(1);"
    ], { stdio: ["pipe", "ignore", "pipe"] });
  };

  await assert.rejects(
    importMySqlDump("cid", "wptech_billing_staging", dumpPath, fakeSpawn),
    (error) => {
      assert.equal(error.code, "SQL_IMPORT_FAILED");
      assert.equal(error.category, "sql_syntax_error");
      assert.equal(error.mySqlErrorCode, 1064);
      assert.equal(error.message.includes("SECRET_CUSTOMER_TOKEN"), false);
      return true;
    }
  );
});
