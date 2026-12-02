const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { execFileSync, spawn, spawnSync } = require("node:child_process");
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
  importSql,
  runCapture: runRestoreCapture,
  restoreSessionDatabaseSmoke,
  waitForDatabaseReady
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

test("target database query waits after mariadb-admin ping succeeds early", async () => {
  const databaseName = "wptech_portal_staging";
  let targetDatabaseExists = false;
  let databaseQueries = 0;
  let clock = 0;
  const runCommand = async (_command, args) => {
    if (args[2] === "mariadb-admin") return "mysqld is alive";
    assert.equal(args[2], "mariadb");
    assert.equal(args[args.indexOf("--database") + 1], databaseName);
    assert.equal(args[args.indexOf("--execute") + 1], "SELECT DATABASE()");
    databaseQueries += 1;
    if (!targetDatabaseExists) {
      const error = new Error("synthetic database not initialized");
      error.exitCode = 1;
      throw error;
    }
    return databaseName;
  };

  assert.equal(await runCommand("docker", [
    "exec", "restore-test", "mariadb-admin", "--user=root", "ping", "--silent"
  ]), "mysqld is alive");
  const result = await waitForDatabaseReady({
    containerId: "restore-test",
    databaseName,
    runCommand,
    timeoutMs: 100,
    pollIntervalMs: 10,
    now: () => clock,
    sleep: async (milliseconds) => {
      clock += milliseconds;
      targetDatabaseExists = true;
    }
  });

  assert.equal(result.attempts, 2);
  assert.equal(databaseQueries, 2);
});

test("database readiness tolerates initialization completing after several queries", async () => {
  let clock = 0;
  let attempts = 0;
  const result = await waitForDatabaseReady({
    containerId: "restore-test",
    databaseName: "wptech_portal_staging",
    runCommand: async () => {
      attempts += 1;
      if (attempts < 3) {
        const error = new Error("synthetic database initialization in progress");
        error.exitCode = 1;
        throw error;
      }
      return "wptech_portal_staging";
    },
    timeoutMs: 100,
    pollIntervalMs: 10,
    now: () => clock,
    sleep: async (milliseconds) => {
      clock += milliseconds;
    }
  });

  assert.equal(result.attempts, 3);
  assert.equal(attempts, 3);
});

test("database readiness fails clearly when initialization exceeds its timeout", async () => {
  let clock = 0;
  let attempts = 0;
  let failure;
  try {
    await waitForDatabaseReady({
      containerId: "restore-test",
      databaseName: "wptech_portal_staging",
      runCommand: async () => {
        attempts += 1;
        const error = new Error("synthetic database unavailable");
        error.exitCode = 1;
        throw error;
      },
      timeoutMs: 25,
      pollIntervalMs: 10,
      now: () => clock,
      sleep: async (milliseconds) => {
        clock += milliseconds;
      }
    });
  } catch (error) {
    failure = error;
  }

  assert.ok(failure instanceof Error);
  assert.equal(failure.code, "MARIADB_INIT_TIMEOUT");
  assert.equal(failure.attempts, 3);
  assert.equal(failure.lastExitCode, 1);
  assert.match(failure.message, /timed out.*accept queries/);
  assert.equal(attempts, 3);
});

function mariaDbCommandSpawn(script) {
  return (command, args, options) => {
    assert.equal(command, "docker");
    assert.deepEqual(args.slice(0, 4), ["exec", "-i", "restore-test", "mariadb"]);
    assert.ok(args.includes("--user=root"));
    assert.ok(args.includes("--database"));
    return spawn(process.execPath, ["-e", script], options);
  };
}

async function captureError(promise) {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  assert.fail("Expected operation to reject.");
}

test("restore command capture enforces a subprocess timeout", async () => {
  const error = await captureError(runRestoreCapture(
    process.execPath,
    ["-e", "setInterval(() => {}, 1000)"],
    { timeoutMs: 25 }
  ));
  assert.equal(error.code, "COMMAND_TIMEOUT");
});

test("SQL import streams and decompresses the verified dump into MariaDB", async () => {
  const directory = await createTemporaryDirectory();
  const dumpPath = path.join(directory, "sessions.sql.gz");
  const sql = "CREATE TABLE `sessions` (`session_id` varchar(128));";
  await fs.writeFile(dumpPath, gzipSync(sql));
  const script = `
    let input = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => { input += chunk; });
    process.stdin.on("end", () => {
      if (input !== ${JSON.stringify(sql)}) process.exitCode = 2;
    });
  `;

  await importSql("restore-test", "wptech_portal_staging", dumpPath, mariaDbCommandSpawn(script));
});

test("SQL import reports a non-zero MariaDB exit with a safe structured category", async () => {
  const directory = await createTemporaryDirectory();
  const dumpPath = path.join(directory, "sessions.sql.gz");
  await fs.writeFile(dumpPath, gzipSync("CREATE TABLE `sessions` (`session_id` varchar(128));"));
  const script = `
    process.stdin.resume();
    process.stdin.on("end", () => {
      process.stderr.write("ERROR 1049 (42000): Unknown database");
      process.exitCode = 17;
    });
  `;

  const error = await captureError(importSql(
    "restore-test",
    "wptech_portal_staging",
    dumpPath,
    mariaDbCommandSpawn(script)
  ));
  assert.equal(error.code, "SQL_IMPORT_FAILED");
  assert.equal(error.category, "database_not_found");
  assert.equal(error.exitCode, 17);
  assert.equal(error.mariaDbErrorCode, 1049);
  assert.match(error.message, /database_not_found; exit code 17; MariaDB error 1049/);
});

test("SQL import bounds and redacts stderr that may contain SQL values or secrets", async () => {
  const directory = await createTemporaryDirectory();
  const dumpPath = path.join(directory, "sessions.sql.gz");
  await fs.writeFile(dumpPath, gzipSync("INSERT INTO `sessions` VALUES ('private-session-data');"));
  const sensitiveStderr = [
    "ERROR 1064 (42000): syntax error near 'INSERT INTO sessions VALUES (",
    "private-session-record auth-token-secret db-password-secret)' ",
    "x".repeat(12000)
  ].join("");
  const script = `
    process.stdin.resume();
    process.stdin.on("end", () => {
      process.stderr.write(${JSON.stringify(sensitiveStderr)});
      process.exitCode = 1;
    });
  `;
  const error = await captureError(importSql(
    "restore-test",
    "wptech_portal_staging",
    dumpPath,
    mariaDbCommandSpawn(script)
  ));

  assert.equal(error.category, "sql_syntax_error");
  assert.equal(error.exitCode, 1);
  assert.equal(error.mariaDbErrorCode, 1064);
  assert.equal(error.stderrTruncated, true);
  assert.equal(error.stderr, undefined);
  for (const sensitiveValue of [
    "private-session-record",
    "auth-token-secret",
    "db-password-secret",
    "INSERT INTO sessions"
  ]) {
    assert.equal(error.message.includes(sensitiveValue), false);
    assert.equal(JSON.stringify(error).includes(sensitiveValue), false);
  }
});

test("SQL import contains malformed gzip input within the disposable restore", async () => {
  const directory = await createTemporaryDirectory();
  const dumpPath = path.join(directory, "sessions.sql.gz");
  await fs.writeFile(dumpPath, "not a gzip archive");

  const error = await captureError(importSql(
    "restore-test",
    "wptech_portal_staging",
    dumpPath,
    mariaDbCommandSpawn("process.stdin.resume();")
  ));
  assert.equal(error.code, "SQL_IMPORT_FAILED");
  assert.equal(error.category, "invalid_compressed_dump");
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

function restoreCommandCapture(calls) {
  return async (_command, args) => {
    calls.push(args);
    if (args[0] === "image") return "sha256:synthetic";
    if (args[0] === "run") return "synthetic-container-id";
    if (args[0] === "inspect") return isolatedMariaDbInspect();
    if (args[0] === "exec" && args.includes("SELECT DATABASE()")) return "wptech_portal_staging";
    if (args[0] === "exec" && args.includes("SELECT COUNT(*) FROM `sessions`")) return "0";
    if (args[0] === "stop") return "";
    throw new Error(`Unexpected Docker command: ${args.join(" ")}`);
  };
}

function assertIsolatedMariaDbRunArgs(args) {
  assert.ok(args.includes("--rm"));
  assert.deepEqual(args.slice(args.indexOf("--network"), args.indexOf("--network") + 2), ["--network", "none"]);
  const tmpfsMounts = args.reduce((mounts, argument, index) => {
    if (argument === "--tmpfs") mounts.push(args[index + 1]);
    return mounts;
  }, []);
  assert.deepEqual(tmpfsMounts, [
    "/var/lib/mysql:rw,noexec,nosuid,size=512m",
    "/run/mysqld:rw,noexec,nosuid,size=64m"
  ]);
  assert.equal(args.some((argument) => ["--publish", "--publish-all", "-p"].includes(argument)), false);
  assert.equal(args.some((argument) => ["--volume", "--mount", "-v"].includes(argument)), false);
}

test("isolated MariaDB restore imports only after the target database is queryable and cleans up", async () => {
  const directory = await createTemporaryDirectory();
  const fixture = await createBackupFixture(directory);
  const calls = [];
  let databaseReady = false;
  const result = await restoreSessionDatabaseSmoke({
    manifestPath: fixture.manifestPath,
    runCommand: async (_command, args) => {
      calls.push(args);
      if (args[0] === "image") return "sha256:synthetic";
      if (args[0] === "run") return "synthetic-container-id";
      if (args[0] === "inspect") return isolatedMariaDbInspect();
      if (args[0] === "exec" && args.includes("SELECT DATABASE()")) {
        databaseReady = true;
        return "wptech_portal_staging";
      }
      if (args[0] === "exec" && args.includes("SELECT COUNT(*) FROM `sessions`")) return "3";
      if (args[0] === "stop") return "";
      throw new Error(`Unexpected Docker command: ${args.join(" ")}`);
    },
    importDump: async () => {
      assert.equal(databaseReady, true);
    }
  });

  assert.deepEqual(result, { backupId: fixture.id, restoredSessionRows: 3 });
  assert.equal(calls.some((args) => args[0] === "stop"), true);
  assert.equal(calls.some((args) => args[0] === "exec" && args[2] === "mariadb-admin"), false);
  assertIsolatedMariaDbRunArgs(calls.find((args) => args[0] === "run"));
});

test("isolated MariaDB restore stops its disposable container after an import failure", async () => {
  const directory = await createTemporaryDirectory();
  const fixture = await createBackupFixture(directory);
  const calls = [];
  await assert.rejects(restoreSessionDatabaseSmoke({
    manifestPath: fixture.manifestPath,
    runCommand: restoreCommandCapture(calls),
    importDump: async () => {
      const error = new Error("SQL restore failed (sql_syntax_error; exit code 1; MariaDB error 1064).");
      error.code = "SQL_IMPORT_FAILED";
      throw error;
    }
  }), /SQL restore failed \(sql_syntax_error/);

  assert.equal(calls.some((args) => args[0] === "stop"), true);
});

test("isolated MariaDB restore force-removes its container if graceful stop fails", async () => {
  const directory = await createTemporaryDirectory();
  const fixture = await createBackupFixture(directory);
  const calls = [];
  const runCommand = restoreCommandCapture(calls);
  const result = await restoreSessionDatabaseSmoke({
    manifestPath: fixture.manifestPath,
    runCommand: async (command, args, options) => {
      if (args[0] === "stop") {
        calls.push(args);
        throw new Error("synthetic stop failure");
      }
      if (args[0] === "rm") {
        calls.push(args);
        return "";
      }
      return runCommand(command, args, options);
    },
    importDump: async () => {}
  });

  assert.equal(result.backupId, fixture.id);
  assert.equal(calls.some((args) => args[0] === "rm" && args.includes("--force") && args.includes("--volumes")), true);
});

test("isolated MariaDB restore reports cleanup failure after an otherwise successful restore", async () => {
  const directory = await createTemporaryDirectory();
  const fixture = await createBackupFixture(directory);
  const calls = [];
  const runCommand = restoreCommandCapture(calls);
  await assert.rejects(restoreSessionDatabaseSmoke({
    manifestPath: fixture.manifestPath,
    runCommand: async (command, args, options) => {
      if (args[0] === "stop" || args[0] === "rm") {
        calls.push(args);
        throw new Error("synthetic cleanup failure");
      }
      return runCommand(command, args, options);
    },
    importDump: async () => {}
  }), /temporary container could not be stopped or removed/);

  assertIsolatedMariaDbRunArgs(calls.find((args) => args[0] === "run"));
  assert.equal(calls.some((args) => args[0] === "stop"), true);
  assert.equal(calls.some((args) => args[0] === "rm"), true);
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
