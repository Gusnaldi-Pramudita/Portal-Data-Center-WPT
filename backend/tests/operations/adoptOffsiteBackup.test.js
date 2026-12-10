const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { execFileSync, spawnSync } = require("node:child_process");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { gzipSync } = require("node:zlib");
const { afterEach, test } = require("node:test");
const { createBackupId } = require("../../scripts/backup-utils");
const { readOffsiteStatus } = require("../../scripts/export-offsite-backup");
const { runScheduledOffsiteBackup } = require("../../scripts/backup-offsite-staging");
const { getOffsiteBackupStatus } = require("../../scripts/offsite-backup-status");
const {
  adoptExistingOffsiteBackup,
  parseArgs,
  validateRemoteListing
} = require("../../scripts/adopt-offsite-backup");

const temporaryDirectories = [];
const hasTar = spawnSync("tar", ["--version"], { stdio: "ignore" }).status === 0;
const TEST_RECIPIENT = `age1${"q".repeat(58)}`;

async function createTemporaryDirectory() {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "wptech-adopt-test-"));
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

async function createAdoptionFixture(root) {
  const backupDir = path.join(root, "backups");
  await fs.mkdir(backupDir, { mode: 0o700 });
  const date = new Date("2026-12-10T02:22:17.701Z");
  const backup = await createValidBackupSet(backupDir, date);
  const recipientFile = path.join(root, "age-recipient.txt");
  const rcloneConf = path.join(root, "rclone.conf");
  await fs.writeFile(recipientFile, `${TEST_RECIPIENT}\n`, { mode: 0o600 });
  await fs.writeFile(rcloneConf, "[wptech-gdrive]\ntype = drive\n", { mode: 0o600 });

  const env = {
    WPTECH_BACKUP_DIR: backupDir,
    WPTECH_AGE_RECIPIENT_FILE: recipientFile,
    WPTECH_OFFSITE_REMOTE: "wptech-gdrive:WPTech-Backups/staging",
    RCLONE_CONFIG: rcloneConf,
    WPTECH_OFFSITE_RETRY_DELAY_MS: "1",
    WPTECH_OFFSITE_MAX_RETRIES: "2"
  };

  const remoteObjects = new Map();
  const checksumLines = [];
  const remotePrefix = `wptech-gdrive:WPTech-Backups/staging/${backup.id}`;
  for (const filename of [
    `${backup.id}-data.tar.gz.age`,
    `${backup.id}-session.sql.gz.age`,
    `${backup.id}-manifest.sha256.age`
  ]) {
    const cipherBytes = Buffer.from(`AGE-CIPHERTEXT:${filename}`);
    remoteObjects.set(`${remotePrefix}/${filename}`, cipherBytes);
    const sha256 = crypto.createHash("sha256").update(cipherBytes).digest("hex");
    checksumLines.push(`${sha256}  ${filename}`);
  }

  const checksumFilePath = path.join(root, "trusted-ciphertext.sha256");
  await fs.writeFile(checksumFilePath, `${checksumLines.join("\n")}\n`, { mode: 0o600 });

  return { backupDir, backup, date, env, remoteObjects, checksumFilePath };
}

function createRemoteRunner(remoteObjects) {
  return async (command, args) => {
    if (command === "rclone" && args[0] === "lsf" && args[1] === "--dirs-only") {
      const prefix = `${args[2]}/`;
      const dirs = new Set();
      for (const key of remoteObjects.keys()) {
        if (key.startsWith(prefix)) {
          const dir = key.slice(prefix.length).split("/")[0];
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
    if (command === "rclone" && args[0] === "lsf") {
      const prefix = `${args[1]}/`;
      const entries = new Set();
      for (const key of remoteObjects.keys()) {
        if (key.startsWith(prefix)) {
          const rest = key.slice(prefix.length);
          if (!rest) continue;
          const parts = rest.split("/");
          entries.add(parts.length > 1 ? `${parts[0]}/` : parts[0]);
        }
      }
      return [...entries].join("\n");
    }
    if (command === "rclone" && args[0] === "copyto") {
      const remotePath = args[1];
      const localPath = args[2];
      if (!remoteObjects.has(remotePath)) {
        throw new Error(`Missing mocked remote object: ${remotePath}`);
      }
      await fs.writeFile(localPath, remoteObjects.get(remotePath));
      return "";
    }
    throw new Error(`Unexpected command: ${command} ${args.join(" ")}`);
  };
}

afterEach(async () => {
  for (const directory of temporaryDirectories.splice(0)) {
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("adoption verifies downloaded ciphertext against trusted checksums and unblocks scheduled reruns", { skip: !hasTar }, async () => {
  const root = await createTemporaryDirectory();
  const { backupDir, backup, date, env, remoteObjects, checksumFilePath } = await createAdoptionFixture(root);
  const runCommand = createRemoteRunner(remoteObjects);

  const adopted = await adoptExistingOffsiteBackup({
    manifestPath: backup.manifestPath,
    checksumFilePath,
    env,
    runCommand,
    sleep: async () => {}
  });

  assert.equal(adopted.adopted, true);
  assert.equal(adopted.backupId, backup.id);
  assert.equal(adopted.verifiedFiles.length, 3);

  const status = await readOffsiteStatus(backupDir);
  assert.equal(status.latestVerifiedBackupId, backup.id);
  assert.equal(status.ciphertextRetrievalVerified, true);
  assert.equal(status.verifiedBackups[backup.id].adopted, true);

  const rerun = await runScheduledOffsiteBackup({
    env,
    runCommand,
    sleep: async () => {},
    now: () => date.getTime() + 3600 * 1000
  });
  assert.equal(rerun.alreadyVerified, true);
  assert.equal(rerun.backupId, backup.id);

  const zabbixStatus = await getOffsiteBackupStatus({
    directory: backupDir,
    now: date.getTime() + 3600 * 1000
  });
  assert.equal(zabbixStatus.status, "ok");
  assert.equal(zabbixStatus.latestLocalCoveredByOffsite, true);
  assert.equal(zabbixStatus.errorCategory, null);
});

test("adoption fails closed when trusted ciphertext checksum evidence is missing", { skip: !hasTar }, async () => {
  const root = await createTemporaryDirectory();
  const { backupDir, backup, env, remoteObjects } = await createAdoptionFixture(root);

  assert.throws(
    () => parseArgs(["--manifest", backup.manifestPath]),
    (error) => error.category === "adoption_evidence_required"
  );

  await assert.rejects(
    adoptExistingOffsiteBackup({
      manifestPath: backup.manifestPath,
      checksumFilePath: path.join(root, "does-not-exist.sha256"),
      env,
      runCommand: createRemoteRunner(remoteObjects),
      sleep: async () => {}
    }),
    (error) => error.category === "adoption_evidence_required"
  );
  assert.equal(await readOffsiteStatus(backupDir), null);
});

test("adoption rejects incorrect ciphertext checksums without writing success state", { skip: !hasTar }, async () => {
  const root = await createTemporaryDirectory();
  const { backupDir, backup, env, remoteObjects, checksumFilePath } = await createAdoptionFixture(root);
  const badContent = (await fs.readFile(checksumFilePath, "utf8")).replace(/^[a-f0-9]{64}/m, "0".repeat(64));
  await fs.writeFile(checksumFilePath, badContent, { mode: 0o600 });

  await assert.rejects(
    adoptExistingOffsiteBackup({
      manifestPath: backup.manifestPath,
      checksumFilePath,
      env,
      runCommand: createRemoteRunner(remoteObjects),
      sleep: async () => {}
    }),
    (error) => error.category === "checksum_mismatch"
  );
  assert.equal(await readOffsiteStatus(backupDir), null);
  assert.equal((await fs.readdir(backupDir)).some((n) => n.startsWith(".offsite-adopt-")), false);
});

test("adoption rejects partial remote uploads", { skip: !hasTar }, async () => {
  const root = await createTemporaryDirectory();
  const { backup, env, remoteObjects, checksumFilePath } = await createAdoptionFixture(root);
  remoteObjects.delete(`wptech-gdrive:WPTech-Backups/staging/${backup.id}/${backup.id}-manifest.sha256.age`);

  await assert.rejects(
    adoptExistingOffsiteBackup({
      manifestPath: backup.manifestPath,
      checksumFilePath,
      env,
      runCommand: createRemoteRunner(remoteObjects),
      sleep: async () => {}
    }),
    (error) => error.category === "remote_partial_upload"
  );
});

test("adoption rejects unexpected extra files, subdirectories, and duplicate filenames on remote", { skip: !hasTar }, async () => {
  const root = await createTemporaryDirectory();
  const { backup, env, remoteObjects, checksumFilePath } = await createAdoptionFixture(root);
  const expected = [
    `${backup.id}-data.tar.gz.age`,
    `${backup.id}-session.sql.gz.age`,
    `${backup.id}-manifest.sha256.age`
  ];

  assert.throws(
    () => validateRemoteListing(`${expected.join("\n")}\n${expected[0]}\n`, expected),
    (error) => error.category === "remote_invalid_structure"
  );
  assert.throws(
    () => validateRemoteListing(`${expected.join("\n")}\nnested/\n`, expected),
    (error) => error.category === "remote_invalid_structure"
  );

  remoteObjects.set(`wptech-gdrive:WPTech-Backups/staging/${backup.id}/unexpected.txt`, Buffer.from("extra"));
  await assert.rejects(
    adoptExistingOffsiteBackup({
      manifestPath: backup.manifestPath,
      checksumFilePath,
      env,
      runCommand: createRemoteRunner(remoteObjects),
      sleep: async () => {}
    }),
    (error) => error.category === "remote_invalid_structure"
  );
});

test("adoption rejects malicious identifiers, arbitrary remote paths, and private identity files", { skip: !hasTar }, async () => {
  const root = await createTemporaryDirectory();
  const { backup, env, remoteObjects, checksumFilePath } = await createAdoptionFixture(root);

  // Arbitrary/traversal remote path
  await assert.rejects(
    adoptExistingOffsiteBackup({
      manifestPath: backup.manifestPath,
      checksumFilePath,
      env: { ...env, WPTECH_OFFSITE_REMOTE: "wptech-gdrive:../escape" },
      runCommand: createRemoteRunner(remoteObjects),
      sleep: async () => {}
    }),
    (error) => error.category === "config_invalid"
  );

  // Private age identity forbidden
  await assert.rejects(
    adoptExistingOffsiteBackup({
      manifestPath: backup.manifestPath,
      checksumFilePath,
      env: { ...env, WPTECH_AGE_IDENTITY_FILE: path.join(root, "identity.txt") },
      runCommand: createRemoteRunner(remoteObjects),
      sleep: async () => {}
    }),
    (error) => error.category === "config_invalid"
  );

  // Malicious/invalid backup manifest name
  const badManifest = path.join(path.dirname(backup.manifestPath), "evil-manifest.sha256");
  await fs.writeFile(badManifest, "invalid");
  await assert.rejects(
    adoptExistingOffsiteBackup({
      manifestPath: badManifest,
      checksumFilePath,
      env,
      runCommand: createRemoteRunner(remoteObjects),
      sleep: async () => {}
    }),
    /invalid/
  );

  // Traversal filename inside checksum file
  await fs.writeFile(
    checksumFilePath,
    `${"a".repeat(64)}  ../escape.age\n${"b".repeat(64)}  ${backup.id}-session.sql.gz.age\n${"c".repeat(64)}  ${backup.id}-manifest.sha256.age\n`
  );
  await assert.rejects(
    adoptExistingOffsiteBackup({
      manifestPath: backup.manifestPath,
      checksumFilePath,
      env,
      runCommand: createRemoteRunner(remoteObjects),
      sleep: async () => {}
    }),
    (error) => error.category === "adoption_evidence_invalid"
  );
});
