#!/usr/bin/env node
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { setTimeout: delay } = require("node:timers/promises");
const {
  parseBackupDate,
  sha256File,
  verifyBackupSet,
  verifySafeTarArchive
} = require("./backup-utils");
const {
  OffsiteExportError,
  buildUpdatedStatus,
  getOffsiteFiles,
  readOffsiteStatus,
  resolveOffsiteConfig,
  runCapture,
  withRetry,
  writeOffsiteStatus
} = require("./export-offsite-backup");
const {
  acquireOffsiteLock,
  ensurePrivateDirectory
} = require("./backup-offsite-staging");

const DEFAULT_COMMAND_TIMEOUT_MS = 15 * 60 * 1000;
const DEFAULT_LIST_TIMEOUT_MS = 60 * 1000;

function log(level, event, details = {}) {
  process.stdout.write(`${JSON.stringify({ timestamp: new Date().toISOString(), level, event, ...details })}\n`);
}

function parseArgs(args) {
  const parsed = {};
  for (let index = 0; index < args.length; index += 2) {
    const option = args[index];
    if (!["--manifest", "--checksum-file"].includes(option) || typeof args[index + 1] !== "string" || parsed[option]) {
      throw new OffsiteExportError(
        "config_invalid",
        "Usage: node adopt-offsite-backup.js --manifest <backup-manifest> --checksum-file <ciphertext-sha256-file>"
      );
    }
    parsed[option] = args[index + 1];
  }
  if (!parsed["--manifest"] || !parsed["--checksum-file"]) {
    throw new OffsiteExportError(
      "adoption_evidence_required",
      "Both --manifest and --checksum-file (trusted ciphertext SHA-256 evidence) are required to adopt an existing remote snapshot."
    );
  }
  return {
    manifestPath: parsed["--manifest"],
    checksumFilePath: parsed["--checksum-file"]
  };
}

async function readTrustedCiphertextChecksums(checksumFilePath, expectedFilenames) {
  const resolved = path.resolve(checksumFilePath);
  const noFollow = fs.constants.O_NOFOLLOW || 0;
  let handle;
  try {
    handle = await fsp.open(resolved, fs.constants.O_RDONLY | noFollow);
  } catch (error) {
    if (error.code === "EACCES" || error.code === "EPERM") {
      throw new OffsiteExportError("permission_denied", "Trusted ciphertext checksum file is not readable.");
    }
    throw new OffsiteExportError("adoption_evidence_required", "Trusted ciphertext checksum file is missing or cannot be opened.");
  }

  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size === 0 || stat.size > 4096) {
      throw new OffsiteExportError("config_invalid", "Trusted ciphertext checksum file must be a non-empty regular file no larger than 4 KiB.");
    }
    if (process.platform !== "win32") {
      if ((stat.mode & 0o022) !== 0) {
        throw new OffsiteExportError("permission_denied", "Trusted ciphertext checksum file must not be group- or world-writable.");
      }
      if (process.platform === "linux" && (stat.uid !== 0 || stat.gid !== 0)) {
        throw new OffsiteExportError("permission_denied", "Trusted ciphertext checksum file must be owned by root:root.");
      }
    }

    const content = await handle.readFile("utf8");
    const lines = content.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (lines.length !== expectedFilenames.length) {
      throw new OffsiteExportError(
        "adoption_evidence_invalid",
        `Trusted ciphertext checksum file must contain exactly ${expectedFilenames.length} entries.`
      );
    }

    const expectedSet = new Set(expectedFilenames);
    const checksums = new Map();
    for (const line of lines) {
      const match = line.match(/^([a-f0-9]{64})\s+([A-Za-z0-9._-]+)$/);
      if (!match) {
        throw new OffsiteExportError("adoption_evidence_invalid", "Trusted ciphertext checksum file contains a malformed entry.");
      }
      const [, sha256, filename] = match;
      if (!expectedSet.has(filename) || checksums.has(filename)) {
        throw new OffsiteExportError("adoption_evidence_invalid", "Trusted ciphertext checksum file contains an unexpected or duplicate filename.");
      }
      checksums.set(filename, sha256);
    }

    if (expectedFilenames.some((name) => !checksums.has(name))) {
      throw new OffsiteExportError("adoption_evidence_invalid", "Trusted ciphertext checksum file is missing an expected artifact.");
    }
    return checksums;
  } finally {
    await handle.close();
  }
}

function validateRemoteListing(rawListing, expectedFilenames) {
  const entries = String(rawListing || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (entries.length === 0) {
    throw new OffsiteExportError("remote_partial_upload", "Remote backup directory exists but is empty.");
  }

  const expectedSet = new Set(expectedFilenames);
  const seen = new Set();

  for (const entry of entries) {
    if (entry.endsWith("/") || entry.includes("/")) {
      throw new OffsiteExportError("remote_invalid_structure", "Remote backup directory contains unexpected subdirectories or nested paths.");
    }
    if (seen.has(entry)) {
      throw new OffsiteExportError("remote_invalid_structure", "Remote backup directory contains duplicate filenames.");
    }
    if (!expectedSet.has(entry)) {
      throw new OffsiteExportError("remote_invalid_structure", "Remote backup directory contains unexpected extra files.");
    }
    seen.add(entry);
  }

  const missing = expectedFilenames.filter((name) => !seen.has(name));
  if (missing.length > 0) {
    throw new OffsiteExportError(
      "remote_partial_upload",
      `Remote backup directory is incomplete (missing ${missing.length} of ${expectedFilenames.length} artifacts).`
    );
  }
}

async function adoptExistingOffsiteBackup({
  manifestPath,
  checksumFilePath,
  env = process.env,
  runCommand = runCapture,
  sleep = delay
} = {}) {
  if (!manifestPath || !checksumFilePath) {
    throw new OffsiteExportError(
      "adoption_evidence_required",
      "Both manifestPath and checksumFilePath are required for offsite snapshot adoption."
    );
  }
  if (env.WPTECH_AGE_IDENTITY_FILE) {
    throw new OffsiteExportError(
      "config_invalid",
      "WPTECH_AGE_IDENTITY_FILE must not be configured on the staging backup host."
    );
  }

  const { remote } = await resolveOffsiteConfig(env);
  const resolvedManifestPath = path.resolve(manifestPath);
  const backup = await verifyBackupSet(resolvedManifestPath);
  if (!parseBackupDate(backup.id)) {
    throw new OffsiteExportError("config_invalid", "Backup ID is invalid.");
  }
  await verifySafeTarArchive(backup.entries.find((entry) => entry.name.endsWith("-data.tar.gz")).path);

  const backupDir = await ensurePrivateDirectory(backup.directory);
  const expectedFiles = getOffsiteFiles(backup).map((entry) => `${path.basename(entry.path)}.age`);
  const trustedChecksums = await readTrustedCiphertextChecksums(checksumFilePath, expectedFiles);

  const commandTimeoutMs = Number(env.WPTECH_OFFSITE_COMMAND_TIMEOUT_MS || DEFAULT_COMMAND_TIMEOUT_MS);
  const listTimeoutMs = Number(env.WPTECH_OFFSITE_LIST_TIMEOUT_MS || DEFAULT_LIST_TIMEOUT_MS);
  const maxRetries = Number(env.WPTECH_OFFSITE_MAX_RETRIES || 3);
  const retryBaseDelayMs = Number(env.WPTECH_OFFSITE_RETRY_DELAY_MS || 2000);
  const retryOptions = { maxAttempts: maxRetries, baseDelayMs: retryBaseDelayMs, sleep };

  const remoteRoot = `${remote}/${backup.id}`;
  const verificationDir = path.join(backupDir, `.offsite-adopt-${randomUUID()}`);
  let verificationDirCreated = false;
  let operationError;

  const releaseLock = await acquireOffsiteLock(backupDir);
  try {
    process.umask(0o077);
    const directories = await withRetry(
      () => runCommand("rclone", ["lsf", "--dirs-only", remote], { timeoutMs: listTimeoutMs }),
      retryOptions
    );
    const dirExists = directories.split(/\r?\n/).some((entry) => entry.replace(/\/$/, "") === backup.id);
    if (!dirExists) {
      throw new OffsiteExportError(
        "remote_snapshot_not_found",
        `Remote backup directory ${remoteRoot} does not exist; run normal offsite export instead.`
      );
    }

    const listing = await withRetry(
      () => runCommand("rclone", ["lsf", remoteRoot], { timeoutMs: listTimeoutMs }),
      retryOptions
    );
    validateRemoteListing(listing, expectedFiles);

    await fsp.mkdir(verificationDir, { mode: 0o700 });
    verificationDirCreated = true;

    const verifiedChecksums = {};
    for (const filename of expectedFiles) {
      const remotePath = `${remoteRoot}/${filename}`;
      const downloadedPath = path.join(verificationDir, filename);
      try {
        await withRetry(
          () => runCommand("rclone", ["copyto", remotePath, downloadedPath], { timeoutMs: commandTimeoutMs }),
          retryOptions
        );
      } catch (error) {
        if (error instanceof OffsiteExportError && error.category === "rclone_command_failed") {
          throw new OffsiteExportError("rclone_download_failed", error.message, { cause: error });
        }
        throw error;
      }

      const actualHash = await sha256File(downloadedPath);
      const expectedHash = trustedChecksums.get(filename);
      if (actualHash !== expectedHash) {
        throw new OffsiteExportError(
          "checksum_mismatch",
          `Downloaded remote ciphertext ${filename} does not match the trusted SHA-256 checksum.`
        );
      }
      verifiedChecksums[filename] = actualHash;
    }

    const existingStatus = await readOffsiteStatus(backupDir).catch(() => null);
    const backupDate = parseBackupDate(backup.id);
    const nowIso = new Date().toISOString();
    const shouldPromoteLatest = !existingStatus ||
      !existingStatus.latestVerifiedBackupId ||
      backup.id >= existingStatus.latestVerifiedBackupId;

    const nextStatus = buildUpdatedStatus(existingStatus, {
      latestVerifiedBackupId: shouldPromoteLatest ? backup.id : existingStatus.latestVerifiedBackupId,
      lastSuccessAt: shouldPromoteLatest ? backupDate.toISOString() : existingStatus.lastSuccessAt,
      lastAttemptAt: nowIso,
      lastAttemptStatus: "success",
      destination: shouldPromoteLatest ? remoteRoot : existingStatus.destination,
      ciphertextRetrievalVerified: true,
      failedBackupId: shouldPromoteLatest || existingStatus.failedBackupId === backup.id ? null : existingStatus.failedBackupId,
      partialUploadDetected: shouldPromoteLatest ? false : existingStatus.partialUploadDetected,
      errorCategory: shouldPromoteLatest || existingStatus.failedBackupId === backup.id ? null : existingStatus.errorCategory,
      verifiedEntry: {
        backupId: backup.id,
        record: {
          verifiedAt: nowIso,
          destination: remoteRoot,
          ciphertextRetrievalVerified: true,
          adopted: true,
          files: verifiedChecksums
        }
      }
    });

    await writeOffsiteStatus(backupDir, nextStatus);
    log("info", "offsite_snapshot_adopted", {
      backupId: backup.id,
      destination: remoteRoot,
      verifiedFileCount: expectedFiles.length
    });
    return {
      backupId: backup.id,
      destination: remoteRoot,
      adopted: true,
      verifiedFiles: expectedFiles
    };
  } catch (error) {
    operationError = error;
    const category = error instanceof OffsiteExportError ? error.category : "offsite_adoption_failed";
    log("error", "offsite_adoption_failed", {
      backupId: backup.id,
      category,
      message: error.message
    });
    throw error;
  } finally {
    if (verificationDirCreated) {
      try {
        await fsp.rm(verificationDir, { recursive: true, force: true });
      } catch (cleanupError) {
        log("error", "offsite_adoption_cleanup_failed", { backupId: backup.id, message: cleanupError.message });
        if (!operationError) {
          throw new OffsiteExportError("cleanup_failed", "Adoption verification completed, but temporary directory cleanup failed.");
        }
      }
    }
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
  const { manifestPath, checksumFilePath } = parseArgs(process.argv.slice(2));
  await adoptExistingOffsiteBackup({
    manifestPath: path.resolve(manifestPath),
    checksumFilePath: path.resolve(checksumFilePath)
  });
}

if (require.main === module) {
  main().catch((error) => {
    log("error", "offsite_adoption_failed", {
      stage: "startup",
      category: error instanceof OffsiteExportError ? error.category : "offsite_adoption_failed",
      message: error.message
    });
    process.exitCode = 1;
  });
}

module.exports = {
  adoptExistingOffsiteBackup,
  parseArgs,
  readTrustedCiphertextChecksums,
  validateRemoteListing
};
