#!/usr/bin/env node
const fsp = require("node:fs/promises");
const path = require("node:path");
const {
  parseBackupDate,
  verifySafeTarArchive,
  verifyBackupSet
} = require("./backup-utils");

async function getBackupStatus({
  directory = process.env.WPTECH_BACKUP_DIR || "/var/backups/wptech/staging",
  maxAgeSeconds = Number(process.env.WPTECH_BACKUP_MAX_AGE_SECONDS || 26 * 60 * 60),
  minFreeBytes = Number(process.env.WPTECH_MIN_FREE_BYTES || 1024 * 1024 * 1024),
  now = Date.now()
} = {}) {
  if (!Number.isSafeInteger(maxAgeSeconds) || maxAgeSeconds < 1 ||
    !Number.isSafeInteger(minFreeBytes) || minFreeBytes < 0) {
    throw new Error("Backup monitoring thresholds are invalid.");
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
  const names = await fsp.readdir(resolvedDirectory);
  const backupIds = new Set();
  for (const name of names) {
    const match = name.match(/^(wptech-staging-\d{8}T\d{6}\.\d{3}Z)-manifest\.sha256$/);
    if (match) backupIds.add(match[1]);
  }

  const sortedIds = [...backupIds].sort().reverse();
  let latest;
  let unverifiedCandidateCount = 0;
  for (const backupId of sortedIds) {
    try {
      const backup = await verifyBackupSet(path.join(resolvedDirectory, `${backupId}-manifest.sha256`));
      const archive = backup.entries.find((entry) => entry.name.endsWith("-data.tar.gz"));
      await verifySafeTarArchive(archive.path);
      latest = { id: backupId, date: parseBackupDate(backupId) };
      if (latest.date) break;
      latest = undefined;
    } catch {
      unverifiedCandidateCount += 1;
    }
  }

  const filesystem = await fsp.statfs(resolvedDirectory);
  const freeBytes = filesystem.bavail * filesystem.bsize;
  const ageSeconds = latest ? Math.max(0, Math.floor((now - latest.date.getTime()) / 1000)) : null;
  const status = !latest || ageSeconds > maxAgeSeconds || freeBytes < minFreeBytes
    ? "critical"
    : unverifiedCandidateCount > 0 ? "warning" : "ok";
  return {
    status,
    checkedAt: new Date(now).toISOString(),
    latestBackupId: latest ? latest.id : null,
    ageSeconds,
    maxAgeSeconds,
    latestBackupVerified: Boolean(latest),
    newerUnverifiedCandidateCount: unverifiedCandidateCount,
    freeBytes,
    minFreeBytes
  };
}

if (require.main === module) {
  getBackupStatus().then((status) => {
    process.stdout.write(`${JSON.stringify(status)}\n`);
    if (status.status !== "ok") process.exitCode = 1;
  }).catch((error) => {
    process.stdout.write(`${JSON.stringify({
      status: "error",
      checkedAt: new Date().toISOString(),
      message: error.message
    })}\n`);
    process.exitCode = 2;
  });
}

module.exports = { getBackupStatus };
