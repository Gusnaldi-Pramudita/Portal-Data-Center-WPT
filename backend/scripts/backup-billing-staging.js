#!/usr/bin/env node
const fsp = require("node:fs/promises");
const path = require("node:path");
const {
  createBackupId,
  sha256File,
  verifyGzipFile
} = require("./backup-utils");
const {
  acquireBackupLock,
  ensureFreeSpace,
  ensurePrivateDirectory,
  readMysqlOptionFile,
  runCapture,
  runToFile
} = require("./backup-staging");

const BILLING_DUMP_COMMAND = `set -eu
umask 077
config_file="$(mktemp /tmp/wptech-billing-backup-XXXXXX.cnf)"
trap 'rm -f "$config_file"' EXIT
cat > "$config_file"
mysqldump --defaults-extra-file="$config_file" --single-transaction --skip-lock-tables --quick --routines --triggers --no-tablespaces --set-gtid-purged=OFF "$1"`;

function log(level, event, details = {}) {
  process.stdout.write(`${JSON.stringify({ timestamp: new Date().toISOString(), level, event, ...details })}\n`);
}

function readBillingBackupConfig(env = process.env) {
  const config = {
    backupDir: path.resolve(env.WPTECH_BILLING_BACKUP_DIR || "/var/backups/wptech/staging-billing"),
    pdfVolume: env.WPTECH_BILLING_PDF_VOLUME || "wptech_billing_staging_pdfs",
    mysqlContainer: env.WPTECH_MYSQL_CONTAINER || "wptech-mysql-staging",
    billingDbName: env.WPTECH_BILLING_DB_NAME || "wptech_billing_staging",
    mysqlCnf: env.WPTECH_BILLING_MYSQL_CNF ? path.resolve(env.WPTECH_BILLING_MYSQL_CNF) : undefined,
    helperImage: env.WPTECH_BACKUP_HELPER_IMAGE || "busybox:1.36.1",
    minFreeBytes: Number(env.WPTECH_MIN_FREE_BYTES || 1024 * 1024 * 1024)
  };
  if (!config.mysqlCnf) {
    throw new Error("WPTECH_BILLING_MYSQL_CNF must point to a protected MySQL option file.");
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(config.pdfVolume) ||
    !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(config.mysqlContainer) ||
    !/^[A-Za-z0-9_]+$/.test(config.billingDbName) ||
    !/^[A-Za-z0-9./:_-]+$/.test(config.helperImage)) {
    throw new Error("A Docker or billing database identifier contains unsupported characters.");
  }
  if (!Number.isSafeInteger(config.minFreeBytes) || config.minFreeBytes < 0) {
    throw new Error("WPTECH_MIN_FREE_BYTES must be a non-negative safe integer.");
  }
  return config;
}

async function runBillingBackup(options = {}) {
  const config = readBillingBackupConfig(options.env);
  let releaseLock;
  let backupId;
  const createdPaths = [];
  let verified = false;

  try {
    await ensurePrivateDirectory(config.backupDir);
    releaseLock = await acquireBackupLock(config.backupDir);
    const mysqlOptionFile = await readMysqlOptionFile(config.mysqlCnf);

    const volumeName = await runCapture("docker", [
      "volume", "inspect", "--format", "{{.Name}}", config.pdfVolume
    ]);
    if (volumeName !== config.pdfVolume) {
      throw new Error("Staging billing PDF volume was not found.");
    }
    const isRunning = await runCapture("docker", [
      "container", "inspect", "--format", "{{.State.Running}}", config.mysqlContainer
    ]);
    if (isRunning !== "true") {
      throw new Error("Staging MySQL container is not running.");
    }
    await ensureFreeSpace(config.backupDir, 64 * 1024 * 1024, config.minFreeBytes);

    backupId = createBackupId().replace("wptech-staging-", "wptech-billing-staging-");
    const pdfArchive = path.join(config.backupDir, `${backupId}-pdfs.tar.gz`);
    const dbDump = path.join(config.backupDir, `${backupId}-db.sql.gz`);
    const manifestPath = path.join(config.backupDir, `${backupId}-manifest.sha256`);

    await runToFile("docker", [
      "run", "--rm", "--network", "none", "--read-only", "--cap-drop=ALL",
      "--security-opt=no-new-privileges:true", "--user", "82:82",
      "--mount", `type=volume,source=${config.pdfVolume},target=/pdfs,readonly`,
      "--entrypoint", "tar", config.helperImage, "-czf", "-", "-C", "/pdfs", "."
    ], `${pdfArchive}.partial`);
    createdPaths.push(`${pdfArchive}.partial`);
    await verifyGzipFile(`${pdfArchive}.partial`);

    await runToFile("docker", [
      "exec", "-i", config.mysqlContainer, "sh", "-c", BILLING_DUMP_COMMAND, "sh", config.billingDbName
    ], `${dbDump}.partial`, mysqlOptionFile, true);
    createdPaths.push(`${dbDump}.partial`);
    await verifyGzipFile(`${dbDump}.partial`);

    await fsp.link(`${pdfArchive}.partial`, pdfArchive);
    createdPaths.push(pdfArchive);
    await fsp.unlink(`${pdfArchive}.partial`);

    await fsp.link(`${dbDump}.partial`, dbDump);
    createdPaths.push(dbDump);
    await fsp.unlink(`${dbDump}.partial`);

    const manifestContent = `${await sha256File(pdfArchive)}  ${path.basename(pdfArchive)}\n` +
      `${await sha256File(dbDump)}  ${path.basename(dbDump)}\n`;
    const handle = await fsp.open(manifestPath, "wx", 0o600);
    createdPaths.push(manifestPath);
    try {
      await handle.writeFile(manifestContent, "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }

    verified = true;
    log("info", "billing_backup_verified", {
      backupId,
      engine: "mysql-8.4",
      files: [path.basename(pdfArchive), path.basename(dbDump), path.basename(manifestPath)]
    });
    return { backupId, manifestPath };
  } catch (error) {
    if (!verified) {
      for (const filePath of createdPaths.reverse()) {
        await fsp.unlink(filePath).catch(() => {});
      }
    }
    log("error", "billing_backup_failed", { backupId, message: error.message });
    throw error;
  } finally {
    if (releaseLock) {
      await releaseLock().catch(() => {});
    }
  }
}

if (require.main === module) {
  process.umask(0o077);
  runBillingBackup().catch(() => {
    process.exitCode = 1;
  });
}

module.exports = {
  readBillingBackupConfig,
  runBillingBackup
};
