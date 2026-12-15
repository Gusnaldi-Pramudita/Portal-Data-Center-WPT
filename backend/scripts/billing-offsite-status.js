#!/usr/bin/env node
const fsp = require("node:fs/promises");
const path = require("node:path");
const { parseBackupDate } = require("./backup-utils");
const { readOffsiteStatus } = require("./export-offsite-backup");
const { verifyBillingManifest } = require("./restore-billing-smoke");

const DEFAULT_OFFSITE_MAX_AGE_SECONDS = 28 * 60 * 60;

async function findLatestVerifiedBillingBackupId(directory) {
  const names = await fsp.readdir(directory);
  const ids = new Set();
  for (const name of names) {
    const match = name.match(/^(wptech-billing-staging-\d{8}T\d{6}\.\d{3}Z)-manifest\.sha256$/);
    if (match) ids.add(match[1]);
  }
  const sorted = [...ids].sort().reverse();
  for (const id of sorted) {
    try {
      await verifyBillingManifest(path.join(directory, `${id}-manifest.sha256`));
      return id;
    } catch {
      // Continue searching
    }
  }
  return null;
}

async function getBillingOffsiteStatus({
  directory = process.env.WPTECH_BILLING_BACKUP_DIR || "/var/backups/wptech/staging-billing",
  maxAgeSeconds = Number(process.env.WPTECH_OFFSITE_MAX_AGE_SECONDS || DEFAULT_OFFSITE_MAX_AGE_SECONDS),
  now = Date.now()
} = {}) {
  if (!Number.isSafeInteger(maxAgeSeconds) || maxAgeSeconds < 1) {
    throw new Error("WPTECH_OFFSITE_MAX_AGE_SECONDS is invalid.");
  }

  const resolvedDirectory = path.resolve(directory);
  const directoryStat = await fsp.lstat(resolvedDirectory);
  if (!directoryStat.isDirectory() || directoryStat.isSymbolicLink()) {
    throw new Error("Billing backup directory must be a real directory.");
  }
  if (process.platform !== "win32" &&
    ((directoryStat.mode & 0o077) !== 0 ||
      (process.platform === "linux" && (directoryStat.uid !== 0 || directoryStat.gid !== 0)))) {
    throw new Error("Billing backup directory must be private and root-owned.");
  }

  const [state, latestLocalBillingBackupId] = await Promise.all([
    readOffsiteStatus(resolvedDirectory),
    findLatestVerifiedBillingBackupId(resolvedDirectory)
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
    const parsed = Date.parse(lastSuccessAt);
    if (!Number.isNaN(parsed)) {
      ageSeconds = Math.max(0, Math.floor((now - parsed) / 1000));
    }
  } else if (latestOffsiteBackupId) {
    const normalized = latestOffsiteBackupId.replace("wptech-billing-staging-", "wptech-staging-");
    const parsedIdDate = parseBackupDate(normalized);
    if (parsedIdDate) {
      ageSeconds = Math.max(0, Math.floor((now - parsedIdDate.getTime()) / 1000));
    }
  }

  const latestLocalCoveredByOffsite = Boolean(
    latestLocalBillingBackupId &&
    latestOffsiteBackupId &&
    latestLocalBillingBackupId === latestOffsiteBackupId &&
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

  const isWarning = !isCritical && Boolean(latestLocalBillingBackupId && !latestLocalCoveredByOffsite);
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
    latestLocalBillingBackupId,
    latestLocalCoveredByOffsite,
    errorCategory
  };
}

if (require.main === module) {
  getBillingOffsiteStatus().then((status) => {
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

module.exports = { getBillingOffsiteStatus };
