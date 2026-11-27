const fs = require("node:fs");
const path = require("node:path");

if (typeof process.getuid === "function" && process.getuid() === 0) {
  throw new Error("Docker permission smoke test must run as a non-root user.");
}

function assertReadableTree(directory) {
  fs.accessSync(directory, fs.constants.R_OK | fs.constants.X_OK);
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const entryPath = path.join(directory, entry.name);
    fs.accessSync(entryPath, fs.constants.R_OK | (entry.isDirectory() ? fs.constants.X_OK : 0));
    if (entry.isDirectory()) assertReadableTree(entryPath);
  }
}

assertReadableTree("/app/backend/src");
assertReadableTree("/app/frontend/dist");

const dataDirectory = "/app/data";
fs.accessSync(dataDirectory, fs.constants.W_OK | fs.constants.X_OK);
const probeFile = path.join(dataDirectory, `.permission-smoke-${process.pid}`);
fs.writeFileSync(probeFile, "ok", { flag: "wx" });
fs.unlinkSync(probeFile);

console.log(`Docker permission smoke test passed for uid ${process.getuid()}.`);
