const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { gzipSync } = require("node:zlib");
const { afterEach, test } = require("node:test");
const { readBillingBackupConfig } = require("../../scripts/backup-billing-staging");
const { restoreBillingDatabaseSmoke, verifyBillingManifest } = require("../../scripts/restore-billing-smoke");

const tempDirs = [];

async function makeTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "wptech-billing-bkp-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("billing backup config validates identifiers and requires option file", () => {
  assert.throws(() => readBillingBackupConfig({}), /WPTECH_BILLING_MYSQL_CNF/);
  assert.throws(() => readBillingBackupConfig({
    WPTECH_BILLING_MYSQL_CNF: "/etc/wptech/billing-backup-mariadb.cnf",
    WPTECH_BILLING_DB_NAME: "bad-db;drop"
  }), /unsupported characters/);

  const cfg = readBillingBackupConfig({
    WPTECH_BILLING_MYSQL_CNF: "/etc/wptech/billing-backup-mariadb.cnf"
  });
  assert.equal(cfg.billingDbName, "wptech_billing_staging");
  assert.equal(cfg.pdfVolume, "wptech_billing_staging_pdfs");
});

test("billing manifest verification and isolated restore smoke test validate checksums and tmpfs isolation", async () => {
  const dir = await makeTempDir();
  const id = "wptech-billing-staging-20261215T030000.000Z";
  const pdfPath = path.join(dir, `${id}-pdfs.tar.gz`);
  const dbPath = path.join(dir, `${id}-db.sql.gz`);
  const manifestPath = path.join(dir, `${id}-manifest.sha256`);

  await fs.writeFile(pdfPath, gzipSync("synthetic-pdf-tar"));
  await fs.writeFile(dbPath, gzipSync("CREATE TABLE `invoices` (`id` bigint);"));
  const pdfHash = crypto.createHash("sha256").update(await fs.readFile(pdfPath)).digest("hex");
  const dbHash = crypto.createHash("sha256").update(await fs.readFile(dbPath)).digest("hex");
  await fs.writeFile(manifestPath, `${pdfHash}  ${path.basename(pdfPath)}\n${dbHash}  ${path.basename(dbPath)}\n`);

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

  const result = await restoreBillingDatabaseSmoke({
    manifestPath,
    runCommand: async (_cmd, args) => {
      if (args[0] === "image") return "sha256:mariadb";
      if (args[0] === "run") return "billing-restore-cid";
      if (args[0] === "inspect") return inspectJson;
      if (args[0] === "exec" && args.includes("SELECT DATABASE()")) return "wptech_billing_staging";
      if (args[0] === "exec" && args.includes("SELECT COUNT(*) FROM `invoices`")) return "5";
      if (args[0] === "stop") return "";
      throw new Error(`Unexpected command: ${args.join(" ")}`);
    },
    importDump: async () => {}
  });

  assert.deepEqual(result, { backupId: id, restoredInvoiceRows: 5 });
});
