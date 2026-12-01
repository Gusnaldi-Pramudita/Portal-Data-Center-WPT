#!/usr/bin/env node
const { spawn } = require("node:child_process");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const {
  verifyBackupSet,
  verifySafeTarArchive
} = require("./backup-utils");

function log(level, event, details = {}) {
  process.stdout.write(`${JSON.stringify({ timestamp: new Date().toISOString(), level, event, ...details })}\n`);
}

function parseArgs(args) {
  const parsed = {};
  for (let index = 0; index < args.length; index += 2) {
    const option = args[index];
    if (!["--manifest", "--target"].includes(option) || typeof args[index + 1] !== "string" || parsed[option]) {
      throw new Error("Usage: node restore-app-data.js --manifest <backup-manifest> --target <isolated-target>");
    }
    parsed[option] = args[index + 1];
  }
  if (!parsed["--manifest"] || !parsed["--target"]) {
    throw new Error("Usage: node restore-app-data.js --manifest <backup-manifest> --target <isolated-target>");
  }
  return parsed;
}

function runTar(args) {
  return new Promise((resolve, reject) => {
    const child = spawn("tar", args, { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
    child.stderr.on("data", () => {});
    child.once("error", () => reject(new Error("tar is unavailable.")));
    child.once("close", (code) => {
      if (code !== 0) reject(new Error("tar could not restore the validated archive."));
      else resolve();
    });
  });
}

async function restoreAppData({ manifestPath, targetPath, restoreRoot } = {}) {
  if (!manifestPath || !targetPath || !path.isAbsolute(targetPath)) {
    throw new Error("An absolute isolated target directory is required.");
  }
  const safeRoot = path.resolve(restoreRoot || path.join(os.tmpdir(), "wptech-restore-tests"));
  const target = path.resolve(targetPath);
  const relativeToTemp = path.relative(path.resolve(os.tmpdir()), safeRoot);
  if (path.basename(safeRoot) !== "wptech-restore-tests" ||
    relativeToTemp === "" || relativeToTemp.startsWith("..") || path.isAbsolute(relativeToTemp) ||
    path.dirname(target) !== safeRoot ||
    !/^wptech-restore-test-[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/.test(path.basename(target))) {
    throw new Error("Restore target must be a new wptech-restore-test-* directory under wptech-restore-tests.");
  }
  const relativeToWorkingDirectory = path.relative(process.cwd(), target);
  if (relativeToWorkingDirectory === "" ||
    (!relativeToWorkingDirectory.startsWith("..") && !path.isAbsolute(relativeToWorkingDirectory))) {
    throw new Error("Restore target must be outside the current working tree.");
  }
  if (process.platform !== "win32") {
    const appRoot = path.resolve("/app");
    if (target === appRoot || target.startsWith(`${appRoot}${path.sep}`)) {
      throw new Error("Restore target must be outside the application container path.");
    }
  }

  await fsp.mkdir(safeRoot, { recursive: true, mode: 0o700 });
  const rootStat = await fsp.lstat(safeRoot);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink() ||
    (process.platform !== "win32" && (rootStat.mode & 0o077) !== 0)) {
    throw new Error("Restore root must be a private, non-symlink directory.");
  }
  if (process.platform !== "win32" && await fsp.realpath(safeRoot) !== safeRoot) {
    throw new Error("Restore root must not resolve through a symlink.");
  }

  const backup = await verifyBackupSet(manifestPath);
  const appArchive = backup.entries.find((entry) => entry.name.endsWith("-data.tar.gz"));
  await verifySafeTarArchive(appArchive.path);
  await fsp.mkdir(target, { mode: 0o700 });
  await runTar(["-xzf", appArchive.path, "-C", target, "--no-same-owner", "--no-same-permissions"]);

  const data = JSON.parse(await fsp.readFile(path.join(target, "portal.json"), "utf8"));
  const requiredCollections = ["users", "items", "cabinets", "tickets", "activity"];
  const optionalCollections = ["servers", "invoices", "approvals", "arrivals"];
  if (!data ||
    requiredCollections.some((collection) => !Array.isArray(data[collection])) ||
    optionalCollections.some((collection) => data[collection] !== undefined && !Array.isArray(data[collection]))) {
    throw new Error("Restored portal.json does not have the expected collection structure.");
  }
  return {
    backupId: backup.id,
    target,
    collectionCounts: Object.fromEntries(requiredCollections.map((collection) => [collection, data[collection].length]))
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const result = await restoreAppData({
    manifestPath: path.resolve(options["--manifest"]),
    targetPath: path.resolve(options["--target"])
  });
  log("info", "isolated_application_restore_verified", result);
}

if (require.main === module) {
  main().catch((error) => {
    log("error", "isolated_application_restore_failed", { message: error.message });
    process.exitCode = 1;
  });
}

module.exports = { restoreAppData };
