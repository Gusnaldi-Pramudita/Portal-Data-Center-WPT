#!/usr/bin/env node
const fsp = require("node:fs/promises");
const path = require("node:path");
const { parseBackupDate } = require("./backup-utils");
const {
  OffsiteExportError,
  recordOffsiteFailureState,
  resolveOffsiteConfig
} = require("./export-offsite-backup");
const {
  acquireOffsiteLock,
  assertNoLocalBackupInProgress,
  ensurePrivateDirectory
} = require("./backup-offsite-staging");
const {
  DEFAULT_NEXTCLOUD_BILLING_REMOTE,
  exportBillingOffsite
} = require("./export-billing-offsite");
const { verifyBillingManifest } = require("./restore-billing-smoke");

const DEFAULT_MAX_AGE_SECONDS = 26 * 60 * 60;

function log(level, event, details = {}) {
  process.stdout.write(`${JSON.stringify({ timestamp: new Date().toISOString(), level, event, ...details })}\n`);
}

async function selectLatestVerifiedBillingManifest(directory, {
  maxAgeSeconds = DEFAULT_MAX_AGE_SECONDS,
  now = Date.now()
} = {}) {
  if (!Number.isSafeInteger(maxAgeSeconds) || maxAgeSeconds < 1) {
    throw new OffsiteExportError("config_invalid", "WPTECH_BACKUP_MAX_AGE_SECONDS must be a positive integer.");
  }

  const names = await fsp.readdir(directory);
  const candidateIds = [];
  let malformedCount = 0;

  for (const name of names) {
    if (!name.endsWith("-manifest.sha256")) continue;
    const match = name.match(/^(wptech-billing-staging-\d{8}T\d{6}\.\d{3}Z)-manifest\.sha256$/);
    if (!match) {
      malformedCount += 1;
      continue;
    }
    const normalizedId = match[1].replace("wptech-billing-staging-", "wptech-staging-");
    if (!parseBackupDate(normalizedId)) {
      malformedCount += 1;
      continue;
    }
    candidateIds.push(match[1]);
  }

  candidateIds.sort().reverse();
  if (candidateIds.length === 0) {
    throw new OffsiteExportError(
      malformedCount > 0 ? "invalid_local_backup" : "no_verified_local_backup",
      malformedCount > 0
        ? "Only malformed billing backup manifests were found."
        : "No billing backup manifests were found; run local billing backup first."
    );
  }

  const newestId = candidateIds[0];
  const manifestPath = path.join(directory, `${newestId}-manifest.sha256`);
  try {
    await verifyBillingManifest(manifestPath);
  } catch (error) {
    throw new OffsiteExportError(
      "invalid_local_backup",
      `Latest billing backup ${newestId} failed verification: ${error.message}`,
      { cause: error }
    );
  }

  const backupDate = parseBackupDate(newestId.replace("wptech-billing-staging-", "wptech-staging-"));
  const ageSeconds = Math.max(0, Math.floor((now - backupDate.getTime()) / 1000));
  if (ageSeconds > maxAgeSeconds) {
    throw new OffsiteExportError(
      "stale_local_backup",
      `Latest billing backup ${newestId} is stale (${ageSeconds}s > ${maxAgeSeconds}s).`
    );
  }

  return { backupId: newestId, manifestPath, ageSeconds };
}

async function runScheduledBillingOffsiteBackup({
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

  const requestedRemote = env.WPTECH_BILLING_OFFSITE_REMOTE ||
    env.WPTECH_OFFSITE_REMOTE ||
    DEFAULT_NEXTCLOUD_BILLING_REMOTE;

  const offsiteConfig = await resolveOffsiteConfig({
    ...env,
    WPTECH_OFFSITE_REMOTE: requestedRemote
  });
  const backupDir = await ensurePrivateDirectory(env.WPTECH_BILLING_BACKUP_DIR || "/var/backups/wptech/staging-billing");

  if (offsiteConfig.remote.startsWith("wptech-cloud:") &&
    String(env.WPTECH_NEXTCLOUD_OFFSITE_ENABLED || "false").toLowerCase() !== "true") {
    await recordOffsiteFailureState(backupDir, {
      backupId: null,
      category: "tls_verification_required",
      partialUpload: false
    });
    throw new OffsiteExportError(
      "tls_verification_required",
      "Nextcloud billing offsite transfer is disabled until TLS certificate verification succeeds."
    );
  }

  const maxAgeSeconds = Number(env.WPTECH_BACKUP_MAX_AGE_SECONDS || DEFAULT_MAX_AGE_SECONDS);
  const releaseLock = await acquireOffsiteLock(backupDir);
  let operationError;
  let selected;

  try {
    await assertNoLocalBackupInProgress(backupDir);
    selected = await selectLatestVerifiedBillingManifest(backupDir, {
      maxAgeSeconds,
      now: now()
    });

    const result = await exportBillingOffsite({
      manifestPath: selected.manifestPath,
      env: { ...env, WPTECH_BILLING_OFFSITE_REMOTE: requestedRemote },
      runCommand,
      sleep
    });

    log("info", "billing_offsite_scheduled_completed", {
      backupId: result.backupId,
      destination: result.destination,
      alreadyVerified: Boolean(result.alreadyVerified),
      localBackupAgeSeconds: selected.ageSeconds
    });
    return result;
  } catch (error) {
    operationError = error;
    const category = error instanceof OffsiteExportError ? error.category : "offsite_export_failed";
    if (!["remote_partial_upload", "remote_already_exists", "checksum_mismatch", "rclone_upload_failed", "rclone_download_failed", "age_encryption_failed", "tls_certificate_error", "remote_connection_failed", "command_timeout"].includes(category)) {
      await recordOffsiteFailureState(backupDir, {
        backupId: selected ? selected.backupId : null,
        category,
        partialUpload: false
      });
    }
    log("error", "billing_offsite_scheduled_failed", {
      backupId: selected ? selected.backupId : null,
      category,
      message: error.message
    });
    throw error;
  } finally {
    try {
      await releaseLock();
    } catch (lockError) {
      log("error", "billing_offsite_lock_release_failed", { message: lockError.message });
      if (!operationError) throw lockError;
    }
  }
}

if (require.main === module) {
  process.umask(0o077);
  runScheduledBillingOffsiteBackup().catch(() => {
    process.exitCode = 1;
  });
}

module.exports = {
  runScheduledBillingOffsiteBackup,
  selectLatestVerifiedBillingManifest
};
