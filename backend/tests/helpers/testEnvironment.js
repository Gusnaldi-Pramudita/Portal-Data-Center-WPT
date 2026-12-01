const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

async function createTestEnvironment() {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "wpt-backend-test-"));
  const dataFile = path.join(directory, "portal.json");
  const reportsDir = path.join(directory, "reports");
  const emailSettingsFile = path.join(directory, "email-settings.json");
  const productionDataFile = path.resolve(__dirname, "../../../data/portal.json");
  const originalEnvironment = {
    NODE_ENV: process.env.NODE_ENV,
    PORT: process.env.PORT,
    DATA_FILE: process.env.DATA_FILE,
    REPORTS_DIR: process.env.REPORTS_DIR,
    EMAIL_SETTINGS_FILE: process.env.EMAIL_SETTINGS_FILE,
    SMTP_HOST: process.env.SMTP_HOST,
    SMTP_USER: process.env.SMTP_USER,
    SMTP_PASS: process.env.SMTP_PASS,
    SMTP_CLIENT_ID: process.env.SMTP_CLIENT_ID,
    SMTP_CLIENT_SECRET: process.env.SMTP_CLIENT_SECRET,
    SMTP_REFRESH_TOKEN: process.env.SMTP_REFRESH_TOKEN,
    SMTP_DISABLED: process.env.SMTP_DISABLED,
    TRUST_PROXY: process.env.TRUST_PROXY,
    LOGIN_RATE_LIMIT_MAX: process.env.LOGIN_RATE_LIMIT_MAX,
    LOGIN_RATE_LIMIT_WINDOW_MS: process.env.LOGIN_RATE_LIMIT_WINDOW_MS
  };

  process.env.NODE_ENV = "test";
  process.env.PORT = "0";
  process.env.DATA_FILE = dataFile;
  process.env.REPORTS_DIR = reportsDir;
  process.env.EMAIL_SETTINGS_FILE = emailSettingsFile;
  process.env.SMTP_HOST = "";
  process.env.SMTP_USER = "";
  process.env.SMTP_PASS = "";
  process.env.SMTP_CLIENT_ID = "";
  process.env.SMTP_CLIENT_SECRET = "";
  process.env.SMTP_REFRESH_TOKEN = "";
  process.env.SMTP_DISABLED = "true";
  process.env.TRUST_PROXY = "";
  process.env.LOGIN_RATE_LIMIT_MAX = "3";
  process.env.LOGIN_RATE_LIMIT_WINDOW_MS = "60000";

  const { resetLoginRateLimiter } = require("../../src/middlewares/loginRateLimit");
  resetLoginRateLimiter();

  const { createApp } = require("../../src/server");
  const server = createApp().listen(0);
  await new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });

  async function request(url, options = {}) {
    const address = server.address();
    const response = await fetch(`http://127.0.0.1:${address.port}${url}`, options);
    return response;
  }

  async function close() {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    for (const [key, value] of Object.entries(originalEnvironment)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await fs.rm(directory, { recursive: true, force: true });
  }

  return { dataFile, reportsDir, emailSettingsFile, productionDataFile, request, close };
}

async function readJson(response) {
  return response.json();
}

function getSessionCookie(response) {
  const cookies = response.headers.getSetCookie
    ? response.headers.getSetCookie()
    : [response.headers.get("set-cookie")].filter(Boolean);
  return cookies.map((cookie) => cookie.split(";")[0]).join("; ");
}

async function getCsrfToken(environment, cookie) {
  const response = await environment.request("/api/auth/csrf", {
    headers: cookie ? { cookie } : {}
  });
  assertSuccess(response);
  const body = await readJson(response);
  return { token: body.csrfToken, cookie: getSessionCookie(response) || cookie };
}

async function assertSuccess(response) {
  if (response.status >= 400) {
    const body = await readJson(response);
    throw new Error(`Test request failed with ${response.status}: ${body.error || "unknown error"}`);
  }
}

async function login(environment, email, password) {
  const bootstrap = await getCsrfToken(environment);
  const response = await environment.request("/api/auth/login", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-csrf-token": bootstrap.token,
      cookie: bootstrap.cookie
    },
    body: JSON.stringify({ email, password })
  });
  const cookie = getSessionCookie(response) || bootstrap.cookie;
  return { response, cookie };
}

function createSecurityFixtures() {
  const crypto = require("node:crypto");
  const fs = require("node:fs");
  const { data, hashPassword, save, now } = require("../../src/models/store");

  const password = "TestFixture2026!";
  const customerBId = "usr-fixture-customer-b";
  const staffAllowedId = "usr-fixture-a-staff-full";
  const staffDeniedId = "usr-fixture-a-staff-denied";

  data.users.push({
    id: customerBId,
    name: "Customer B",
    company: "PT Customer B",
    email: "customer-b@example.test",
    role: "client",
    accountType: "primary",
    customerId: customerBId,
    accountStatus: "active",
    passwordHash: hashPassword(password),
    authVersion: 0,
    permissions: {
      servers: true,
      tickets: true,
      requestSmartHands: true,
      requestInventory: true,
      invoices: true,
      arrivalRequests: true,
      manageStaff: true
    }
  });
  data.users.push({
    id: staffAllowedId,
    name: "Staff A Full",
    email: "staff-a-full@example.test",
    role: "client",
    accountType: "staff",
    customerId: "usr-client",
    accountStatus: "active",
    passwordHash: hashPassword(password),
    authVersion: 0,
    permissions: {
      servers: true,
      tickets: true,
      requestSmartHands: true,
      requestInventory: true,
      invoices: true,
      arrivalRequests: true
    }
  });
  data.users.push({
    id: staffDeniedId,
    name: "Staff A Denied",
    email: "staff-a-denied@example.test",
    role: "client",
    accountType: "staff",
    customerId: "usr-client",
    accountStatus: "active",
    passwordHash: hashPassword(password),
    authVersion: 0,
    permissions: {
      servers: false,
      tickets: false,
      requestSmartHands: false,
      requestInventory: false,
      invoices: false,
      arrivalRequests: false
    }
  });

  data.users.push({
    id: "usr-fixture-pending",
    name: "Pending Customer",
    company: "PT Pending",
    email: "pending@example.test",
    role: "client",
    accountType: "primary",
    customerId: "usr-fixture-pending",
    accountStatus: "pending",
    passwordHash: hashPassword(password),
    authVersion: 0,
    permissions: {}
  });
  data.users.push({
    id: "usr-fixture-rejected",
    name: "Rejected Customer",
    company: "PT Rejected",
    email: "rejected@example.test",
    role: "client",
    accountType: "primary",
    customerId: "usr-fixture-rejected",
    accountStatus: "rejected",
    passwordHash: hashPassword(password),
    authVersion: 0,
    permissions: {}
  });

  data.items.push({
    id: "ITM-FIXTURE-B",
    direction: "Masuk",
    name: "Customer B Protected Server",
    serial: "FIXTURE-B-SERIAL",
    category: "Server",
    location: "B-99-U99",
    pic: "Customer B PIC",
    company: "PT Customer B",
    email: "customer-b@example.test",
    customerId: customerBId,
    date: now(),
    status: "Tersimpan"
  });

  data.servers.push({
    id: "srv-fixture-b",
    itemId: "ITM-FIXTURE-B",
    customerEmail: "customer-b@example.test",
    customerId: customerBId,
    hostname: "customer-b-protected",
    service: "Colocation",
    location: "B-99-U99",
    status: "Aktif"
  });

  data.tickets.push({
    id: "SHT-FIXTURE-B",
    title: "Customer B private ticket",
    description: "Private fixture ticket",
    client: "PT Customer B",
    email: "customer-b@example.test",
    requesterId: customerBId,
    customerId: customerBId,
    assignee: "Belum ditugaskan",
    priority: "Normal",
    status: "Menunggu",
    location: "B-99-U99",
    createdAt: now(),
    updatedAt: now()
  });

  data.arrivals.push({
    id: "ARR-FIXTURE-B",
    customerId: customerBId,
    customerName: "Customer B",
    customerEmail: "customer-b@example.test",
    requesterId: customerBId,
    visitorName: "Customer B Visitor",
    status: "Menunggu",
    createdAt: now()
  });

  data.invoices.push({
    id: "INV-FIXTURE-B",
    customerId: customerBId,
    customerEmail: "customer-b@example.test",
    customerName: "Customer B",
    description: "Fixture cross-customer invoice",
    amount: 123456,
    status: "Belum dibayar",
    issuedAt: now(),
    dueDate: new Date("2099-01-01T00:00:00.000Z").toISOString(),
    pdfPath: ""
  });

  data.users.push({
    id: "usr-fixture-b-staff",
    name: "Staff B",
    email: "staff-b@example.test",
    role: "client",
    accountType: "staff",
    customerId: customerBId,
    passwordHash: hashPassword(password),
    authVersion: 0,
    permissions: {
      servers: true,
      tickets: true,
      requestSmartHands: true,
      requestInventory: true,
      invoices: true,
      arrivalRequests: true
    }
  });

  save();

  return {
    password,
    customerBId,
    staffAllowedId,
    staffDeniedId,
    staffBId: "usr-fixture-b-staff"
  };
}

module.exports = {
  createTestEnvironment,
  createSecurityFixtures,
  getCsrfToken,
  getSessionCookie,
  login,
  readJson
};
