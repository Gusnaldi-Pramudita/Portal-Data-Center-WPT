#!/usr/bin/env node
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const { createGzip } = require("node:zlib");
const { PassThrough } = require("node:stream");
const { pipeline } = require("node:stream/promises");
const {
  createBackupId,
  parseBackupDate,
  planRetention,
  sha256File,
  verifySafeTarArchive,
  verifyBackupSet,
  verifyGzipFile
} = require("./backup-utils");

const DUMP_COMMAND = `set -eu
umask 077
config_file="$(mktemp /tmp/wptech-backup-XXXXXX.cnf)"
trap 'rm -f "$config_file"' EXIT
cat > "$config_file"
mariadb-dump --defaults-extra-file="$config_file" --single-transaction --skip-lock-tables --quick --skip-triggers --no-tablespaces "$1" sessions`;

function log(level, event, details = {}) {
  process.stdout.write(`${JSON.stringify({ timestamp: new Date().toISOString(), level, event, ...details })}\n`);
}

function normalizeCommandOutput(output) {
  return output.replace(/[\r\n]+$/, "");
}

function readConfig(env = process.env) {
  const config = {
    backupDir: path.resolve(env.WPTECH_BACKUP_DIR || "/var/backups/wptech/staging"),
    appVolume: env.WPTECH_APP_VOLUME || "wptech_staging_data",
    mariadbContainer: env.WPTECH_MARIADB_CONTAINER || "wptech-mariadb",
    sessionDbName: env.WPTECH_SESSION_DB_NAME || "wptech_portal_staging",
    mysqlCnf: env.WPTECH_MYSQL_CNF ? path.resolve(env.WPTECH_MYSQL_CNF) : undefined,
    helperImage: env.WPTECH_BACKUP_HELPER_IMAGE || "busybox:1.36.1",
    minFreeBytes: Number(env.WPTECH_MIN_FREE_BYTES || 1024 * 1024 * 1024),
    retentionDaily: Number(env.WPTECH_RETENTION_DAILY || 7),
    retentionWeekly: Number(env.WPTECH_RETENTION_WEEKLY || 4)
  };
  if (!config.mysqlCnf) throw new Error("WPTECH_MYSQL_CNF must point to a protected MariaDB option file.");
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(config.appVolume) ||
    !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(config.mariadbContainer) ||
    !/^[A-Za-z0-9_]+$/.test(config.sessionDbName) ||
    !/^[A-Za-z0-9./:_-]+$/.test(config.helperImage)) {
    throw new Error("A Docker or database identifier contains unsupported characters.");
  }
  if (!Number.isInteger(config.retentionDaily) || config.retentionDaily < 1 ||
    !Number.isInteger(config.retentionWeekly) || config.retentionWeekly < 1) {
    throw new Error("Retention counts must be positive integers.");
  }
  if (!Number.isSafeInteger(config.minFreeBytes) || config.minFreeBytes < 0) {
    throw new Error("WPTECH_MIN_FREE_BYTES must be a non-negative safe integer.");
  }
  return config;
}

async function ensurePrivateDirectory(directory) {
  await fsp.mkdir(directory, { recursive: true, mode: 0o700 });
  const stat = await fsp.lstat(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("Backup directory must be a real directory.");
  if (process.platform !== "win32") {
    if ((stat.mode & 0o077) !== 0) {
      throw new Error("Backup directory permissions must be 0700 or more restrictive.");
    }
    if (process.platform === "linux" && (stat.uid !== 0 || stat.gid !== 0)) {
      throw new Error("Backup directory must be owned by root:root.");
    }
    if (await fsp.realpath(directory) !== path.resolve(directory)) {
      throw new Error("Backup directory path must not resolve through a symlink.");
    }
  }
}

async function readMysqlOptionFile(configPath) {
  const noFollow = fs.constants.O_NOFOLLOW || 0;
  const optionFile = await fsp.open(configPath, fs.constants.O_RDONLY | noFollow);
  try {
    const stat = await optionFile.stat();
    if (!stat.isFile() || stat.size > 65536) {
      throw new Error("MariaDB option file must be a regular file no larger than 64 KiB.");
    }
    if (process.platform !== "win32") {
      if ((stat.mode & 0o077) !== 0) {
        throw new Error("MariaDB option file permissions must be 0600 or more restrictive.");
      }
      if (process.platform === "linux" && (stat.uid !== 0 || stat.gid !== 0)) {
        throw new Error("MariaDB option file must be owned by root:root.");
      }
    }
    const content = await optionFile.readFile();
    return validateOptionFileContent(content);
  } finally {
    await optionFile.close();
  }
}

function validateOptionFileContent(content) {
  const text = Buffer.isBuffer(content) ? content.toString("utf8") : String(content);
  let sectionSeen = false;
  const options = new Set();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#") || line.startsWith(";")) continue;
    if (line.startsWith("!")) throw new Error("MariaDB option file must contain no include directives.");
    if (/^\[[^\]]+\]$/.test(line)) {
      if (line !== "[client]" || sectionSeen) {
        throw new Error("MariaDB option file must contain exactly one [client] section.");
      }
      sectionSeen = true;
      continue;
    }
    const option = line.match(/^([A-Za-z0-9_-]+)\s*=\s*(.*)$/);
    if (!sectionSeen || !option || !["user", "password", "protocol", "socket"].includes(option[1]) ||
      options.has(option[1])) {
      throw new Error("MariaDB option file contains an unsupported or duplicate option.");
    }
    if (["user", "password"].includes(option[1]) && !option[2].trim()) {
      throw new Error("MariaDB option file must contain client user/password settings.");
    }
    options.add(option[1]);
  }
  if (!sectionSeen || !options.has("user") || !options.has("password")) {
    throw new Error("MariaDB option file must contain client user/password settings.");
  }
  return Buffer.isBuffer(content) ? content : Buffer.from(text);
}

function assertFreeSpace(availableBytes, estimatedDataBytes, minimumFreeBytes) {
  const requiredBytes = estimatedDataBytes + minimumFreeBytes;
  if (!Number.isSafeInteger(availableBytes) || !Number.isSafeInteger(requiredBytes) ||
    availableBytes < requiredBytes) {
    throw new Error("Insufficient free space for a conservative backup estimate.");
  }
  return { availableBytes, requiredBytes };
}

async function ensureFreeSpace(directory, estimatedDataBytes, minimumFreeBytes) {
  const stats = await fsp.statfs(directory);
  const availableBytes = stats.bavail * stats.bsize;
  return assertFreeSpace(availableBytes, estimatedDataBytes, minimumFreeBytes);
}

async function acquireBackupLock(directory) {
  const lockPath = path.join(directory, ".backup.lock");
  let lock;
  try {
    lock = await fsp.open(lockPath, "wx", 0o600);
  } catch (error) {
    if (error.code === "EEXIST") {
      throw new Error("A backup lock already exists; confirm no backup is running before removing a stale lock.");
    }
    throw error;
  }

  let initialStat;
  try {
    initialStat = await lock.stat();
    await lock.writeFile(JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
    await lock.sync();
  } catch (error) {
    await lock.close();
    try {
      const current = await fsp.lstat(lockPath);
      if (initialStat && current.dev === initialStat.dev && current.ino === initialStat.ino) {
        await fsp.unlink(lockPath);
      } else {
        log("warn", "backup_lock_cleanup_skipped", { reason: "lock inode changed or could not be verified" });
      }
    } catch (cleanupError) {
      if (cleanupError.code !== "ENOENT") {
        throw new Error("Failed to clean up an incomplete backup lock.");
      }
    }
    throw error;
  }

  return async function releaseBackupLock() {
    await lock.close();
    const current = await fsp.lstat(lockPath);
    if (current.dev !== initialStat.dev || current.ino !== initialStat.ino) {
      throw new Error("Backup lock changed unexpectedly; refusing to remove it.");
    }
    await fsp.unlink(lockPath);
  };
}

function runCapture(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    const chunks = [];
    let length = 0;
    let failure;
    child.stdout.on("data", (chunk) => {
      length += chunk.length;
      if (length > 1024 * 1024) {
        failure = new Error("Command output exceeded the preflight limit.");
        child.kill();
      } else {
        chunks.push(chunk);
      }
    });
    child.stderr.on("data", () => {});
    child.once("error", () => reject(new Error(`${command} is unavailable.`)));
    child.once("close", (code) => {
      if (failure) return reject(failure);
      if (code !== 0) return reject(new Error(`${command} exited with code ${code}.`));
      resolve(normalizeCommandOutput(Buffer.concat(chunks).toString("utf8")));
    });
  });
}

async function runToFile(command, args, destination, input, compressOutput = false) {
  const child = spawn(command, args, { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  const output = fs.createWriteStream(destination, { flags: "wx", mode: 0o600 });
  const stream = compressOutput ? createGzip({ level: 6 }) : new PassThrough();
  let processError;
  let outputCreated = false;
  output.once("open", () => { outputCreated = true; });
  child.stderr.on("data", () => {});
  child.stdin.on("error", (error) => { processError = error; });
  const streamPromise = pipeline(child.stdout, stream, output);
  const exitPromise = new Promise((resolve, reject) => {
    child.once("error", () => reject(new Error(`${command} is unavailable.`)));
    child.once("close", (code) => {
      if (code !== 0) reject(new Error(`${command} exited with code ${code}.`));
      else if (processError) reject(new Error(`${command} input stream failed.`));
      else resolve();
    });
  });
  if (input) child.stdin.end(input);
  else child.stdin.end();

  try {
    await Promise.all([streamPromise, exitPromise]);
  } catch (error) {
    child.kill();
    await Promise.allSettled([streamPromise, exitPromise]);
    if (outputCreated) {
      try {
        await fsp.unlink(destination);
      } catch (cleanupError) {
        if (cleanupError.code !== "ENOENT") {
          throw new Error(`Failed to remove incomplete backup artifact after ${error.message}.`);
        }
      }
    }
    throw error;
  }
}

async function preflight(config, capture = runCapture, checkFreeSpace = ensureFreeSpace) {
  const volumeName = normalizeCommandOutput(await capture("docker", [
    "volume", "inspect", "--format", "{{.Name}}", config.appVolume
  ]));
  if (volumeName !== config.appVolume) throw new Error("Staging application volume was not found.");
  const isRunning = normalizeCommandOutput(await capture("docker", [
    "container", "inspect", "--format", "{{.State.Running}}", config.mariadbContainer
  ]));
  if (isRunning !== "true") {
    throw new Error("Staging MariaDB container is not running.");
  }
  await capture("docker", ["image", "inspect", "--format", "{{.Id}}", config.helperImage]);
  const volumeUsage = await capture("docker", [
    "run", "--rm", "--network", "none", "--read-only", "--cap-drop=ALL",
    "--security-opt=no-new-privileges:true", "--user", "1000:1000",
    "--mount", `type=volume,source=${config.appVolume},target=/data,readonly`,
    "--entrypoint", "du", config.helperImage, "-sk", "/data"
  ]);
  const usageMatch = volumeUsage.trim().match(/^(\d+)\s+\/data$/);
  if (!usageMatch) throw new Error("Could not estimate the application volume size.");
  const estimate = Number(usageMatch[1]) * 1024;
  if (!Number.isSafeInteger(estimate)) throw new Error("Application volume size estimate is invalid.");
  await checkFreeSpace(config.backupDir, estimate, config.minFreeBytes);
}

async function publishNoReplace(tempPath, finalPath, onPublished) {
  await fsp.link(tempPath, finalPath);
  onPublished();
  await fsp.unlink(tempPath);
}

async function findCompleteBackups(directory) {
  const names = await fsp.readdir(directory);
  const ids = new Set();
  for (const name of names) {
    const match = name.match(/^(wptech-staging-\d{8}T\d{6}\.\d{3}Z)-manifest\.sha256$/);
    if (match) ids.add(match[1]);
  }
  const complete = [];
  for (const id of ids) {
    const date = parseBackupDate(id);
    if (!date) continue;
    try {
      const verified = await verifyBackupSet(path.join(directory, `${id}-manifest.sha256`));
      const appArchive = verified.entries.find((entry) => entry.name.endsWith("-data.tar.gz"));
      await verifySafeTarArchive(appArchive.path);
      complete.push({ id, date });
    } catch (error) {
      log("warn", "retention_kept_unverified_backup", { backupId: id, message: error.message });
    }
  }
  return complete;
}

async function applyRetention(config, newBackupId) {
  const backups = await findCompleteBackups(config.backupDir);
  const plan = planRetention(backups, {
    dailyCount: config.retentionDaily,
    weeklyCount: config.retentionWeekly
  });
  if (!plan.keep.includes(newBackupId)) throw new Error("Retention plan did not preserve the newly verified backup.");
  for (const id of plan.remove) {
    for (const suffix of ["data.tar.gz", "session.sql.gz", "manifest.sha256"]) {
      await fsp.unlink(path.join(config.backupDir, `${id}-${suffix}`));
    }
    for (const suffix of ["data.tar.gz.age", "session.sql.gz.age", "manifest.sha256.age"]) {
      try {
        await fsp.unlink(path.join(config.backupDir, `${id}-${suffix}`));
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
    }
  }
  return plan.remove.length;
}

async function runBackup(options = {}) {
  const config = readConfig(options.env);
  let stage = "configuration";
  const createdPaths = [];
  let verified = false;
  let backupId;
  let releaseLock;
  let operationError;

  try {
    await ensurePrivateDirectory(config.backupDir);
    releaseLock = await acquireBackupLock(config.backupDir);
    const mysqlOptionFile = await readMysqlOptionFile(config.mysqlCnf);
    stage = "preflight";
    await preflight(config);

    backupId = createBackupId();
    const names = {
      app: `${backupId}-data.tar.gz`,
      database: `${backupId}-session.sql.gz`,
      manifest: `${backupId}-manifest.sha256`
    };
    const destinations = Object.fromEntries(Object.entries(names).map(([key, name]) => [
      key,
      path.join(config.backupDir, name)
    ]));
    for (const destination of Object.values(destinations)) {
      try {
        await fsp.lstat(destination);
        throw new Error("A backup with this timestamp already exists.");
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
    }

    const temporary = Object.fromEntries(Object.entries(destinations).map(([key, value]) => [
      key,
      `${value}.partial`
    ]));
    stage = "application_archive";
    await runToFile("docker", [
      "run", "--rm", "--network", "none", "--read-only", "--cap-drop=ALL",
      "--security-opt=no-new-privileges:true", "--user", "1000:1000",
      "--mount", `type=volume,source=${config.appVolume},target=/data,readonly`,
      "--entrypoint", "tar", config.helperImage, "-czf", "-", "-C", "/data", "."
    ], temporary.app);
    createdPaths.push(temporary.app);
    await verifyGzipFile(temporary.app);
    await verifySafeTarArchive(temporary.app);

    stage = "session_database_dump";
    await runToFile("docker", [
      "exec", "-i", config.mariadbContainer, "sh", "-c", DUMP_COMMAND, "sh", config.sessionDbName
    ], temporary.database, mysqlOptionFile, true);
    createdPaths.push(temporary.database);
    await verifyGzipFile(temporary.database);

    stage = "publishing";
    await publishNoReplace(temporary.app, destinations.app, () => createdPaths.push(destinations.app));
    await publishNoReplace(temporary.database, destinations.database, () => createdPaths.push(destinations.database));

    const manifestContent = `${await sha256File(destinations.app)}  ${names.app}\n` +
      `${await sha256File(destinations.database)}  ${names.database}\n`;
    const manifestFile = await fsp.open(temporary.manifest, "wx", 0o600);
    createdPaths.push(temporary.manifest);
    try {
      await manifestFile.writeFile(manifestContent);
      await manifestFile.sync();
    } finally {
      await manifestFile.close();
    }
    await publishNoReplace(temporary.manifest, destinations.manifest, () => createdPaths.push(destinations.manifest));

    stage = "verification";
    await verifyBackupSet(destinations.manifest);
    await verifySafeTarArchive(destinations.app);
    verified = true;
    log("info", "backup_verified", { backupId, files: Object.values(names) });

    if (options.pruneApproved) {
      stage = "retention";
      const removedSets = await applyRetention(config, backupId);
      log("info", "retention_applied", {
        backupId,
        dailyCount: config.retentionDaily,
        weeklyCount: config.retentionWeekly,
        removedSets
      });
    } else {
      log("info", "retention_skipped", { reason: "explicit --prune-approved flag not supplied" });
    }
    return { backupId, files: Object.values(names) };
  } catch (error) {
    operationError = error;
    if (!verified) {
      let cleanupFailures = 0;
      for (const filePath of createdPaths.reverse()) {
        try {
          await fsp.unlink(filePath);
        } catch (cleanupError) {
          if (cleanupError.code !== "ENOENT") cleanupFailures += 1;
        }
      }
      if (cleanupFailures) log("warn", "backup_cleanup_incomplete", { cleanupFailures });
    }
    log("error", "backup_failed", { stage, backupId, message: error.message });
    throw error;
  } finally {
    if (releaseLock) {
      try {
        await releaseLock();
      } catch (error) {
        log("error", "backup_lock_release_failed", { backupId, message: error.message });
        if (!operationError) throw error;
      }
    }
  }
}

async function main() {
  process.umask(0o077);
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== "--prune-approved") ||
    args.filter((arg) => arg === "--prune-approved").length > 1) {
    throw new Error("Usage: node backup-staging.js [--prune-approved]");
  }
  await runBackup({ pruneApproved: args.includes("--prune-approved") });
}

if (require.main === module) {
  main().catch((error) => {
    log("error", "backup_failed", { stage: "startup", message: error.message });
    process.exitCode = 1;
  });
}

module.exports = {
  acquireBackupLock,
  ensureFreeSpace,
  ensurePrivateDirectory,
  findCompleteBackups,
  readConfig,
  readMysqlOptionFile,
  preflight,
  runBackup,
  runCapture,
  runToFile,
  assertFreeSpace,
  validateOptionFileContent
};
