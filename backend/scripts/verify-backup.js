#!/usr/bin/env node
const path = require("node:path");
const {
  verifyBackupSet,
  verifySafeTarArchive
} = require("./backup-utils");

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== "--manifest") {
    throw new Error("Usage: node verify-backup.js --manifest <backup-manifest>");
  }
  const backup = await verifyBackupSet(path.resolve(args[1]));
  const appArchive = backup.entries.find((entry) => entry.name.endsWith("-data.tar.gz"));
  await verifySafeTarArchive(appArchive.path);
  process.stdout.write(`${JSON.stringify({
    timestamp: new Date().toISOString(),
    level: "info",
    event: "backup_integrity_verified",
    backupId: backup.id,
    artifactCount: backup.entries.length
  })}\n`);
}

if (require.main === module) {
  main().catch((error) => {
    process.stderr.write(`${JSON.stringify({
      timestamp: new Date().toISOString(),
      level: "error",
      event: "backup_integrity_failed",
      message: error.message
    })}\n`);
    process.exitCode = 1;
  });
}

module.exports = { main };
