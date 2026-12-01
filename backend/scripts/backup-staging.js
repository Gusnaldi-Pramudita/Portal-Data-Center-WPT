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
mariadb-dump --defaults-extra-file="$config_file" --single-transaction --skip-lock-tables --quick --databases "$1"`;

function log(level, event, details = {}) {
  process.stdout.write(`${JSON.stringify({ timestamp: new Date().toISOString(), level, event, ...details })}\n`);
}

function readConfig(env = process.env) {
  const config = {
    backupDir: path.resolve(env.WPTECH_BACKUP_DIR || "/var/backups/wptech/staging"),
    appVolume: env.WPTECH_APP_VOLUME || "wptech_staging_data",
    mariadbContainer: env.WPTECH_MARIADB_CONTAINER || "wptech-mariadb",
    sessionDbName: env.WPTECH_SESSION_DB_NAME || "wptech_portal_staging",
    mysqlCnf: env.WPTECH_MYSQL_CNF ? path.resolve(env.WPTECH_MYSQL_CNF) : undefined,
    helperImage: env.WPTECH_BACKUP_HELPER_IMAGE || "busybox:1.36.1",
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
  return config;
}

async function ensurePrivateDirectory(directory) {
  await fsp.mkdir(directory, { recursive: true, mode: 0o700 });
  const stat = await fsp.lstat(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("Backup directory must be a real directory.");
  if (process.platform !== "win32" && (stat.mode & 0o077) !== 0) {
    throw new Error("Backup directory permissions must be 0700 or more restrictive.");
  }
}

async function readMysqlOptionFile(configPath) {
  const stat = await fsp.lstat(configPath);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 65536) {
    throw new Error("MariaDB option file must be a regular file no larger than 64 KiB.");
  }
  if (process.platform !== "win32" && (stat.mode & 0o077) !== 0) {
    throw new Error("MariaDB option file permissions must be 0600 or more restrictive.");
  }
  const content = await fsp.readFile(configPath);
  const text = content.toString("utf8");
  if (/^\s*!/m.test(text) || !/^\s*\[client\]\s*$/m.test(text) ||
    !/^\s*user\s*=\s*\S/m.test(text) || !/^\s*password\s*=\s*\S/m.test(text)) {
    throw new Error("MariaDB option file must contain client user/password settings and no include directives.");
  }
  return content;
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
      resolve(Buffer.concat(chunks).toString("utf8"));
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

async function preflight(config) {
  const volumeName = await runCapture("docker", [
    "volume", "inspect", "--format", "{{.Name}}", config.appVolume
  ]);
  if (volumeName !== config.appVolume) throw new Error("Staging application volume was not found.");
  const isRunning = await runCapture("docker", [
    "container", "inspect", "--format", "{{.State.Running}}", config.mariadbContainer
  ]);
  if (isRunning !== "true") {
    throw new Error("Staging MariaDB container is not running.");
  }
  await runCapture("docker", ["image", "inspect", "--format", "{{.Id}}", config.helperImage]);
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
    const files = [`${id}-data.tar.gz`, `${id}-session.sql.gz`, `${id}-manifest.sha256`];
    if ((await Promise.all(files.map((file) => fsp.stat(path.join(directory, file)).then(() => true, () => false)))).every(Boolean)) {
      complete.push({ id, date: parseBackupDate(id) });
    }
  }
  return complete.filter((backup) => backup.date);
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

  try {
    await ensurePrivateDirectory(config.backupDir);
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

module.exports = { readConfig, runBackup };
