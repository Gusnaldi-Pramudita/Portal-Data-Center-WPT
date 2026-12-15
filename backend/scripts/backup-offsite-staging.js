#!/usr/bin/env node
const fsp = require("node:fs/promises");
const path = require("node:path");
const {
  parseBackupDate,
  verifyBackupSet,
  verifySafeTarArchive
} = require("./backup-utils");
const {
  OffsiteExportError,
  exportOffsiteBackup,
  recordOffsiteFailureState,
  resolveOffsiteConfig
} = require("./export-offsite-backup");

const OFFSITE_LOCK_FILENAME = ".offsite-backup.lock";
const LOCAL_LOCK_FILENAME = ".backup.lock";
const DEFAULT_MAX_LOCAL_AGE_SECONDS = 26 * 60 * 60;

function log(level, event, details = {}) {
  process.stdout.write(`${JSON.stringify({ timestamp: new Date().toISOString(), level, event, ...details })}\n`);
}

async function ensurePrivateDirectory(directory) {
  const resolved = path.resolve(directory);
  let stat;
  try {
    stat = await fsp.lstat(resolved);
  } catch (error) {
    if (error.code === "EACCES" || error.code === "EPERM") {
      throw new OffsiteExportError("permission_denied", "Backup directory is not accessible.");
    }
    throw new OffsiteExportError("config_missing", "Backup directory does not exist.");
  }
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new OffsiteExportError("config_invalid", "Backup directory must be a real directory.");
  }
  if (process.platform !== "win32") {
    if ((stat.mode & 0o077) !== 0) {
      throw new OffsiteExportError("permission_denied", "Backup directory permissions must be 0700 or more restrictive.");
    }
    if (process.platform === "linux" && (stat.uid !== 0 || stat.gid !== 0)) {
      throw new OffsiteExportError("permission_denied", "Backup directory must be owned by root:root.");
    }
    if (await fsp.realpath(resolved) !== resolved) {
      throw new OffsiteExportError("config_invalid", "Backup directory path must not resolve through a symlink.");
    }
  }
  return resolved;
}

async function acquireOffsiteLock(directory) {
  const lockPath = path.join(directory, OFFSITE_LOCK_FILENAME);
  let lock;
  try {
    lock = await fsp.open(lockPath, "wx", 0o600);
  } catch (error) {
    if (error.code === "EEXIST") {
      throw new OffsiteExportError(
        "lock_conflict",
        "An offsite backup lock already exists; confirm no offsite export is running before removing a stale lock."
      );
    }
    if (error.code === "EACCES" || error.code === "EPERM") {
      throw new OffsiteExportError("permission_denied", "Cannot create offsite backup lock.");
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
      }
    } catch {
      // Ignore cleanup error on failed lock write
    }
    throw error;
  }

  return async function releaseOffsiteLock() {
    await lock.close();
    const current = await fsp.lstat(lockPath);
    if (current.dev !== initialStat.dev || current.ino !== initialStat.ino) {
      throw new OffsiteExportError("lock_conflict", "Offsite backup lock changed unexpectedly; refusing to remove it.");
    }
    await fsp.unlink(lockPath);
  };
}

async function assertNoLocalBackupInProgress(directory) {
  const localLockPath = path.join(directory, LOCAL_LOCK_FILENAME);
  try {
    await fsp.lstat(localLockPath);
    throw new OffsiteExportError(
      "local_backup_in_progress",
      "A local staging backup is currently in progress; deferring offsite export."
    );
  } catch (error) {
    if (error.code === "ENOENT") return;
    if (error instanceof OffsiteExportError) throw error;
    throw new OffsiteExportError("permission_denied", "Unable to inspect local backup lock state.");
  }
}

async function selectLatestVerifiedLocalManifest(directory, {
  maxAgeSeconds = DEFAULT_MAX_LOCAL_AGE_SECONDS,
  now = Date.now()
} = {}) {
  if (!Number.isSafeInteger(maxAgeSeconds) || maxAgeSeconds < 1) {
    throw new OffsiteExportError("config_invalid", "WPTECH_BACKUP_MAX_AGE_SECONDS must be a positive integer.");
  }

  const names = await fsp.readdir(directory);
  const candidateIds = [];
  let malformedManifestCount = 0;

  for (const name of names) {
    if (!name.endsWith("-manifest.sha256")) continue;
    const match = name.match(/^(wptech-staging-\d{8}T\d{6}\.\d{3}Z)-manifest\.sha256$/);
    if (!match || !parseBackupDate(match[1])) {
      malformedManifestCount += 1;
      continue;
    }
    candidateIds.push(match[1]);
  }

  candidateIds.sort().reverse();
  if (candidateIds.length === 0) {
    throw new OffsiteExportError(
      malformedManifestCount > 0 ? "invalid_local_backup" : "no_verified_local_backup",
      malformedManifestCount > 0
        ? "Only malformed local backup manifests were found; refusing offsite export."
        : "No local backup manifests were found; local backup must succeed before offsite export."
    );
  }

  const newestId = candidateIds[0];
  const newestManifestPath = path.join(directory, `${newestId}-manifest.sha256`);
  try {
    const backup = await verifyBackupSet(newestManifestPath);
    const appArchive = backup.entries.find((entry) => entry.name.endsWith("-data.tar.gz"));
    await verifySafeTarArchive(appArchive.path);
  } catch (error) {
    throw new OffsiteExportError(
      "invalid_local_backup",
      `Latest local backup ${newestId} failed integrity verification: ${error.message}`,
      { cause: error }
    );
  }

  const backupDate = parseBackupDate(newestId);
  const ageSeconds = Math.max(0, Math.floor((now - backupDate.getTime()) / 1000));
  if (ageSeconds > maxAgeSeconds) {
    throw new OffsiteExportError(
      "stale_local_backup",
      `Latest verified local backup ${newestId} is stale (${ageSeconds}s > ${maxAgeSeconds}s); run a fresh local backup first.`
    );
  }

  return {
    backupId: newestId,
    manifestPath: newestManifestPath,
    ageSeconds
  };
}

async function runScheduledOffsiteBackup({
  env = process.env,
  runCommand,
  sleep,
  now = Date.now
} = {}) {
  if (env.WPTECH_AGE_IDENTITY_FILE) {
    throw new OffsiteExportError(
      "config_invalid",
      "WPTECH_AGE_IDENTITY_FILE must not be configured for unattended staging offsite exports."
    );
  }

  const offsiteConfig = await resolveOffsiteConfig(env);
  const backupDir = await ensurePrivateDirectory(env.WPTECH_BACKUP_DIR || "/var/backups/wptech/staging");
  const maxAgeSeconds = Number(env.WPTECH_BACKUP_MAX_AGE_SECONDS || DEFAULT_MAX_LOCAL_AGE_SECONDS);

  if (offsiteConfig.remote.startsWith("wptech-cloud:") &&
    String(env.WPTECH_NEXTCLOUD_OFFSITE_ENABLED || "false").toLowerCase() !== "true") {
    await recordOffsiteFailureState(backupDir, {
      backupId: null,
      category: "tls_verification_required",
      partialUpload: false
    });
    throw new OffsiteExportError(
      "tls_verification_required",
      "Nextcloud offsite transfer is disabled until the TLS certificate chain is verified (set WPTECH_NEXTCLOUD_OFFSITE_ENABLED=true after TLS validation)."
    );
  }

  const releaseLock = await acquireOffsiteLock(backupDir);
  let operationError;
  let selected;

  try {
    await assertNoLocalBackupInProgress(backupDir);
    selected = await selectLatestVerifiedLocalManifest(backupDir, {
      maxAgeSeconds,
      now: now()
    });

    const result = await exportOffsiteBackup({
      manifestPath: selected.manifestPath,
      env,
      runCommand,
      sleep
    });

    log("info", "offsite_scheduled_export_completed", {
      backupId: result.backupId,
      destination: result.destination,
      alreadyVerified: Boolean(result.alreadyVerified),
      localBackupAgeSeconds: selected.ageSeconds
    });
    return result;
  } catch (error) {
    operationError = error;
    const category = error instanceof OffsiteExportError ? error.category : "offsite_export_failed";
    if (!["remote_partial_upload", "remote_already_exists", "checksum_mismatch", "rclone_upload_failed", "rclone_download_failed", "age_encryption_failed", "oauth_token_expired", "remote_connection_failed", "command_timeout"].includes(category)) {
      await recordOffsiteFailureState(backupDir, {
        backupId: selected ? selected.backupId : null,
        category,
        partialUpload: false
      });
    }
    log("error", "offsite_scheduled_export_failed", {
      backupId: selected ? selected.backupId : null,
      category,
      message: error.message
    });
    throw error;
  } finally {
    try {
      await releaseLock();
    } catch (lockError) {
      log("error", "offsite_lock_release_failed", { message: lockError.message });
      if (!operationError) throw lockError;
    }
  }
}

async function main() {
  process.umask(0o077);
  if (process.argv.slice(2).length > 0) {
    throw new OffsiteExportError("config_invalid", "Usage: node backup-offsite-staging.js");
  }
  await runScheduledOffsiteBackup();
}

if (require.main === module) {
  main().catch((error) => {
    log("error", "offsite_scheduled_export_failed", {
      stage: "startup",
      category: error instanceof OffsiteExportError ? error.category : "offsite_export_failed",
      message: error.message
    });
    process.exitCode = 1;
  });
}

module.exports = {
  OFFSITE_LOCK_FILENAME,
  acquireOffsiteLock,
  assertNoLocalBackupInProgress,
  ensurePrivateDirectory,
  runScheduledOffsiteBackup,
  selectLatestVerifiedLocalManifest
};
