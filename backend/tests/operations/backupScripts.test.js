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
  assertIsolatedTmpfsMounts,
  restoreSessionDatabaseSmoke
} = require("../../scripts/restore-session-db-smoke");
const { getBackupStatus } = require("../../scripts/backup-status");
const {
  acquireBackupLock,
  assertFreeSpace,
  ensurePrivateDirectory,
  findCompleteBackups,
  preflight,
  readConfig,
  runCapture,
  runToFile,
  validateOptionFileContent
} = require("../../scripts/backup-staging");
const {
  getOffsiteFiles,
  validateOffsiteConfig
} = require("../../scripts/export-offsite-backup");

const temporaryDirectories = [];
const hasTar = spawnSync("tar", ["--version"], { stdio: "ignore" }).status === 0;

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

test("retention candidates include only checksum-verified safe archive sets", { skip: !hasTar }, async () => {
  const directory = await createTemporaryDirectory();
  const source = path.join(directory, "source");
  await fs.mkdir(source);
  await fs.writeFile(path.join(source, "portal.json"), JSON.stringify({
    users: [], items: [], cabinets: [], tickets: [], activity: []
  }));
  const archive = path.join(directory, "valid.tar.gz");
  execFileSync("tar", ["-czf", archive, "-C", source, "."]);
  const backupDirectory = path.join(directory, "backups");
  await fs.mkdir(backupDirectory);
  const valid = await createBackupFixture(backupDirectory, {
    id: createBackupId(new Date("2026-03-19T08:30:00.123Z")),
    appArchive: await fs.readFile(archive)
  });
  const invalid = await createBackupFixture(backupDirectory, {
    id: createBackupId(new Date("2026-03-20T08:30:00.123Z")),
    appArchive: await fs.readFile(archive)
  });
  await fs.appendFile(invalid.sessionPath, "tampered");

  const candidates = await findCompleteBackups(backupDirectory);
  assert.deepEqual(candidates.map((backup) => backup.id), [valid.id]);
});

test("backup configuration rejects invalid free-space thresholds and safely parses option files", () => {
  assert.throws(() => readConfig({
    WPTECH_MYSQL_CNF: "C:\\secure\\backup.cnf",
    WPTECH_MIN_FREE_BYTES: "-1"
  }), /WPTECH_MIN_FREE_BYTES/);
  assert.deepEqual(
    validateOptionFileContent("[client]\nuser=backup_user\npassword=synthetic-secret\n"),
    Buffer.from("[client]\nuser=backup_user\npassword=synthetic-secret\n")
  );
  assert.throws(() => validateOptionFileContent("[client]\n!include /tmp/extra.cnf\nuser=a\npassword=b\n"), /no include directives/);
  assert.throws(() => validateOptionFileContent("[client]\nuser=a\n"), /user\/password settings/);
  assert.throws(() => validateOptionFileContent("[client]\nuser=a\npassword=b\n[mariadb-dump]\n"), /exactly one \[client\] section/);
  assert.throws(() => validateOptionFileContent("[client]\nuser=a\nuser=b\npassword=c\n"), /duplicate option/);
});

test("backup preflight rejects insufficient free space", () => {
  assert.deepEqual(assertFreeSpace(4096, 1024, 1024), {
    availableBytes: 4096,
    requiredBytes: 2048
  });
  assert.throws(() => assertFreeSpace(1024, 1024, 1024), /Insufficient free space/);
});

function preflightCapture({ volumeName = "wptech_staging_data\n", runningState = "true\n" } = {}) {
  return async (_command, args) => {
    if (args[0] === "volume") return volumeName;
    if (args[0] === "container") return runningState;
    if (args[0] === "image") return "sha256:synthetic\n";
    if (args[0] === "run") return "1\t/data\n";
    throw new Error(`Unexpected preflight command: ${args[0]}`);
  };
}

function preflightConfig() {
  return {
    appVolume: "wptech_staging_data",
    mariadbContainer: "wptech-mariadb",
    helperImage: "busybox:1.36.1",
    backupDir: os.tmpdir(),
    minFreeBytes: 0
  };
}

test("backup preflight accepts Docker volume names terminated by LF or CRLF", async () => {
  await assert.doesNotReject(preflight(preflightConfig(), preflightCapture({
    volumeName: "wptech_staging_data\n"
  }), async () => {}));
  await assert.doesNotReject(preflight(preflightConfig(), preflightCapture({
    volumeName: "wptech_staging_data\r\n"
  }), async () => {}));
});

test("backup preflight rejects a Docker volume name that does not match configuration", async () => {
  await assert.rejects(
    preflight(preflightConfig(), preflightCapture({ volumeName: "other_volume\n" }), async () => {}),
    /Staging application volume was not found/
  );
});

test("backup preflight accepts true LF state and rejects false LF state", async () => {
  await assert.doesNotReject(preflight(preflightConfig(), preflightCapture({
    runningState: "true\n"
  }), async () => {}));
  await assert.rejects(
    preflight(preflightConfig(), preflightCapture({ runningState: "false\n" }), async () => {}),
    /Staging MariaDB container is not running/
  );
});

test("runCapture removes only trailing Docker-style line endings", async () => {
  assert.equal(await runCapture(process.execPath, ["-e", "process.stdout.write('volume\\n')"]), "volume");
  assert.equal(await runCapture(process.execPath, ["-e", "process.stdout.write('volume\\r\\n')"]), "volume");
});

test("backup directory validation rejects symlinks", { skip: process.platform === "win32" }, async () => {
  const directory = await createTemporaryDirectory();
  const actual = path.join(directory, "actual");
  const linked = path.join(directory, "linked");
  await fs.mkdir(actual);
  await fs.symlink(actual, linked, "dir");
  await assert.rejects(ensurePrivateDirectory(linked), /real directory/);
});

test("backup monitoring reports only the latest verified snapshot and its age", { skip: !hasTar }, async () => {
  const directory = await createTemporaryDirectory();
  const source = path.join(directory, "source");
  await fs.mkdir(source);
  await fs.writeFile(path.join(source, "portal.json"), JSON.stringify({
    users: [], items: [], cabinets: [], tickets: [], activity: []
  }));
  const archive = path.join(directory, "valid.tar.gz");
  execFileSync("tar", ["-czf", archive, "-C", source, "."]);
  const backupDirectory = path.join(directory, "backups");
  await fs.mkdir(backupDirectory);
  const fixture = await createBackupFixture(backupDirectory, { appArchive: await fs.readFile(archive) });
  const status = await getBackupStatus({
    directory: backupDirectory,
    maxAgeSeconds: 3600,
    minFreeBytes: 0,
    now: new Date("2026-03-19T08:30:01.000Z").getTime()
  });
  assert.equal(status.status, "ok");
  assert.equal(status.latestBackupId, fixture.id);
  assert.equal(status.latestBackupVerified, true);
  assert.equal(status.ageSeconds, 0);

  await fs.appendFile(fixture.sessionPath, "tampered");
  const failed = await getBackupStatus({
    directory: backupDirectory,
    maxAgeSeconds: 3600,
    minFreeBytes: 0,
    now: new Date("2026-03-19T08:30:01.000Z").getTime()
  });
  assert.equal(failed.status, "critical");
  assert.equal(failed.newerUnverifiedCandidateCount, 1);
  assert.equal(failed.latestBackupId, null);
});

test("isolated MariaDB restore stops at image preflight failure without starting a container", async () => {
  const directory = await createTemporaryDirectory();
  const fixture = await createBackupFixture(directory);
  const calls = [];
  await assert.rejects(
    restoreSessionDatabaseSmoke({
      manifestPath: fixture.manifestPath,
      runCommand: async (command, args) => {
        calls.push({ command, args });
        throw new Error("synthetic image preflight failure");
      }
    }),
    /synthetic image preflight failure/
  );
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].args.slice(0, 2), ["image", "inspect"]);
});

function isolatedMariaDbInspect({ tmpfs, mounts = [] } = {}) {
  return JSON.stringify({
    HostConfig: {
      Tmpfs: tmpfs || {
        "/var/lib/mysql": "rw,noexec,nosuid,size=512m",
        "/run/mysqld": "rw,noexec,nosuid,size=64m"
      }
    },
    Mounts: mounts,
    Config: { Volumes: { "/var/lib/mysql": {} } }
  });
}

test("isolated MariaDB restore accepts valid tmpfs mounts in Docker inspect Mounts", () => {
  assert.doesNotThrow(() => assertIsolatedTmpfsMounts(isolatedMariaDbInspect({
    mounts: [
      { Type: "tmpfs", Destination: "/var/lib/mysql" },
      { Type: "tmpfs", Destination: "/run/mysqld" }
    ]
  })));
});

test("isolated MariaDB restore accepts HostConfig tmpfs when Docker omits tmpfs from Mounts", () => {
  assert.doesNotThrow(() => assertIsolatedTmpfsMounts(isolatedMariaDbInspect()));
});

for (const [description, mount] of [
  ["named volume", { Type: "volume", Name: "mariadb-data", Destination: "/var/lib/mysql" }],
  ["anonymous volume", { Type: "volume", Name: "a".repeat(64), Destination: "/var/lib/mysql" }],
  ["bind mount", { Type: "bind", Source: "/host/mysql", Destination: "/var/lib/mysql" }]
]) {
  test(`isolated MariaDB restore rejects a ${description}`, () => {
    assert.throws(
      () => assertIsolatedTmpfsMounts(isolatedMariaDbInspect({ mounts: [mount] })),
      /unsafe or unexpected mount configuration/
    );
  });
}

test("isolated MariaDB restore rejects missing or incorrectly located tmpfs", () => {
  assert.throws(
    () => assertIsolatedTmpfsMounts(isolatedMariaDbInspect({
      tmpfs: { "/run/mysqld": "rw,noexec,nosuid,size=64m" }
    })),
    /unsafe or unexpected mount configuration/
  );
  assert.throws(
    () => assertIsolatedTmpfsMounts(isolatedMariaDbInspect({
      tmpfs: {
        "/var/lib/mariadb": "rw,noexec,nosuid,size=512m",
        "/run/mysqld": "rw,noexec,nosuid,size=64m"
      }
    })),
    /unsafe or unexpected mount configuration/
  );
});

test("isolated MariaDB restore rejects malformed Docker inspect output", () => {
  assert.throws(
    () => assertIsolatedTmpfsMounts("{malformed"),
    /malformed Docker inspect output/
  );
});

test("isolated MariaDB restore reports cleanup failure after an otherwise successful restore", async () => {
  const directory = await createTemporaryDirectory();
  const fixture = await createBackupFixture(directory);
  const calls = [];
  await assert.rejects(restoreSessionDatabaseSmoke({
    manifestPath: fixture.manifestPath,
    runCommand: async (_command, args) => {
      calls.push(args);
      if (args[0] === "image") return "sha256:synthetic";
      if (args[0] === "run") return "synthetic-container-id";
      if (args[0] === "inspect") return isolatedMariaDbInspect();
      if (args[0] === "exec" && args[2] === "mariadb-admin") return "";
      if (args[0] === "exec" && args[2] === "mariadb") return "0";
      if (args[0] === "stop") throw new Error("synthetic stop failure");
      throw new Error(`Unexpected Docker command: ${args.join(" ")}`);
    },
    importDump: async () => {}
  }), /temporary container could not be stopped/);

  const runArgs = calls.find((args) => args[0] === "run");
  assert.ok(runArgs.includes("--rm"));
  assert.deepEqual(runArgs.slice(runArgs.indexOf("--network"), runArgs.indexOf("--network") + 2), ["--network", "none"]);
  assert.equal(runArgs.includes("--publish"), false);
  assert.equal(runArgs.includes("--volume"), false);
  assert.equal(calls.some((args) => args[0] === "stop"), true);
});

test("backup lock is exclusive and is released only by its owner", async () => {
  const directory = await createTemporaryDirectory();
  const release = await acquireBackupLock(directory);
  await assert.rejects(acquireBackupLock(directory), /backup lock already exists/);
  await release();
  await assert.doesNotReject(acquireBackupLock(directory).then(async (releaseNext) => releaseNext()));
});

test("failed backup subprocess removes its incomplete output file", async () => {
  const directory = await createTemporaryDirectory();
  const output = path.join(directory, "failed-backup.partial");
  await assert.rejects(
    runToFile(process.execPath, ["-e", "process.stdout.write('partial'); process.exit(3)"], output),
    /exited with code 3/
  );
  await assert.rejects(fs.access(output), { code: "ENOENT" });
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
    remote: "archive:wptech/staging",
    identityFile: undefined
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

test("offsite export encrypts, retrieves, decrypts, and compares a test copy", { skip: !hasTar }, async () => {
  const directory = await createTemporaryDirectory();
  const source = path.join(directory, "source");
  const backupDirectory = path.join(directory, "backups");
  await fs.mkdir(source);
  await fs.mkdir(backupDirectory);
  await fs.writeFile(path.join(source, "portal.json"), JSON.stringify({
    users: [], items: [], cabinets: [], tickets: [], activity: []
  }));
  const id = createBackupId(new Date("2026-03-19T08:30:00.123Z"));
  const appPath = path.join(backupDirectory, `${id}-data.tar.gz`);
  execFileSync("tar", ["-czf", appPath, "-C", source, "."]);
  const sessionPath = path.join(backupDirectory, `${id}-session.sql.gz`);
  await fs.writeFile(sessionPath, gzipSync("CREATE TABLE `sessions` (`session_id` varchar(128));"));
  const appHash = crypto.createHash("sha256").update(await fs.readFile(appPath)).digest("hex");
  const sessionHash = crypto.createHash("sha256").update(await fs.readFile(sessionPath)).digest("hex");
  const manifestPath = path.join(backupDirectory, `${id}-manifest.sha256`);
  await fs.writeFile(manifestPath, `${appHash}  ${path.basename(appPath)}\n${sessionHash}  ${path.basename(sessionPath)}\n`);
  const identityFile = path.join(directory, "age-identity.txt");
  await fs.writeFile(identityFile, "synthetic-age-identity-only-for-test", { mode: 0o600 });
  const remoteObjects = new Map();
  const env = {
    WPTECH_AGE_RECIPIENT: `age1${"a".repeat(30)}`,
    WPTECH_OFFSITE_REMOTE: "archive:wptech/staging",
    WPTECH_AGE_IDENTITY_FILE: identityFile
  };
  const runCommand = async (command, args) => {
    if (command === "age" && args[0] === "--recipient") {
      await fs.copyFile(args[4], args[3]);
      return "";
    }
    if (command === "age" && args[0] === "--decrypt") {
      await fs.copyFile(args[5], args[4]);
      return "";
    }
    if (command === "rclone" && args[0] === "lsf") return "";
    if (command === "rclone" && args[0] === "copyto" && args[1] === "--immutable") {
      remoteObjects.set(args[3], await fs.readFile(args[2]));
      return "";
    }
    if (command === "rclone" && args[0] === "copyto") {
      await fs.writeFile(args[2], remoteObjects.get(args[1]));
      return "";
    }
    throw new Error(`Unexpected mocked command: ${command}`);
  };

  const result = await require("../../scripts/export-offsite-backup").exportOffsiteBackup({
    manifestPath,
    env,
    runCommand
  });
  assert.equal(result.backupId, id);
  assert.equal(remoteObjects.size, 3);
  assert.ok((await fs.readdir(backupDirectory)).some((name) => name.endsWith(".age")));
  assert.equal((await fs.readdir(backupDirectory)).some((name) => name.startsWith(".offsite-verify-")), false);
});
