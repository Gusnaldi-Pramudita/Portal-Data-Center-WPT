#!/usr/bin/env node
const fsp = require("node:fs/promises");
const path = require("node:path");
const {
  parseBackupDate,
  verifyBackupSet,
  verifySafeTarArchive
} = require("./backup-utils");
const { readOffsiteStatus } = require("./export-offsite-backup");

const DEFAULT_OFFSITE_MAX_AGE_SECONDS = 28 * 60 * 60;

async function findLatestVerifiedLocalBackupId(directory) {
  const names = await fsp.readdir(directory);
  const backupIds = new Set();
  for (const name of names) {
    const match = name.match(/^(wptech-staging-\d{8}T\d{6}\.\d{3}Z)-manifest\.sha256$/);
    if (match) backupIds.add(match[1]);
  }
  const sortedIds = [...backupIds].sort().reverse();
  for (const backupId of sortedIds) {
    try {
      const backup = await verifyBackupSet(path.join(directory, `${backupId}-manifest.sha256`));
      const archive = backup.entries.find((entry) => entry.name.endsWith("-data.tar.gz"));
      await verifySafeTarArchive(archive.path);
      if (parseBackupDate(backupId)) return backupId;
    } catch {
      // Continue searching for the latest verified local backup
    }
  }
  return null;
}

async function getOffsiteBackupStatus({
  directory = process.env.WPTECH_BACKUP_DIR || "/var/backups/wptech/staging",
  maxAgeSeconds = Number(process.env.WPTECH_OFFSITE_MAX_AGE_SECONDS || DEFAULT_OFFSITE_MAX_AGE_SECONDS),
  now = Date.now()
} = {}) {
  if (!Number.isSafeInteger(maxAgeSeconds) || maxAgeSeconds < 1) {
    throw new Error("Offsite backup monitoring threshold WPTECH_OFFSITE_MAX_AGE_SECONDS is invalid.");
  }

  const resolvedDirectory = path.resolve(directory);
  const directoryStat = await fsp.lstat(resolvedDirectory);
  if (!directoryStat.isDirectory() || directoryStat.isSymbolicLink()) {
    throw new Error("Backup directory must be a real directory.");
  }
  if (process.platform !== "win32" &&
    ((directoryStat.mode & 0o077) !== 0 ||
      (process.platform === "linux" && (directoryStat.uid !== 0 || directoryStat.gid !== 0)))) {
    throw new Error("Backup directory must be private and root-owned.");
  }

  const [state, latestLocalBackupId] = await Promise.all([
    readOffsiteStatus(resolvedDirectory),
    findLatestVerifiedLocalBackupId(resolvedDirectory)
  ]);

  const latestOffsiteBackupId = state && state.latestVerifiedBackupId ? state.latestVerifiedBackupId : null;
  const lastSuccessAt = state && state.lastSuccessAt ? state.lastSuccessAt : null;
  const ciphertextRetrievalVerified = Boolean(state && state.ciphertextRetrievalVerified === true && latestOffsiteBackupId);
  const lastAttemptAt = state && state.lastAttemptAt ? state.lastAttemptAt : null;
  const lastAttemptStatus = state && state.lastAttemptStatus ? state.lastAttemptStatus : "never";
  const failedBackupId = state && state.failedBackupId ? state.failedBackupId : null;
  const partialUploadDetected = Boolean(state && state.partialUploadDetected);
  const errorCategory = state && state.errorCategory
    ? state.errorCategory
    : (!state ? "offsite_never_run" : null);

  let ageSeconds = null;
  if (lastSuccessAt) {
    const parsedSuccess = Date.parse(lastSuccessAt);
    if (!Number.isNaN(parsedSuccess)) {
      ageSeconds = Math.max(0, Math.floor((now - parsedSuccess) / 1000));
    }
  } else if (latestOffsiteBackupId) {
    const parsedIdDate = parseBackupDate(latestOffsiteBackupId);
    if (parsedIdDate) {
      ageSeconds = Math.max(0, Math.floor((now - parsedIdDate.getTime()) / 1000));
    }
  }

  const latestLocalCoveredByOffsite = Boolean(
    latestLocalBackupId &&
    latestOffsiteBackupId &&
    latestLocalBackupId === latestOffsiteBackupId &&
    ciphertextRetrievalVerified
  );

  const isCritical = !latestOffsiteBackupId ||
    !ciphertextRetrievalVerified ||
    ageSeconds === null ||
    ageSeconds > maxAgeSeconds ||
    partialUploadDetected ||
    lastAttemptStatus === "failed" ||
    lastAttemptStatus === "partial" ||
    Boolean(errorCategory);

  const isWarning = !isCritical && Boolean(latestLocalBackupId && !latestLocalCoveredByOffsite);
  const status = isCritical ? "critical" : (isWarning ? "warning" : "ok");

  return {
    status,
    checkedAt: new Date(now).toISOString(),
    latestOffsiteBackupId,
    lastSuccessAt,
    ageSeconds,
    maxAgeSeconds,
    ciphertextRetrievalVerified,
    lastAttemptAt,
    lastAttemptStatus,
    failedBackupId,
    partialUploadDetected,
    latestLocalBackupId,
    latestLocalCoveredByOffsite,
    errorCategory
  };
}

if (require.main === module) {
  getOffsiteBackupStatus().then((status) => {
    process.stdout.write(`${JSON.stringify(status)}\n`);
  }).catch((error) => {
    process.stdout.write(`${JSON.stringify({
      status: "error",
      checkedAt: new Date().toISOString(),
      errorCategory: "status_probe_error",
      message: error.message
    })}\n`);
    process.exitCode = 2;
  });
}

module.exports = {
  DEFAULT_OFFSITE_MAX_AGE_SECONDS,
  getOffsiteBackupStatus
};
