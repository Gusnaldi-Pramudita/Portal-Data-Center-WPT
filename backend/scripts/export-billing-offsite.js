#!/usr/bin/env node
const fsp = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { setTimeout: delay } = require("node:timers/promises");
const { sha256File } = require("./backup-utils");
const {
  OffsiteExportError,
  resolveOffsiteConfig,
  runCapture,
  withRetry
} = require("./export-offsite-backup");
const { verifyBillingManifest } = require("./restore-billing-smoke");

const DEFAULT_COMMAND_TIMEOUT_MS = 15 * 60 * 1000;
const DEFAULT_LIST_TIMEOUT_MS = 60 * 1000;

function log(level, event, details = {}) {
  process.stdout.write(`${JSON.stringify({ timestamp: new Date().toISOString(), level, event, ...details })}\n`);
}

function validateRemoteTarget(remote, label) {
  const trimmed = String(remote || "").trim();
  if (/--no-check-cert(ificate)?/i.test(trimmed)) {
    throw new OffsiteExportError("config_invalid", `${label} must never disable TLS certificate verification.`);
  }
  const [remoteName, remotePath, ...extra] = trimmed.split(":");
  const segments = (remotePath || "").replace(/\/+$/, "").split("/");
  if (extra.length || !/^[A-Za-z0-9_-]+$/.test(remoteName || "") ||
    !/^[A-Za-z0-9._/-]+$/.test(remotePath || "") ||
    segments.some((segment) => !segment || segment === "." || segment === "..")) {
    throw new OffsiteExportError("config_invalid", `${label} must be a valid rclone remote and safe path.`);
  }
  return trimmed.replace(/\/+$/, "");
}

async function uploadAndVerifyTarget({
  targetRemote,
  backupId,
  encryptedFiles,
  verificationDir,
  runCommand,
  retryOptions,
  commandTimeoutMs,
  listTimeoutMs
}) {
  const remoteRoot = `${targetRemote}/${backupId}`;
  const dirs = await withRetry(
    () => runCommand("rclone", ["lsf", "--dirs-only", targetRemote], { timeoutMs: listTimeoutMs }),
    retryOptions
  );
  if (dirs.split(/\r?\n/).some((entry) => entry.replace(/\/$/, "") === backupId)) {
    throw new OffsiteExportError(
      "remote_already_exists",
      `Billing offsite destination ${remoteRoot} already exists; refusing to overwrite.`
    );
  }

  for (const entry of encryptedFiles) {
    const remotePath = `${remoteRoot}/${entry.name}`;
    await withRetry(
      () => runCommand("rclone", ["copyto", "--immutable", entry.path, remotePath], { timeoutMs: commandTimeoutMs }),
      retryOptions
    );
    const downloadedPath = path.join(verificationDir, `${backupId}-${entry.name}`);
    await withRetry(
      () => runCommand("rclone", ["copyto", remotePath, downloadedPath], { timeoutMs: commandTimeoutMs }),
      retryOptions
    );
    if (await sha256File(entry.path) !== await sha256File(downloadedPath)) {
      throw new OffsiteExportError("checksum_mismatch", `Downloaded ciphertext checksum mismatch for ${remotePath}.`);
    }
  }

  return remoteRoot;
}

async function exportBillingOffsite({
  manifestPath,
  env = process.env,
  runCommand = runCapture,
  sleep = delay
} = {}) {
  if (!manifestPath) {
    throw new OffsiteExportError("config_invalid", "A verified billing backup manifest is required.");
  }
  if (env.WPTECH_AGE_IDENTITY_FILE) {
    throw new OffsiteExportError("config_invalid", "WPTECH_AGE_IDENTITY_FILE must not be configured on the staging host.");
  }

  const { recipient, remote } = await resolveOffsiteConfig({
    ...env,
    WPTECH_OFFSITE_REMOTE: env.WPTECH_BILLING_OFFSITE_REMOTE || env.WPTECH_OFFSITE_REMOTE || "wptech-gdrive:WPTech-Backups/staging-billing"
  });
  const gdriveRemote = validateRemoteTarget(remote, "WPTECH_BILLING_OFFSITE_REMOTE");
  const nextcloudEnabled = String(env.WPTECH_NEXTCLOUD_OFFSITE_ENABLED || "false").toLowerCase() === "true";
  const nextcloudRemote = nextcloudEnabled
    ? validateRemoteTarget(env.WPTECH_NEXTCLOUD_OFFSITE_REMOTE || "wptech-cloud:WPTech-Portal/Backups/staging-billing", "WPTECH_NEXTCLOUD_OFFSITE_REMOTE")
    : null;

  const backup = await verifyBillingManifest(manifestPath);
  const files = [
    ...backup.entries,
    { name: path.basename(manifestPath), path: path.resolve(manifestPath) }
  ];

  const commandTimeoutMs = Number(env.WPTECH_OFFSITE_COMMAND_TIMEOUT_MS || DEFAULT_COMMAND_TIMEOUT_MS);
  const listTimeoutMs = Number(env.WPTECH_OFFSITE_LIST_TIMEOUT_MS || DEFAULT_LIST_TIMEOUT_MS);
  const retryOptions = {
    maxAttempts: Number(env.WPTECH_OFFSITE_MAX_RETRIES || 3),
    baseDelayMs: Number(env.WPTECH_OFFSITE_RETRY_DELAY_MS || 2000),
    sleep
  };

  const verificationDir = path.join(backup.directory, `.billing-offsite-verify-${randomUUID()}`);
  const createdEncryptedPaths = [];
  let verificationDirCreated = false;
  let uploadCompleted = false;

  try {
    process.umask(0o077);
    await fsp.mkdir(verificationDir, { mode: 0o700 });
    verificationDirCreated = true;

    const encrypted = [];
    for (const entry of files) {
      const encryptedPath = `${entry.path}.age`;
      try {
        await fsp.lstat(encryptedPath);
        throw new OffsiteExportError("encrypted_output_exists", "Encrypted billing artifact already exists.");
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
      await runCommand("age", ["--recipient", recipient, "--output", encryptedPath, entry.path], {
        timeoutMs: commandTimeoutMs
      });
      createdEncryptedPaths.push(encryptedPath);
      encrypted.push({ name: path.basename(encryptedPath), path: encryptedPath });
    }

    const destinations = [];
    destinations.push(await uploadAndVerifyTarget({
      targetRemote: gdriveRemote,
      backupId: backup.id,
      encryptedFiles: encrypted,
      verificationDir,
      runCommand,
      retryOptions,
      commandTimeoutMs,
      listTimeoutMs
    }));

    if (nextcloudRemote) {
      destinations.push(await uploadAndVerifyTarget({
        targetRemote: nextcloudRemote,
        backupId: backup.id,
        encryptedFiles: encrypted,
        verificationDir,
        runCommand,
        retryOptions,
        commandTimeoutMs,
        listTimeoutMs
      }));
    }

    uploadCompleted = true;
    log("info", "billing_offsite_ciphertext_verified", {
      backupId: backup.id,
      destinations,
      nextcloudEnabled
    });
    return { backupId: backup.id, destinations, nextcloudEnabled };
  } catch (error) {
    if (!uploadCompleted) {
      for (const p of createdEncryptedPaths) {
        await fsp.unlink(p).catch(() => {});
      }
    }
    log("error", "billing_offsite_export_failed", {
      backupId: backup.id,
      category: error instanceof OffsiteExportError ? error.category : "offsite_export_failed",
      message: error.message
    });
    throw error;
  } finally {
    if (verificationDirCreated) {
      await fsp.rm(verificationDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== "--manifest") {
    log("error", "billing_offsite_export_failed", { message: "Usage: node export-billing-offsite.js --manifest <manifest>" });
    process.exitCode = 1;
  } else {
    exportBillingOffsite({ manifestPath: path.resolve(args[1]) }).catch(() => {
      process.exitCode = 1;
    });
  }
}

module.exports = {
  exportBillingOffsite,
  validateRemoteTarget
};
