const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { test } = require("node:test");

const backendRoot = path.resolve(__dirname, "../..");

function runProductionInitializer(dataFile, reportsDir) {
  const script = `
    const store = require("./src/models/store");
    process.stdout.write(JSON.stringify(store.data));
  `;
  const result = spawnSync(process.execPath, ["-e", script], {
    cwd: backendRoot,
    env: {
      ...process.env,
      NODE_ENV: "production",
      SESSION_SECRET: "isolated-production-test-session-secret-32",
      DATA_FILE: dataFile,
      REPORTS_DIR: reportsDir,
      EMAIL_SETTINGS_FILE: path.join(path.dirname(dataFile), "email-settings.json"),
      ADMIN_EMAIL: "bootstrap-admin@example.test",
      ADMIN_PASSWORD: "BootstrapTest2026!",
      SMTP_HOST: "",
      SMTP_USER: "",
      SMTP_PASS: "",
      SMTP_AUTH_TYPE: "oauth2",
      SMTP_CLIENT_ID: "",
      SMTP_CLIENT_SECRET: "",
      SMTP_REFRESH_TOKEN: ""
    },
    encoding: "utf8"
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test("fresh production DATA_FILE bootstraps only the administrator and empty collections", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "wpt-production-bootstrap-"));
  const dataFile = path.join(directory, "portal.json");
  const reportsDir = path.join(directory, "reports");
  try {
    const data = runProductionInitializer(dataFile, reportsDir);
    assert.equal(data.users.length, 1);
    assert.equal(data.users[0].role, "admin");
    assert.equal(data.users[0].email, "bootstrap-admin@example.test");
    assert.notEqual(data.users[0].passwordHash, "BootstrapTest2026!");
    assert.deepEqual(data.items, []);
    assert.deepEqual(data.cabinets, []);
    assert.deepEqual(data.tickets, []);
    assert.deepEqual(data.servers, []);
    assert.deepEqual(data.invoices, []);
    assert.deepEqual(data.approvals, []);
    assert.deepEqual(data.arrivals, []);
    assert.deepEqual(data.activity, []);
    assert.equal(fs.existsSync(reportsDir), false);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("restarting with existing DATA_FILE preserves its data", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "wpt-production-existing-"));
  const dataFile = path.join(directory, "portal.json");
  const reportsDir = path.join(directory, "reports");
  const existing = {
    users: [{ id: "existing-admin", name: "Existing Admin", email: "existing-admin@example.test", role: "admin", passwordHash: "existing-hash", authVersion: 0 }],
    items: [{ id: "existing-item", name: "Existing asset", serial: "EXISTING-1", direction: "Masuk", status: "Tersimpan", customerId: null }],
    cabinets: [{ id: "existing-cabinet", name: "A-99", totalU: 42, usedU: 1 }],
    tickets: [{ id: "existing-ticket", title: "Existing ticket", customerId: null }],
    servers: [],
    invoices: [{ id: "existing-invoice", status: "Belum dibayar", customerId: null, customerEmail: null }],
    approvals: [],
    arrivals: [],
    activity: [{ id: "existing-activity", action: "Existing action" }]
  };
  fs.writeFileSync(dataFile, JSON.stringify(existing, null, 2), { mode: 0o600 });
  const before = fs.readFileSync(dataFile);
  try {
    const first = runProductionInitializer(dataFile, reportsDir);
    assert.deepEqual(first, existing);
    const second = runProductionInitializer(dataFile, reportsDir);
    assert.deepEqual(second, existing);
    assert.deepEqual(fs.readFileSync(dataFile), before);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
