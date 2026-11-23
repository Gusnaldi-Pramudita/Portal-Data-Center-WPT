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
    SMTP_REFRESH_TOKEN: process.env.SMTP_REFRESH_TOKEN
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

module.exports = { createTestEnvironment, getSessionCookie, readJson };
