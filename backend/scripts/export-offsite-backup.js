#!/usr/bin/env node
const { spawn } = require("node:child_process");
const fsp = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const {
  sha256File,
  verifySafeTarArchive,
  verifyBackupSet
} = require("./backup-utils");

function log(level, event, details = {}) {
  process.stdout.write(`${JSON.stringify({ timestamp: new Date().toISOString(), level, event, ...details })}\n`);
}

function validateOffsiteConfig(env = process.env) {
  const recipient = env.WPTECH_AGE_RECIPIENT || "";
  const remote = env.WPTECH_OFFSITE_REMOTE || "";
  if (!/^age1[0-9a-z]{20,}$/.test(recipient)) {
    throw new Error("WPTECH_AGE_RECIPIENT must be an age public recipient.");
  }
  const [remoteName, remotePath, ...extra] = remote.split(":");
  const pathSegments = (remotePath || "").replace(/\/+$/, "").split("/");
  if (extra.length || !/^[A-Za-z0-9_-]+$/.test(remoteName || "") ||
    !/^[A-Za-z0-9._/-]+$/.test(remotePath || "") ||
    pathSegments.some((segment) => !segment || segment === "." || segment === "..")) {
    throw new Error("WPTECH_OFFSITE_REMOTE must be a configured remote and safe destination path.");
  }
  return { recipient, remote: remote.replace(/\/+$/, "") };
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

function runCapture(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    const output = [];
    let length = 0;
    child.stdout.on("data", (chunk) => {
      length += chunk.length;
      if (length <= 1024 * 1024) output.push(chunk);
      else child.kill();
    });
    child.stderr.on("data", () => {});
    child.once("error", () => reject(new Error(`${command} is unavailable.`)));
    child.once("close", (code) => {
      if (code !== 0) reject(new Error(`${command} exited with code ${code}.`));
      else resolve(Buffer.concat(output).toString("utf8").trim());
    });
  });
}

async function encryptFile(sourcePath, encryptedPath, recipient) {
  try {
    await fsp.lstat(encryptedPath);
    throw new Error("Encrypted backup output already exists; refusing to overwrite it.");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  await runCapture("age", ["--recipient", recipient, "--output", encryptedPath, sourcePath]);
  const stat = await fsp.lstat(encryptedPath);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size === 0) {
    throw new Error("age did not produce a valid encrypted file.");
  }
}

async function exportOffsiteBackup({ manifestPath, env = process.env } = {}) {
  if (!manifestPath) throw new Error("A verified backup manifest is required.");
  const { recipient, remote } = validateOffsiteConfig(env);
  const backup = await verifyBackupSet(manifestPath);
  await verifySafeTarArchive(backup.entries.find((entry) => entry.name.endsWith("-data.tar.gz")).path);
  const files = getOffsiteFiles(backup);
  const remoteRoot = `${remote}/${backup.id}`;
  const encrypted = [];
  const verificationDir = path.join(backup.directory, `.offsite-verify-${randomUUID()}`);
  let stage = "preflight";
  let verificationDirCreated = false;

  try {
    process.umask(0o077);
    const directories = await runCapture("rclone", ["lsf", "--dirs-only", remote]);
    if (directories.split(/\r?\n/).some((entry) => entry.replace(/\/$/, "") === backup.id)) {
      throw new Error("Offsite backup destination already exists; refusing to overwrite it.");
    }

    await fsp.mkdir(verificationDir, { mode: 0o700 });
    verificationDirCreated = true;

    stage = "encryption";
    for (const entry of files) {
      const encryptedPath = `${entry.path}.age`;
      await encryptFile(entry.path, encryptedPath, recipient);
      encrypted.push({ name: path.basename(encryptedPath), path: encryptedPath });
    }

    stage = "upload_and_retrieval_verification";
    for (const entry of encrypted) {
      const remotePath = `${remoteRoot}/${entry.name}`;
      await runCapture("rclone", ["copyto", "--immutable", entry.path, remotePath]);
      const downloadedPath = path.join(verificationDir, entry.name);
      await runCapture("rclone", ["copyto", remotePath, downloadedPath]);
      if (await sha256File(entry.path) !== await sha256File(downloadedPath)) {
        throw new Error("Downloaded encrypted backup checksum does not match.");
      }
    }
    log("info", "offsite_ciphertext_retrieval_verified", {
      backupId: backup.id,
      encryptedFileCount: encrypted.length,
      destination: remoteRoot
    });
    return { backupId: backup.id, destination: remoteRoot };
  } catch (error) {
    log("error", "offsite_export_failed", { backupId: backup.id, stage, message: error.message });
    throw error;
  } finally {
    if (verificationDirCreated) {
      try {
        await fsp.rm(verificationDir, { recursive: true, force: true });
      } catch (error) {
        log("warn", "offsite_verification_cleanup_failed", { backupId: backup.id, message: error.message });
      }
    }
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== "--manifest") {
    throw new Error("Usage: node export-offsite-backup.js --manifest <backup-manifest>");
  }
  await exportOffsiteBackup({ manifestPath: path.resolve(args[1]) });
}

if (require.main === module) {
  main().catch((error) => {
    log("error", "offsite_export_failed", { stage: "startup", message: error.message });
    process.exitCode = 1;
  });
}

module.exports = { exportOffsiteBackup, getOffsiteFiles, validateOffsiteConfig };
