const crypto = require("node:crypto");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const { createGunzip } = require("node:zlib");
const { pipeline } = require("node:stream/promises");
const { Writable } = require("node:stream");
const { spawn } = require("node:child_process");
const readline = require("node:readline");

const BACKUP_ID_PATTERN = /^wptech-staging-\d{8}T\d{6}\.\d{3}Z$/;
const MANIFEST_PATTERN = /^(wptech-staging-\d{8}T\d{6}\.\d{3}Z)-manifest\.sha256$/;

function parseBackupDate(id) {
  if (!BACKUP_ID_PATTERN.test(id)) return null;
  const dateText = id.slice("wptech-staging-".length)
    .replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})\.(\d{3})Z$/, "$1-$2-$3T$4:$5:$6.$7Z");
  const date = new Date(dateText);
  return Number.isNaN(date.getTime()) || createBackupId(date) !== id ? null : date;
}

function createBackupId(date = new Date()) {
  const timestamp = date.toISOString().replace(/[-:]/g, "");
  return `wptech-staging-${timestamp}`;
}

function isSafeTarMember(name) {
  if (typeof name !== "string" || !name || /[\u0000-\u001f\u007f\\:]/.test(name)) return false;
  if (name.startsWith("/") || /^[A-Za-z]:/.test(name)) return false;
  return !name.split("/").includes("..");
}

async function verifySafeTarArchive(archivePath) {
  const child = spawn("tar", ["-tzf", archivePath], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  let hasPortal = false;
  let unsafe = false;
  let entryCount = 0;
  const exitPromise = new Promise((resolve, reject) => {
    child.once("error", () => reject(new Error("tar is unavailable.")));
    child.once("close", resolve);
  }).then((code) => ({ code }), (error) => ({ error }));
  child.stderr.on("data", () => {});
  const lines = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
  for await (const name of lines) {
    entryCount += 1;
    if (entryCount > 250000 || name.length > 4096 || !isSafeTarMember(name)) unsafe = true;
    if (name.replace(/^\.\//, "").replace(/\/$/, "") === "portal.json") hasPortal = true;
  }
  const exitResult = await exitPromise;
  if (exitResult.error || exitResult.code !== 0 || unsafe || !hasPortal) {
    throw new Error("Application archive failed member-path or portal.json validation.");
  }

  const typeCheck = spawn("tar", ["-tvzf", archivePath], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  let unsafeType = false;
  typeCheck.stderr.on("data", () => {});
  const typeExitPromise = new Promise((resolve, reject) => {
    typeCheck.once("error", () => reject(new Error("tar is unavailable.")));
    typeCheck.once("close", resolve);
  }).then((code) => ({ code }), (error) => ({ error }));
  const typeLines = readline.createInterface({ input: typeCheck.stdout, crlfDelay: Infinity });
  for await (const line of typeLines) {
    if (!/^[d-]/.test(line)) unsafeType = true;
  }
  const typeExit = await typeExitPromise;
  if (typeExit.error || typeExit.code !== 0 || unsafeType) {
    throw new Error("Application archive contains unsupported links or special files.");
  }
}

function weekKey(date) {
  const thursday = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = thursday.getUTCDay() || 7;
  thursday.setUTCDate(thursday.getUTCDate() + 4 - day);
  const year = thursday.getUTCFullYear();
  const yearStart = new Date(Date.UTC(year, 0, 1));
  const week = Math.ceil((((thursday - yearStart) / 86400000) + 1) / 7);
  return `${year}-W${String(week).padStart(2, "0")}`;
}

function planRetention(backups, options = {}) {
  const dailyCount = options.dailyCount ?? 7;
  const weeklyCount = options.weeklyCount ?? 4;
  if (!Number.isInteger(dailyCount) || dailyCount < 1 ||
    !Number.isInteger(weeklyCount) || weeklyCount < 1) {
    throw new Error("Retention counts must be positive integers.");
  }

  const sorted = backups
    .map((backup) => ({ ...backup, date: parseBackupDate(backup.id) }))
    .filter((backup) => backup.date)
    .sort((left, right) => right.date - left.date);
  const keep = new Set();
  const daily = new Set();
  const weekly = new Set();

  for (const backup of sorted) {
    const day = backup.date.toISOString().slice(0, 10);
    if (!daily.has(day) && daily.size < dailyCount) {
      daily.add(day);
      keep.add(backup.id);
    }

    const week = weekKey(backup.date);
    if (!weekly.has(week) && weekly.size < weeklyCount) {
      weekly.add(week);
      keep.add(backup.id);
    }
  }
  if (sorted.length) keep.add(sorted[0].id);

  return {
    keep: sorted.filter((backup) => keep.has(backup.id)).map(({ id }) => id),
    remove: sorted.filter((backup) => !keep.has(backup.id)).map(({ id }) => id)
  };
}

async function sha256File(filePath) {
  const hash = crypto.createHash("sha256");
  await pipeline(fs.createReadStream(filePath), new Writable({
    write(chunk, encoding, callback) {
      hash.update(chunk);
      callback();
    }
  }));
  return hash.digest("hex");
}

async function verifyGzipFile(filePath) {
  await pipeline(fs.createReadStream(filePath), createGunzip(), new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    }
  }));
}

async function verifySessionDump(filePath) {
  let tail = "";
  let hasSessionsTable = false;
  await pipeline(fs.createReadStream(filePath), createGunzip(), new Writable({
    write(chunk, encoding, callback) {
      if (!hasSessionsTable) {
        const content = tail + chunk.toString("utf8");
        hasSessionsTable = /CREATE TABLE\s+`sessions`/i.test(content);
        tail = content.slice(-128);
      }
      callback();
    }
  }));
  if (!hasSessionsTable) throw new Error("Session database dump does not contain the sessions table.");
}

async function verifyBackupSet(manifestPath) {
  const absoluteManifestPath = path.resolve(manifestPath);
  const manifestName = path.basename(absoluteManifestPath);
  const match = manifestName.match(MANIFEST_PATTERN);
  if (!match) throw new Error("Backup manifest filename is invalid.");

  const directory = path.dirname(absoluteManifestPath);
  const manifestStat = await fsp.lstat(absoluteManifestPath);
  if (!manifestStat.isFile() || manifestStat.isSymbolicLink() || manifestStat.size === 0 || manifestStat.size > 4096) {
    throw new Error("Backup manifest is missing or invalid.");
  }
  const expectedFiles = [
    `${match[1]}-data.tar.gz`,
    `${match[1]}-session.sql.gz`
  ];
  const content = await fsp.readFile(absoluteManifestPath, "utf8");
  const lines = content.trim().split(/\r?\n/);
  if (lines.length !== expectedFiles.length) throw new Error("Backup manifest is incomplete.");

  const entries = [];
  for (const line of lines) {
    const parsed = line.match(/^([a-f0-9]{64})  ([A-Za-z0-9._-]+)$/);
    if (!parsed || !expectedFiles.includes(parsed[2]) || entries.some((entry) => entry.name === parsed[2])) {
      throw new Error("Backup manifest contains an invalid entry.");
    }
    const filePath = path.join(directory, parsed[2]);
    const stat = await fsp.lstat(filePath);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size === 0) {
      throw new Error("Backup artifact is missing or invalid.");
    }
    if (await sha256File(filePath) !== parsed[1]) {
      throw new Error("Backup artifact checksum does not match.");
    }
    await verifyGzipFile(filePath);
    if (parsed[2].endsWith("-session.sql.gz")) await verifySessionDump(filePath);
    entries.push({ name: parsed[2], path: filePath, sha256: parsed[1] });
  }

  if (expectedFiles.some((name) => !entries.some((entry) => entry.name === name))) {
    throw new Error("Backup manifest is missing an artifact.");
  }
  return { id: match[1], directory, entries };
}

module.exports = {
  createBackupId,
  isSafeTarMember,
  parseBackupDate,
  planRetention,
  sha256File,
  verifySafeTarArchive,
  verifyBackupSet,
  verifyGzipFile,
  verifySessionDump
};
