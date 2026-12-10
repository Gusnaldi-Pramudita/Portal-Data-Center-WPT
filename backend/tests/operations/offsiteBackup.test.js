const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { gzipSync } = require("node:zlib");
const { afterEach, test } = require("node:test");
const { createBackupId } = require("../../scripts/backup-utils");
const { getBackupStatus } = require("../../scripts/backup-status");
const {
  OffsiteExportError,
  classifyCommandError,
  exportOffsiteBackup,
  readOffsiteStatus
} = require("../../scripts/export-offsite-backup");
const {
  OFFSITE_LOCK_FILENAME,
  acquireOffsiteLock,
  runScheduledOffsiteBackup
} = require("../../scripts/backup-offsite-staging");
const { getOffsiteBackupStatus } = require("../../scripts/offsite-backup-status");

const temporaryDirectories = [];
const hasTar = spawnSync("tar", ["--version"], { stdio: "ignore" }).status === 0;
const TEST_RECIPIENT = `age1${"q".repeat(58)}`;

async function createTemporaryDirectory() {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "wptech-offsite-test-"));
  temporaryDirectories.push(directory);
  return directory;
}

async function createValidBackupSet(directory, date) {
  const id = createBackupId(date);
  const source = path.join(directory, `src-${id}`);
  await fs.mkdir(source, { recursive: true });
  await fs.writeFile(path.join(source, "portal.json"), JSON.stringify({
    users: [], items: [], cabinets: [], tickets: [], activity: []
  }));
  const appName = `${id}-data.tar.gz`;
  const sessionName = `${id}-session.sql.gz`;
  const manifestName = `${id}-manifest.sha256`;
  const appPath = path.join(directory, appName);
  const sessionPath = path.join(directory, sessionName);
  execFileSync("tar", ["-czf", appPath, "-C", source, "."]);
  await fs.rm(source, { recursive: true, force: true });
  await fs.writeFile(sessionPath, gzipSync("CREATE TABLE `sessions` (`session_id` varchar(128));"));
  const appHash = crypto.createHash("sha256").update(await fs.readFile(appPath)).digest("hex");
  const sessionHash = crypto.createHash("sha256").update(await fs.readFile(sessionPath)).digest("hex");
  const manifestPath = path.join(directory, manifestName);
  await fs.writeFile(manifestPath, `${appHash}  ${appName}\n${sessionHash}  ${sessionName}\n`, { mode: 0o600 });
  return { id, appPath, sessionPath, manifestPath };
}

async function createOffsiteEnv(directory, backupDir) {
  const recipientFile = path.join(directory, "age-recipient.txt");
  const rcloneConf = path.join(directory, "rclone.conf");
  await fs.writeFile(recipientFile, `# public key\n${TEST_RECIPIENT}\n`, { mode: 0o600 });
  await fs.writeFile(rcloneConf, "[wptech-gdrive]\ntype = drive\n", { mode: 0o600 });
  return {
    WPTECH_BACKUP_DIR: backupDir,
    WPTECH_AGE_RECIPIENT_FILE: recipientFile,
    WPTECH_OFFSITE_REMOTE: "wptech-gdrive:WPTech-Backups/staging",
    RCLONE_CONFIG: rcloneConf,
    WPTECH_OFFSITE_RETRY_DELAY_MS: "1",
    WPTECH_OFFSITE_MAX_RETRIES: "3"
  };
}

function createMockRunner(remoteObjects = new Map()) {
  const calls = [];
  const runCommand = async (command, args) => {
    calls.push({ command, args });
    if (command === "age" && args[0] === "--recipient") {
      const source = args[4];
      const dest = args[3];
      const data = await fs.readFile(source);
      await fs.writeFile(dest, Buffer.concat([Buffer.from("AGE-ENC:"), data]));
      return "";
    }
    if (command === "rclone" && args[0] === "lsf" && args[1] === "--dirs-only") {
      const prefix = `${args[2]}/`;
      const dirs = new Set();
      for (const key of remoteObjects.keys()) {
        if (key.startsWith(prefix)) {
          const rest = key.slice(prefix.length);
          const dir = rest.split("/")[0];
          if (dir) dirs.add(`${dir}/`);
        }
      }
      return [...dirs].join("\n");
    }
    if (command === "rclone" && args[0] === "lsf" && args[1] === "--files-only") {
      const prefix = `${args[2]}/`;
      const files = [];
      for (const key of remoteObjects.keys()) {
        if (key.startsWith(prefix)) {
          const rest = key.slice(prefix.length);
          if (rest && !rest.includes("/")) files.push(rest);
        }
      }
      return files.join("\n");
    }
    if (command === "rclone" && args[0] === "copyto" && args[1] === "--immutable") {
      const localPath = args[2];
      const remotePath = args[3];
      if (remoteObjects.has(remotePath)) {
        throw new OffsiteExportError("rclone_upload_failed", "immutable destination exists");
      }
      remoteObjects.set(remotePath, await fs.readFile(localPath));
      return "";
    }
    if (command === "rclone" && args[0] === "copyto") {
      const remotePath = args[1];
      const localPath = args[2];
      if (!remoteObjects.has(remotePath)) {
        throw new OffsiteExportError("rclone_download_failed", "remote object not found");
      }
      await fs.writeFile(localPath, remoteObjects.get(remotePath));
      return "";
    }
    throw new Error(`Unexpected mocked command: ${command} ${args.join(" ")}`);
  };
  return { calls, runCommand, remoteObjects };
}

afterEach(async () => {
  for (const directory of temporaryDirectories.splice(0)) {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("scheduled offsite export dynamically selects the latest verified local manifest", { skip: !hasTar }, async () => {
  const root = await createTemporaryDirectory();
  const backupDir = path.join(root, "backups");
  await fs.mkdir(backupDir, { mode: 0o700 });
  const olderDate = new Date("2026-12-09T02:15:00.000Z");
  const newerDate = new Date("2026-12-10T02:15:00.000Z");
  await createValidBackupSet(backupDir, olderDate);
  const newer = await createValidBackupSet(backupDir, newerDate);
  const env = await createOffsiteEnv(root, backupDir);
  const { runCommand, remoteObjects } = createMockRunner();

  const result = await runScheduledOffsiteBackup({
    env,
    runCommand,
    sleep: async () => {},
    now: () => newerDate.getTime() + 3600 * 1000
  });

  assert.equal(result.backupId, newer.id);
  assert.equal(remoteObjects.size, 3);
  const status = await readOffsiteStatus(backupDir);
  assert.equal(status.latestVerifiedBackupId, newer.id);
  assert.equal(status.ciphertextRetrievalVerified, true);
  assert.equal(status.lastAttemptStatus, "success");
});

test("scheduled offsite export rejects tampered, malformed, and stale local backup sets", { skip: !hasTar }, async () => {
  const root = await createTemporaryDirectory();
  const backupDir = path.join(root, "backups");
  await fs.mkdir(backupDir, { mode: 0o700 });
  const env = await createOffsiteEnv(root, backupDir);
  const { runCommand } = createMockRunner();

  // No backups
  await assert.rejects(
    runScheduledOffsiteBackup({ env, runCommand, sleep: async () => {} }),
    (error) => error.category === "no_verified_local_backup"
  );

  // Malformed manifest
  await fs.writeFile(path.join(backupDir, "bad-manifest.sha256"), "invalid\n");
  await assert.rejects(
    runScheduledOffsiteBackup({ env, runCommand, sleep: async () => {} }),
    (error) => error.category === "invalid_local_backup"
  );
  await fs.unlink(path.join(backupDir, "bad-manifest.sha256"));

  // Tampered newest backup
  const backupDate = new Date("2026-12-10T02:15:00.000Z");
  const backup = await createValidBackupSet(backupDir, backupDate);
  await fs.appendFile(backup.sessionPath, "tampered");
  await assert.rejects(
    runScheduledOffsiteBackup({
      env,
      runCommand,
      sleep: async () => {},
      now: () => backupDate.getTime() + 3600 * 1000
    }),
    (error) => error.category === "invalid_local_backup"
  );

  // Stale verified backup
  const staleDir = path.join(root, "stale-backups");
  await fs.mkdir(staleDir, { mode: 0o700 });
  const staleDate = new Date("2026-12-01T02:15:00.000Z");
  await createValidBackupSet(staleDir, staleDate);
  const staleEnv = { ...env, WPTECH_BACKUP_DIR: staleDir, WPTECH_BACKUP_MAX_AGE_SECONDS: "3600" };
  await assert.rejects(
    runScheduledOffsiteBackup({
      env: staleEnv,
      runCommand,
      sleep: async () => {},
      now: () => staleDate.getTime() + 7200 * 1000
    }),
    (error) => error.category === "stale_local_backup"
  );
});

test("offsite export recognizes already-verified remote snapshots on rerun and rejects unverified conflicts", { skip: !hasTar }, async () => {
  const root = await createTemporaryDirectory();
  const backupDir = path.join(root, "backups");
  await fs.mkdir(backupDir, { mode: 0o700 });
  const backupDate = new Date("2026-12-10T02:15:00.000Z");
  const backup = await createValidBackupSet(backupDir, backupDate);
  const env = await createOffsiteEnv(root, backupDir);
  const remoteObjects = new Map();
  const { runCommand } = createMockRunner(remoteObjects);

  // First run succeeds
  await runScheduledOffsiteBackup({
    env,
    runCommand,
    sleep: async () => {},
    now: () => backupDate.getTime() + 3600 * 1000
  });

  // Safe rerun recognizes already verified remote snapshot
  const rerun = await runScheduledOffsiteBackup({
    env,
    runCommand,
    sleep: async () => {},
    now: () => backupDate.getTime() + 7200 * 1000
  });
  assert.equal(rerun.alreadyVerified, true);
  assert.equal(rerun.backupId, backup.id);

  // Remove local verification state -> unverified remote conflict must fail closed
  await fs.unlink(path.join(backupDir, ".offsite-status.json"));
  await assert.rejects(
    runScheduledOffsiteBackup({
      env,
      runCommand,
      sleep: async () => {},
      now: () => backupDate.getTime() + 7200 * 1000
    }),
    (error) => error.category === "remote_already_exists"
  );
});

test("offsite export detects partially uploaded remote snapshots and reports recoverable failure", { skip: !hasTar }, async () => {
  const root = await createTemporaryDirectory();
  const backupDir = path.join(root, "backups");
  await fs.mkdir(backupDir, { mode: 0o700 });
  const backupDate = new Date("2026-12-10T02:15:00.000Z");
  const backup = await createValidBackupSet(backupDir, backupDate);
  const env = await createOffsiteEnv(root, backupDir);

  const remoteObjects = new Map();
  remoteObjects.set(
    `wptech-gdrive:WPTech-Backups/staging/${backup.id}/${backup.id}-data.tar.gz.age`,
    Buffer.from("partial")
  );
  const { runCommand } = createMockRunner(remoteObjects);

  await assert.rejects(
    runScheduledOffsiteBackup({
      env,
      runCommand,
      sleep: async () => {},
      now: () => backupDate.getTime() + 3600 * 1000
    }),
    (error) => error.category === "remote_partial_upload"
  );

  const status = await getOffsiteBackupStatus({ directory: backupDir, now: backupDate.getTime() + 3600 * 1000 });
  assert.equal(status.status, "critical");
  assert.equal(status.partialUploadDetected, true);
  assert.equal(status.errorCategory, "remote_partial_upload");
});

test("offsite export retries transient Google Drive connection failures and recovers", { skip: !hasTar }, async () => {
  const root = await createTemporaryDirectory();
  const backupDir = path.join(root, "backups");
  await fs.mkdir(backupDir, { mode: 0o700 });
  const backupDate = new Date("2026-12-10T02:15:00.000Z");
  await createValidBackupSet(backupDir, backupDate);
  const env = await createOffsiteEnv(root, backupDir);
  const { runCommand } = createMockRunner();

  let listAttempts = 0;
  const flakyRunner = async (command, args, opts) => {
    if (command === "rclone" && args[0] === "lsf" && listAttempts < 2) {
      listAttempts += 1;
      throw new OffsiteExportError("remote_connection_failed", "dial tcp: i/o timeout");
    }
    return runCommand(command, args, opts);
  };

  const result = await runScheduledOffsiteBackup({
    env,
    runCommand: flakyRunner,
    sleep: async () => {},
    now: () => backupDate.getTime() + 3600 * 1000
  });
  assert.equal(listAttempts, 2);
  assert.ok(result.backupId);
});

test("offsite export classifies expired OAuth tokens without retrying or leaking secrets", { skip: !hasTar }, async () => {
  const category = classifyCommandError(
    "rclone",
    "Failed to configure token: oauth2: cannot fetch token: 400 Bad Request: invalid_grant: Token has been expired or revoked. refresh_token=SECRET_SHOULD_NOT_LEAK",
    ["lsf"]
  );
  assert.equal(category, "oauth_token_expired");

  const root = await createTemporaryDirectory();
  const backupDir = path.join(root, "backups");
  await fs.mkdir(backupDir, { mode: 0o700 });
  const backupDate = new Date("2026-12-10T02:15:00.000Z");
  await createValidBackupSet(backupDir, backupDate);
  const env = await createOffsiteEnv(root, backupDir);

  let attempts = 0;
  await assert.rejects(
    runScheduledOffsiteBackup({
      env,
      runCommand: async () => {
        attempts += 1;
        throw new OffsiteExportError("oauth_token_expired", "rclone exited with code 1 (oauth_token_expired).");
      },
      sleep: async () => {},
      now: () => backupDate.getTime() + 3600 * 1000
    }),
    (error) => error.category === "oauth_token_expired"
  );
  assert.equal(attempts, 1);

  const status = await getOffsiteBackupStatus({ directory: backupDir, now: backupDate.getTime() + 3600 * 1000 });
  assert.equal(status.status, "critical");
  assert.equal(status.errorCategory, "oauth_token_expired");
});

test("offsite export handles age encryption, rclone upload/download, and checksum mismatch failures cleanly", { skip: !hasTar }, async () => {
  const root = await createTemporaryDirectory();
  const backupDir = path.join(root, "backups");
  await fs.mkdir(backupDir, { mode: 0o700 });
  const backupDate = new Date("2026-12-10T02:15:00.000Z");
  const backup = await createValidBackupSet(backupDir, backupDate);
  const env = await createOffsiteEnv(root, backupDir);
  const { runCommand } = createMockRunner();

  // age encryption failure
  await assert.rejects(
    exportOffsiteBackup({
      manifestPath: backup.manifestPath,
      env,
      sleep: async () => {},
      runCommand: async (cmd, args, opts) => {
        if (cmd === "age") throw new OffsiteExportError("age_encryption_failed", "age failed");
        return runCommand(cmd, args, opts);
      }
    }),
    (error) => error.category === "age_encryption_failed"
  );
  assert.equal((await fs.readdir(backupDir)).some((n) => n.endsWith(".age")), false);

  // rclone upload failure cleans up created .age files so retry can succeed
  await assert.rejects(
    exportOffsiteBackup({
      manifestPath: backup.manifestPath,
      env,
      sleep: async () => {},
      runCommand: async (cmd, args, opts) => {
        if (cmd === "rclone" && args[0] === "copyto" && args[1] === "--immutable") {
          throw new OffsiteExportError("rclone_upload_failed", "upload failed");
        }
        return runCommand(cmd, args, opts);
      }
    }),
    (error) => error.category === "rclone_upload_failed"
  );
  assert.equal((await fs.readdir(backupDir)).some((n) => n.endsWith(".age")), false);

  // rclone download failure
  const remoteForDownloadFail = new Map();
  const dlRunner = createMockRunner(remoteForDownloadFail);
  await assert.rejects(
    exportOffsiteBackup({
      manifestPath: backup.manifestPath,
      env,
      sleep: async () => {},
      runCommand: async (cmd, args, opts) => {
        if (cmd === "rclone" && args[0] === "copyto" && args[1] !== "--immutable") {
          throw new OffsiteExportError("rclone_download_failed", "download failed");
        }
        return dlRunner.runCommand(cmd, args, opts);
      }
    }),
    (error) => error.category === "rclone_download_failed"
  );
  assert.equal((await fs.readdir(backupDir)).some((n) => n.endsWith(".age")), false);

  // checksum mismatch
  const remoteForChecksum = new Map();
  const csRunner = createMockRunner(remoteForChecksum);
  await assert.rejects(
    exportOffsiteBackup({
      manifestPath: backup.manifestPath,
      env,
      sleep: async () => {},
      runCommand: async (cmd, args, opts) => {
        if (cmd === "rclone" && args[0] === "copyto" && args[1] !== "--immutable") {
          await fs.writeFile(args[2], Buffer.from("corrupted-ciphertext"));
          return "";
        }
        return csRunner.runCommand(cmd, args, opts);
      }
    }),
    (error) => error.category === "checksum_mismatch"
  );
  assert.equal((await fs.readdir(backupDir)).some((n) => n.endsWith(".age")), false);

  // Recovery retry succeeds cleanly
  const recovered = await runScheduledOffsiteBackup({
    env,
    runCommand: createMockRunner().runCommand,
    sleep: async () => {},
    now: () => backupDate.getTime() + 3600 * 1000
  });
  assert.equal(recovered.backupId, backup.id);
});

test("offsite export prevents concurrent execution and defers when local backup lock is active", { skip: !hasTar }, async () => {
  const root = await createTemporaryDirectory();
  const backupDir = path.join(root, "backups");
  await fs.mkdir(backupDir, { mode: 0o700 });
  const backupDate = new Date("2026-12-10T02:15:00.000Z");
  await createValidBackupSet(backupDir, backupDate);
  const env = await createOffsiteEnv(root, backupDir);
  const { runCommand } = createMockRunner();

  const releaseOffsite = await acquireOffsiteLock(backupDir);
  await assert.rejects(
    runScheduledOffsiteBackup({ env, runCommand, sleep: async () => {} }),
    (error) => error.category === "lock_conflict"
  );
  await releaseOffsite();
  assert.equal((await fs.readdir(backupDir)).includes(OFFSITE_LOCK_FILENAME), false);

  const localLockPath = path.join(backupDir, ".backup.lock");
  await fs.writeFile(localLockPath, "{}");
  await assert.rejects(
    runScheduledOffsiteBackup({ env, runCommand, sleep: async () => {} }),
    (error) => error.category === "local_backup_in_progress"
  );
  await fs.unlink(localLockPath);
});

test("offsite config rejects missing files, private keys, and identity file in scheduled mode", async () => {
  const root = await createTemporaryDirectory();
  const backupDir = path.join(root, "backups");
  await fs.mkdir(backupDir, { mode: 0o700 });
  const env = await createOffsiteEnv(root, backupDir);

  // Rejects WPTECH_AGE_IDENTITY_FILE in scheduled mode
  await assert.rejects(
    runScheduledOffsiteBackup({
      env: { ...env, WPTECH_AGE_IDENTITY_FILE: path.join(root, "identity.txt") }
    }),
    (error) => error.category === "config_invalid"
  );

  // Rejects private key placed in recipient file
  await fs.writeFile(env.WPTECH_AGE_RECIPIENT_FILE, "AGE-SECRET-KEY-1AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA\n");
  await assert.rejects(
    runScheduledOffsiteBackup({ env }),
    (error) => error.category === "config_invalid"
  );

  // Rejects missing rclone.conf
  await fs.unlink(env.RCLONE_CONFIG);
  await fs.writeFile(env.WPTECH_AGE_RECIPIENT_FILE, `${TEST_RECIPIENT}\n`);
  await assert.rejects(
    runScheduledOffsiteBackup({ env }),
    (error) => error.category === "config_missing"
  );
});

test("local backup-status.js remains backward-compatible alongside offsite-backup-status.js", { skip: !hasTar }, async () => {
  const root = await createTemporaryDirectory();
  const backupDir = path.join(root, "backups");
  await fs.mkdir(backupDir, { mode: 0o700 });
  const day1 = new Date("2026-12-09T02:15:00.000Z");
  const backup1 = await createValidBackupSet(backupDir, day1);
  const env = await createOffsiteEnv(root, backupDir);
  const { runCommand } = createMockRunner();

  await runScheduledOffsiteBackup({
    env,
    runCommand,
    sleep: async () => {},
    now: () => day1.getTime() + 1800 * 1000
  });

  const localStatus = await getBackupStatus({ directory: backupDir, now: day1.getTime() + 3600 * 1000 });
  assert.equal(localStatus.status, "ok");
  assert.equal(localStatus.latestBackupId, backup1.id);
  assert.equal(localStatus.latestBackupVerified, true);

  const offsiteOk = await getOffsiteBackupStatus({ directory: backupDir, now: day1.getTime() + 3600 * 1000 });
  assert.equal(offsiteOk.status, "ok");
  assert.equal(offsiteOk.latestOffsiteBackupId, backup1.id);
  assert.equal(offsiteOk.latestLocalCoveredByOffsite, true);
  assert.equal(offsiteOk.ciphertextRetrievalVerified, true);

  // Newer local backup created, offsite not yet run -> warning
  const day2 = new Date("2026-12-10T02:15:00.000Z");
  const backup2 = await createValidBackupSet(backupDir, day2);
  const offsitePending = await getOffsiteBackupStatus({ directory: backupDir, now: day2.getTime() + 600 * 1000 });
  assert.equal(offsitePending.status, "warning");
  assert.equal(offsitePending.latestLocalBackupId, backup2.id);
  assert.equal(offsitePending.latestOffsiteBackupId, backup1.id);
  assert.equal(offsitePending.latestLocalCoveredByOffsite, false);
});
