const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { gzipSync } = require("node:zlib");
const { afterEach, test } = require("node:test");
const {
  createBackupId,
  isSafeTarMember,
  planRetention,
  verifyBackupSet,
  verifySafeTarArchive
} = require("../../scripts/backup-utils");
const { restoreAppData } = require("../../scripts/restore-app-data");
const {
  getOffsiteFiles,
  validateOffsiteConfig
} = require("../../scripts/export-offsite-backup");

const temporaryDirectories = [];

async function createTemporaryDirectory() {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "wptech-backup-test-"));
  temporaryDirectories.push(directory);
  return directory;
}

async function createBackupFixture(directory, options = {}) {
  const id = options.id || createBackupId(new Date("2026-03-19T08:30:00.123Z"));
  const appName = `${id}-data.tar.gz`;
  const sessionName = `${id}-session.sql.gz`;
  const manifestName = `${id}-manifest.sha256`;
  const appPath = path.join(directory, appName);
  const sessionPath = path.join(directory, sessionName);
  await fs.writeFile(appPath, options.appArchive || gzipSync("synthetic application archive"));
  await fs.writeFile(sessionPath, gzipSync("CREATE TABLE `sessions` (`session_id` varchar(128));"));
  const appHash = crypto.createHash("sha256").update(await fs.readFile(appPath)).digest("hex");
  const sessionHash = crypto.createHash("sha256").update(await fs.readFile(sessionPath)).digest("hex");
  const manifestPath = path.join(directory, manifestName);
  await fs.writeFile(manifestPath, `${appHash}  ${appName}\n${sessionHash}  ${sessionName}\n`, { mode: 0o600 });
  return { id, appPath, sessionPath, manifestPath };
}

afterEach(async () => {
  for (const directory of temporaryDirectories.splice(0)) {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("backup member validation rejects traversal and platform-specific paths", () => {
  assert.equal(isSafeTarMember("./portal.json"), true);
  assert.equal(isSafeTarMember("reports/2026/report.pdf"), true);
  assert.equal(isSafeTarMember("../outside.json"), false);
  assert.equal(isSafeTarMember("reports/../../outside.json"), false);
  assert.equal(isSafeTarMember("/etc/passwd"), false);
  assert.equal(isSafeTarMember("C:/Windows/system.ini"), false);
  assert.equal(isSafeTarMember("reports\\outside.pdf"), false);
});

test("retention keeps the configured daily and weekly snapshots including the newest", () => {
  const backups = [];
  for (let day = 0; day < 35; day += 1) {
    backups.push({
      id: createBackupId(new Date(Date.UTC(2026, 2, 1 + day, 9, 0, 0, 0)))
    });
  }

  const plan = planRetention(backups, { dailyCount: 7, weeklyCount: 4 });
  assert.ok(plan.keep.includes(backups[backups.length - 1].id));
  assert.ok(plan.keep.length >= 7);
  assert.ok(plan.remove.length > 0);
  assert.equal(new Set([...plan.keep, ...plan.remove]).size, backups.length);
});

test("backup manifest verifies both compressed artifacts and detects tampering", async () => {
  const directory = await createTemporaryDirectory();
  const fixture = await createBackupFixture(directory);

  const verified = await verifyBackupSet(fixture.manifestPath);
  assert.equal(verified.id, fixture.id);
  assert.equal(verified.entries.length, 2);

  await fs.appendFile(fixture.appPath, "tampered");
  await assert.rejects(verifyBackupSet(fixture.manifestPath), /checksum/);
});

const hasTar = spawnSync("tar", ["--version"], { stdio: "ignore" }).status === 0;
test("application backup restores portal JSON into a new isolated directory", { skip: !hasTar }, async () => {
  const directory = await createTemporaryDirectory();
  const source = path.join(directory, "source");
  const restoreRoot = path.join(directory, "wptech-restore-tests");
  await fs.mkdir(source);
  const portal = {
    users: [{ id: "synthetic-user" }],
    items: [],
    cabinets: [],
    tickets: [],
    activity: []
  };
  await fs.writeFile(path.join(source, "portal.json"), JSON.stringify(portal));

  const id = createBackupId(new Date("2026-03-19T08:30:00.123Z"));
  const appPath = path.join(directory, `${id}-data.tar.gz`);
  execFileSync("tar", ["-czf", appPath, "-C", source, "."]);
  const sessionPath = path.join(directory, `${id}-session.sql.gz`);
  await fs.writeFile(sessionPath, gzipSync("CREATE TABLE `sessions` (`session_id` varchar(128));"));
  const appHash = crypto.createHash("sha256").update(await fs.readFile(appPath)).digest("hex");
  const sessionHash = crypto.createHash("sha256").update(await fs.readFile(sessionPath)).digest("hex");
  const manifestPath = path.join(directory, `${id}-manifest.sha256`);
  await fs.writeFile(manifestPath, `${appHash}  ${path.basename(appPath)}\n${sessionHash}  ${path.basename(sessionPath)}\n`, { mode: 0o600 });

  const targetPath = path.join(restoreRoot, "wptech-restore-test-app");
  const result = await restoreAppData({ manifestPath, targetPath, restoreRoot });
  assert.equal(result.backupId, id);
  assert.equal(result.collectionCounts.users, 1);
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(targetPath, "portal.json"), "utf8")), portal);
  await assert.rejects(
    restoreAppData({ manifestPath, targetPath, restoreRoot }),
    /already exists|EEXIST/
  );
});

test("archive validation rejects hard links before restore", { skip: !hasTar }, async () => {
  const directory = await createTemporaryDirectory();
  const source = path.join(directory, "source");
  await fs.mkdir(source);
  await fs.writeFile(path.join(source, "portal.json"), JSON.stringify({
    users: [],
    items: [],
    cabinets: [],
    tickets: [],
    activity: []
  }));
  await fs.writeFile(path.join(source, "original.txt"), "synthetic");
  await fs.link(path.join(source, "original.txt"), path.join(source, "hardlink.txt"));

  const archive = path.join(directory, "linked-data.tar.gz");
  execFileSync("tar", ["-czf", archive, "-C", source, "."]);
  await assert.rejects(verifySafeTarArchive(archive), /links or special files/);
});

test("offsite workflow requires explicit recipient and remote configuration", () => {
  assert.throws(() => validateOffsiteConfig({}), /AGE_RECIPIENT/);
  assert.throws(() => validateOffsiteConfig({
    WPTECH_AGE_RECIPIENT: `age1${"a".repeat(30)}`,
    WPTECH_OFFSITE_REMOTE: "remote:../unsafe"
  }), /REMOTE/);
  assert.deepEqual(validateOffsiteConfig({
    WPTECH_AGE_RECIPIENT: `age1${"a".repeat(30)}`,
    WPTECH_OFFSITE_REMOTE: "archive:wptech/staging"
  }), {
    recipient: `age1${"a".repeat(30)}`,
    remote: "archive:wptech/staging"
  });
});

test("offsite export includes the integrity manifest with both encrypted artifacts", async () => {
  const directory = await createTemporaryDirectory();
  const fixture = await createBackupFixture(directory);
  const backup = await verifyBackupSet(fixture.manifestPath);

  assert.deepEqual(
    getOffsiteFiles(backup).map((entry) => entry.name).sort(),
    [
      `${fixture.id}-data.tar.gz`,
      `${fixture.id}-manifest.sha256`,
      `${fixture.id}-session.sql.gz`
    ]
  );
});
