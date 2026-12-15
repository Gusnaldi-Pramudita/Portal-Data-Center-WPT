#!/usr/bin/env node
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { setTimeout: delay } = require("node:timers/promises");
const {
  sha256File,
  verifySafeTarArchive,
  verifyBackupSet
} = require("./backup-utils");

const OFFSITE_STATUS_FILENAME = ".offsite-status.json";
const DEFAULT_COMMAND_TIMEOUT_MS = 15 * 60 * 1000;
const DEFAULT_LIST_TIMEOUT_MS = 60 * 1000;
const MAX_CAPTURE_STDERR_BYTES = 8192;
const MAX_VERIFIED_HISTORY = 60;
const RETRYABLE_CATEGORIES = new Set([
  "remote_connection_failed",
  "command_timeout",
  "rclone_download_failed"
]);

class OffsiteExportError extends Error {
  constructor(category, message, { cause } = {}) {
    super(message);
    this.name = "OffsiteExportError";
    this.category = category;
    this.code = category.toUpperCase();
    if (cause) this.cause = cause;
  }
}

function log(level, event, details = {}) {
  process.stdout.write(`${JSON.stringify({ timestamp: new Date().toISOString(), level, event, ...details })}\n`);
}

function classifyCommandError(command, stderr = "", args = []) {
  const text = String(stderr || "").toLowerCase();
  if (/(x509:|certificate signed by unknown authority|certificate has expired|tls: failed to verify certificate|certificate verify failed)/i.test(text)) {
    return "tls_certificate_error";
  }
  if (/(invalid_grant|token has been expired|token expired|expired or revoked|couldn't fetch token|unauthorized_client|401 unauthorized)/i.test(text)) {
    return "oauth_token_expired";
  }
  if (/(permission denied|access denied|403 forbidden|insufficient permissions|eacces|eperm)/i.test(text)) {
    return "permission_denied";
  }
  if (/(connection refused|no such host|dial tcp|i\/o timeout|tls handshake timeout|network is unreachable|connection reset|temporary failure in name resolution|rate limit|too many requests|429 |502 |503 |504 )/i.test(text)) {
    return "remote_connection_failed";
  }
  if (command === "age") {
    return args.includes("--decrypt") ? "age_decryption_failed" : "age_encryption_failed";
  }
  if (command === "rclone") {
    return "rclone_command_failed";
  }
  return "command_failed";
}

function validateOffsiteConfig(env = process.env) {
  const recipient = (env.WPTECH_AGE_RECIPIENT || "").trim();
  const remote = (env.WPTECH_OFFSITE_REMOTE || "").trim();
  if (/--no-check-cert(ificate)?/i.test(remote)) {
    throw new OffsiteExportError("config_invalid", "WPTECH_OFFSITE_REMOTE must never disable TLS certificate verification.");
  }
  if (/AGE-SECRET-KEY-/i.test(recipient)) {
    throw new OffsiteExportError("config_invalid", "WPTECH_AGE_RECIPIENT must be a public recipient, never a private identity.");
  }
  if (!/^age1[0-9a-z]{20,}$/.test(recipient)) {
    throw new OffsiteExportError("config_invalid", "WPTECH_AGE_RECIPIENT must be an age public recipient.");
  }
  const [remoteName, remotePath, ...extra] = remote.split(":");
  const pathSegments = (remotePath || "").replace(/\/+$/, "").split("/");
  if (extra.length || !/^[A-Za-z0-9_-]+$/.test(remoteName || "") ||
    !/^[A-Za-z0-9._/-]+$/.test(remotePath || "") ||
    pathSegments.some((segment) => !segment || segment === "." || segment === "..")) {
    throw new OffsiteExportError("config_invalid", "WPTECH_OFFSITE_REMOTE must be a configured remote and safe destination path.");
  }
  const identityFile = env.WPTECH_AGE_IDENTITY_FILE ? path.resolve(env.WPTECH_AGE_IDENTITY_FILE) : undefined;
  return { recipient, remote: remote.replace(/\/+$/, ""), identityFile };
}

async function validateRecipientFile(recipientFilePath) {
  const resolved = path.resolve(recipientFilePath);
  const noFollow = fs.constants.O_NOFOLLOW || 0;
  let handle;
  try {
    handle = await fsp.open(resolved, fs.constants.O_RDONLY | noFollow);
  } catch (error) {
    if (error.code === "EACCES" || error.code === "EPERM") {
      throw new OffsiteExportError("permission_denied", "Age recipient file is not readable.");
    }
    throw new OffsiteExportError("config_missing", "Age recipient file is missing or cannot be opened.");
  }
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size === 0 || stat.size > 4096) {
      throw new OffsiteExportError("config_invalid", "Age recipient file must be a non-empty regular file no larger than 4 KiB.");
    }
    if (process.platform !== "win32") {
      if ((stat.mode & 0o022) !== 0) {
        throw new OffsiteExportError("permission_denied", "Age recipient file must not be group- or world-writable.");
      }
      if (process.platform === "linux" && (stat.uid !== 0 || stat.gid !== 0)) {
        throw new OffsiteExportError("permission_denied", "Age recipient file must be owned by root:root.");
      }
    }
    const content = await handle.readFile("utf8");
    if (/AGE-SECRET-KEY-/i.test(content)) {
      throw new OffsiteExportError("config_invalid", "Age recipient file must not contain a private identity.");
    }
    const line = content
      .split(/\r?\n/)
      .map((entry) => entry.trim())
      .find((entry) => entry && !entry.startsWith("#"));
    if (!line) {
      throw new OffsiteExportError("config_invalid", "Age recipient file does not contain a public recipient.");
    }
    return line;
  } finally {
    await handle.close();
  }
}

async function validateRcloneConfigFile(rcloneConfigPath) {
  const resolved = path.resolve(rcloneConfigPath);
  const noFollow = fs.constants.O_NOFOLLOW || 0;
  let handle;
  try {
    handle = await fsp.open(resolved, fs.constants.O_RDONLY | noFollow);
  } catch (error) {
    if (error.code === "EACCES" || error.code === "EPERM") {
      throw new OffsiteExportError("permission_denied", "rclone configuration file is not readable.");
    }
    throw new OffsiteExportError("config_missing", "rclone configuration file is missing or cannot be opened.");
  }
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size === 0 || stat.size > 1024 * 1024) {
      throw new OffsiteExportError("config_invalid", "rclone configuration must be a non-empty regular file no larger than 1 MiB.");
    }
    if (process.platform !== "win32") {
      if ((stat.mode & 0o077) !== 0) {
        throw new OffsiteExportError("permission_denied", "rclone configuration permissions must be 0600 or more restrictive.");
      }
      if (process.platform === "linux" && (stat.uid !== 0 || stat.gid !== 0)) {
        throw new OffsiteExportError("permission_denied", "rclone configuration must be owned by root:root.");
      }
    }
  } finally {
    await handle.close();
  }
}

async function resolveOffsiteConfig(env = process.env) {
  let effectiveEnv = env;
  if (!env.WPTECH_AGE_RECIPIENT && env.WPTECH_AGE_RECIPIENT_FILE) {
    const recipient = await validateRecipientFile(env.WPTECH_AGE_RECIPIENT_FILE);
    effectiveEnv = { ...env, WPTECH_AGE_RECIPIENT: recipient };
  }
  if (env.RCLONE_CONFIG) {
    await validateRcloneConfigFile(env.RCLONE_CONFIG);
  }
  return validateOffsiteConfig(effectiveEnv);
}

function getOffsiteFiles(backup) {
  return [
    ...backup.entries,
    {
      name: `${backup.id}-manifest.sha256`,
      path: path.join(backup.directory, `${backup.id}-manifest.sha256`)
    }
  ];
}

function runCapture(command, args, { timeoutMs = DEFAULT_COMMAND_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    const output = [];
    const stderrChunks = [];
    let length = 0;
    let stderrBytes = 0;
    let timedOut = false;
    let timeout;
    const clearTimeoutHandle = () => {
      if (timeout) clearTimeout(timeout);
    };

    child.stdout.on("data", (chunk) => {
      length += chunk.length;
      if (length <= 1024 * 1024) output.push(chunk);
      else child.kill();
    });
    child.stderr.on("data", (chunk) => {
      const remaining = MAX_CAPTURE_STDERR_BYTES - stderrBytes;
      if (remaining > 0) {
        const slice = chunk.subarray(0, remaining);
        stderrChunks.push(slice);
        stderrBytes += slice.length;
      }
    });
    child.once("error", () => {
      clearTimeoutHandle();
      if (timedOut) {
        reject(new OffsiteExportError("command_timeout", `${command} timed out.`));
      } else {
        reject(new OffsiteExportError("command_unavailable", `${command} is unavailable.`));
      }
    });
    child.once("close", (code) => {
      clearTimeoutHandle();
      if (timedOut) {
        reject(new OffsiteExportError("command_timeout", `${command} timed out.`));
        return;
      }
      if (code !== 0) {
        const stderrText = Buffer.concat(stderrChunks).toString("utf8");
        const category = classifyCommandError(command, stderrText, args);
        reject(new OffsiteExportError(category, `${command} exited with code ${code} (${category}).`));
        return;
      }
      resolve(Buffer.concat(output).toString("utf8").trim());
    });

    if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
      timeout = setTimeout(() => {
        timedOut = true;
        child.kill();
      }, timeoutMs);
    }
  });
}

async function withRetry(operation, {
  maxAttempts = 3,
  baseDelayMs = 2000,
  sleep = delay,
  shouldRetry = (error) => Boolean(error && RETRYABLE_CATEGORIES.has(error.category))
} = {}) {
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await operation(attempt);
    } catch (error) {
      lastError = error;
      if (attempt >= maxAttempts || !shouldRetry(error)) {
        throw error;
      }
      const waitMs = baseDelayMs * Math.pow(2, attempt - 1);
      await sleep(waitMs);
    }
  }
  throw lastError;
}

async function validateIdentityFile(identityFile) {
  const noFollow = fs.constants.O_NOFOLLOW || 0;
  const identity = await fsp.open(identityFile, fs.constants.O_RDONLY | noFollow);
  try {
    const stat = await identity.stat();
    if (!stat.isFile() || stat.size === 0 || stat.size > 65536) {
      throw new OffsiteExportError("config_invalid", "Age identity must be a non-empty regular file no larger than 64 KiB.");
    }
    if (process.platform !== "win32") {
      if ((stat.mode & 0o077) !== 0) {
        throw new OffsiteExportError("permission_denied", "Age identity permissions must be 0600 or more restrictive.");
      }
      if (process.platform === "linux" && (stat.uid !== 0 || stat.gid !== 0)) {
        throw new OffsiteExportError("permission_denied", "Age identity must be owned by root:root.");
      }
    }
  } finally {
    await identity.close();
  }
}

async function encryptFile(sourcePath, encryptedPath, recipient, runCommand, timeoutMs) {
  try {
    await fsp.lstat(encryptedPath);
    throw new OffsiteExportError("encrypted_output_exists", "Encrypted backup output already exists; refusing to overwrite it.");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  await runCommand("age", ["--recipient", recipient, "--output", encryptedPath, sourcePath], { timeoutMs });
  const stat = await fsp.lstat(encryptedPath);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size === 0) {
    throw new OffsiteExportError("age_encryption_failed", "age did not produce a valid encrypted file.");
  }
}

async function readOffsiteStatus(directory) {
  const statusPath = path.join(directory, OFFSITE_STATUS_FILENAME);
  try {
    const stat = await fsp.lstat(statusPath);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 256 * 1024) {
      throw new OffsiteExportError("invalid_offsite_state", "Offsite status file is not a valid regular file.");
    }
    const content = await fsp.readFile(statusPath, "utf8");
    const parsed = JSON.parse(content);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new OffsiteExportError("invalid_offsite_state", "Offsite status file is malformed.");
    }
    return parsed;
  } catch (error) {
    if (error.code === "ENOENT") return null;
    if (error instanceof OffsiteExportError) throw error;
    throw new OffsiteExportError("invalid_offsite_state", "Offsite status file could not be read.");
  }
}

async function writeOffsiteStatus(directory, status) {
  const statusPath = path.join(directory, OFFSITE_STATUS_FILENAME);
  const tempPath = path.join(directory, `.offsite-status-${randomUUID()}.tmp`);
  const handle = await fsp.open(tempPath, "wx", 0o600);
  try {
    await handle.writeFile(`${JSON.stringify(status, null, 2)}\n`, "utf8");
    await handle.sync();
  } finally {
    await handle.close();
  }
  await fsp.rename(tempPath, statusPath);
}

function buildUpdatedStatus(existing, update) {
  const base = existing && typeof existing === "object" ? existing : { version: 1, verifiedBackups: {} };
  const verifiedBackups = { ...(base.verifiedBackups || {}) };
  if (update.verifiedEntry) {
    verifiedBackups[update.verifiedEntry.backupId] = update.verifiedEntry.record;
    const keys = Object.keys(verifiedBackups).sort();
    while (keys.length > MAX_VERIFIED_HISTORY) {
      const oldest = keys.shift();
      delete verifiedBackups[oldest];
    }
  }
  return {
    version: 1,
    latestVerifiedBackupId: update.latestVerifiedBackupId !== undefined ? update.latestVerifiedBackupId : (base.latestVerifiedBackupId || null),
    lastSuccessAt: update.lastSuccessAt !== undefined ? update.lastSuccessAt : (base.lastSuccessAt || null),
    lastAttemptAt: update.lastAttemptAt || new Date().toISOString(),
    lastAttemptStatus: update.lastAttemptStatus,
    destination: update.destination !== undefined ? update.destination : (base.destination || null),
    ciphertextRetrievalVerified: update.ciphertextRetrievalVerified !== undefined
      ? update.ciphertextRetrievalVerified
      : Boolean(base.ciphertextRetrievalVerified),
    failedBackupId: update.failedBackupId !== undefined ? update.failedBackupId : null,
    partialUploadDetected: Boolean(update.partialUploadDetected),
    errorCategory: update.errorCategory || null,
    verifiedBackups
  };
}

async function recordOffsiteFailureState(directory, { backupId = null, category = "offsite_export_failed", partialUpload = false } = {}) {
  try {
    const existing = await readOffsiteStatus(directory).catch(() => null);
    const next = buildUpdatedStatus(existing, {
      lastAttemptAt: new Date().toISOString(),
      lastAttemptStatus: partialUpload ? "partial" : "failed",
      failedBackupId: backupId,
      partialUploadDetected: partialUpload,
      errorCategory: category
    });
    await writeOffsiteStatus(directory, next);
  } catch {
    // Non-fatal: do not mask primary error if status persistence itself fails
  }
}

async function exportOffsiteBackup({
  manifestPath,
  env = process.env,
  runCommand = runCapture,
  sleep = delay
} = {}) {
  if (!manifestPath) throw new OffsiteExportError("config_invalid", "A verified backup manifest is required.");
  const { recipient, remote, identityFile } = await resolveOffsiteConfig(env);
  if (identityFile) await validateIdentityFile(identityFile);
  const commandTimeoutMs = Number(env.WPTECH_OFFSITE_COMMAND_TIMEOUT_MS || DEFAULT_COMMAND_TIMEOUT_MS);
  const listTimeoutMs = Number(env.WPTECH_OFFSITE_LIST_TIMEOUT_MS || DEFAULT_LIST_TIMEOUT_MS);
  const maxRetries = Number(env.WPTECH_OFFSITE_MAX_RETRIES || 3);
  const retryBaseDelayMs = Number(env.WPTECH_OFFSITE_RETRY_DELAY_MS || 2000);

  const backup = await verifyBackupSet(manifestPath);
  await verifySafeTarArchive(backup.entries.find((entry) => entry.name.endsWith("-data.tar.gz")).path);
  const files = getOffsiteFiles(backup);
  const expectedEncryptedNames = files.map((entry) => `${path.basename(entry.path)}.age`);
  const remoteRoot = `${remote}/${backup.id}`;
  const encrypted = [];
  const createdEncryptedPaths = [];
  const verificationDir = path.join(backup.directory, `.offsite-verify-${randomUUID()}`);
  let stage = "preflight";
  let verificationDirCreated = false;
  let operationError;
  let uploadCompleted = false;

  const retryOptions = { maxAttempts: maxRetries, baseDelayMs: retryBaseDelayMs, sleep };

  try {
    process.umask(0o077);
    const existingStatus = await readOffsiteStatus(backup.directory).catch(() => null);
    const directories = await withRetry(
      () => runCommand("rclone", ["lsf", "--dirs-only", remote], { timeoutMs: listTimeoutMs }),
      retryOptions
    );

    if (directories.split(/\r?\n/).some((entry) => entry.replace(/\/$/, "") === backup.id)) {
      const remoteFilesRaw = await withRetry(
        () => runCommand("rclone", ["lsf", "--files-only", remoteRoot], { timeoutMs: listTimeoutMs }),
        retryOptions
      );
      const remoteFiles = new Set(
        remoteFilesRaw.split(/\r?\n/).map((entry) => entry.trim()).filter(Boolean)
      );
      const missingRemoteFiles = expectedEncryptedNames.filter((name) => !remoteFiles.has(name));
      if (missingRemoteFiles.length > 0) {
        throw new OffsiteExportError(
          "remote_partial_upload",
          `Offsite destination ${remoteRoot} is partially uploaded (missing ${missingRemoteFiles.length} of ${expectedEncryptedNames.length} artifacts); manual operator inspection required.`
        );
      }

      const previouslyVerified = existingStatus &&
        existingStatus.verifiedBackups &&
        existingStatus.verifiedBackups[backup.id] &&
        existingStatus.verifiedBackups[backup.id].ciphertextRetrievalVerified === true;

      if (previouslyVerified) {
        const nowIso = new Date().toISOString();
        const updated = buildUpdatedStatus(existingStatus, {
          latestVerifiedBackupId: backup.id,
          lastSuccessAt: existingStatus.verifiedBackups[backup.id].verifiedAt || nowIso,
          lastAttemptAt: nowIso,
          lastAttemptStatus: "success",
          destination: remoteRoot,
          ciphertextRetrievalVerified: true,
          failedBackupId: null,
          partialUploadDetected: false,
          errorCategory: null
        });
        await writeOffsiteStatus(backup.directory, updated);
        log("info", "offsite_already_verified", {
          backupId: backup.id,
          destination: remoteRoot
        });
        return { backupId: backup.id, destination: remoteRoot, alreadyVerified: true };
      }

      throw new OffsiteExportError(
        "remote_already_exists",
        "Offsite backup destination already exists without a local verification record; refusing to overwrite it."
      );
    }

    await fsp.mkdir(verificationDir, { mode: 0o700 });
    verificationDirCreated = true;

    stage = "encryption";
    for (const entry of files) {
      const encryptedPath = `${entry.path}.age`;
      await encryptFile(entry.path, encryptedPath, recipient, runCommand, commandTimeoutMs);
      createdEncryptedPaths.push(encryptedPath);
      encrypted.push({ name: path.basename(encryptedPath), path: encryptedPath });
    }

    stage = "upload_and_retrieval_verification";
    const encryptedChecksums = {};
    for (const entry of encrypted) {
      const remotePath = `${remoteRoot}/${entry.name}`;
      try {
        await withRetry(
          () => runCommand("rclone", ["copyto", "--immutable", entry.path, remotePath], { timeoutMs: commandTimeoutMs }),
          retryOptions
        );
      } catch (error) {
        if (error instanceof OffsiteExportError && error.category === "rclone_command_failed") {
          throw new OffsiteExportError("rclone_upload_failed", error.message, { cause: error });
        }
        throw error;
      }

      const downloadedPath = path.join(verificationDir, entry.name);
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

      const localCipherHash = await sha256File(entry.path);
      const downloadedCipherHash = await sha256File(downloadedPath);
      if (localCipherHash !== downloadedCipherHash) {
        throw new OffsiteExportError("checksum_mismatch", "Downloaded encrypted backup checksum does not match.");
      }
      encryptedChecksums[entry.name] = localCipherHash;

      if (identityFile) {
        const decryptedPath = path.join(verificationDir, `${entry.name}.decrypted`);
        await runCommand("age", ["--decrypt", "--identity", identityFile, "--output", decryptedPath, downloadedPath], {
          timeoutMs: commandTimeoutMs
        });
        if (await sha256File(entry.path.replace(/\.age$/, "")) !== await sha256File(decryptedPath)) {
          throw new OffsiteExportError("checksum_mismatch", "Decrypted offsite backup checksum does not match the local artifact.");
        }
      }
    }

    uploadCompleted = true;
    const nowIso = new Date().toISOString();
    const updatedStatus = buildUpdatedStatus(existingStatus, {
      latestVerifiedBackupId: backup.id,
      lastSuccessAt: nowIso,
      lastAttemptAt: nowIso,
      lastAttemptStatus: "success",
      destination: remoteRoot,
      ciphertextRetrievalVerified: true,
      failedBackupId: null,
      partialUploadDetected: false,
      errorCategory: null,
      verifiedEntry: {
        backupId: backup.id,
        record: {
          verifiedAt: nowIso,
          destination: remoteRoot,
          ciphertextRetrievalVerified: true,
          files: encryptedChecksums
        }
      }
    });
    await writeOffsiteStatus(backup.directory, updatedStatus);

    log("info", identityFile ? "offsite_retrieval_decryption_verified" : "offsite_ciphertext_retrieval_verified", {
      backupId: backup.id,
      encryptedFileCount: encrypted.length,
      destination: remoteRoot,
      decryptionVerified: Boolean(identityFile)
    });
    return { backupId: backup.id, destination: remoteRoot };
  } catch (error) {
    operationError = error;
    const category = error instanceof OffsiteExportError ? error.category : "offsite_export_failed";
    const partialUpload = category === "remote_partial_upload";
    if (!uploadCompleted) {
      for (const encryptedPath of createdEncryptedPaths) {
        try {
          await fsp.unlink(encryptedPath);
        } catch (cleanupError) {
          if (cleanupError.code !== "ENOENT") {
            log("warn", "offsite_encrypted_cleanup_failed", { backupId: backup.id, message: cleanupError.message });
          }
        }
      }
    }
    await recordOffsiteFailureState(backup.directory, {
      backupId: backup.id,
      category,
      partialUpload
    });
    log("error", "offsite_export_failed", {
      backupId: backup.id,
      stage,
      category,
      message: error.message
    });
    throw error;
  } finally {
    if (verificationDirCreated) {
      try {
        await fsp.rm(verificationDir, { recursive: true, force: true });
      } catch (error) {
        log("error", "offsite_verification_cleanup_failed", { backupId: backup.id, message: error.message });
        if (!operationError) {
          throw new OffsiteExportError("cleanup_failed", "Offsite verification completed, but its temporary directory could not be removed.");
        }
      }
    }
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== "--manifest") {
    throw new OffsiteExportError("config_invalid", "Usage: node export-offsite-backup.js --manifest <backup-manifest>");
  }
  await exportOffsiteBackup({ manifestPath: path.resolve(args[1]) });
}

if (require.main === module) {
  main().catch((error) => {
    log("error", "offsite_export_failed", {
      stage: "startup",
      category: error instanceof OffsiteExportError ? error.category : "offsite_export_failed",
      message: error.message
    });
    process.exitCode = 1;
  });
}

module.exports = {
  OFFSITE_STATUS_FILENAME,
  OffsiteExportError,
  buildUpdatedStatus,
  classifyCommandError,
  exportOffsiteBackup,
  getOffsiteFiles,
  readOffsiteStatus,
  recordOffsiteFailureState,
  resolveOffsiteConfig,
  runCapture,
  validateIdentityFile,
  validateOffsiteConfig,
  validateRcloneConfigFile,
  validateRecipientFile,
  withRetry,
  writeOffsiteStatus
};
