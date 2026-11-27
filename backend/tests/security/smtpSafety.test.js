const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { after, test } = require("node:test");

const originalEnvironment = { ...process.env };
const settingsDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "wpt-smtp-safety-"));
const settingsFile = path.join(settingsDirectory, "email-settings.json");

process.env.NODE_ENV = "production";
process.env.SESSION_SECRET = "smtp-safety-test-session-secret-32-characters";
process.env.EMAIL_SETTINGS_FILE = settingsFile;
process.env.SMTP_DISABLED = "true";

const nodemailer = require("nodemailer");
const originalCreateTransport = nodemailer.createTransport;
const createdTransporters = [];

nodemailer.createTransport = () => {
  const mockTransporter = {
    closeCalls: 0,
    sendMailCalls: 0,
    verifyCalls: 0,
    close() {
      this.closeCalls += 1;
    },
    async sendMail() {
      this.sendMailCalls += 1;
      return { messageId: "mock-message-id" };
    },
    async verify() {
      this.verifyCalls += 1;
    }
  };
  createdTransporters.push(mockTransporter);
  return mockTransporter;
};

const smtpTransport = require("../../src/services/smtpTransport");
const { saveEmailConfig } = require("../../src/services/emailSettingsStore");
const { sendCustomerEmail, sendTestEmail } = require("../../src/services/emailService");
const { sendInvoice } = require("../../src/services/invoiceService");
const settingsController = require("../../src/controllers/settingsController");

function resetState() {
  smtpTransport.resetTransporter();
  createdTransporters.length = 0;
  process.env.NODE_ENV = "production";
  process.env.SMTP_DISABLED = "true";
}

function setSavedSmtpCredentials() {
  saveEmailConfig({ authType: "basic", password: "temporary-test-password" });
}

after(() => {
  smtpTransport.resetTransporter();
  nodemailer.createTransport = originalCreateTransport;
  for (const key of Object.keys(process.env)) {
    if (!(key in originalEnvironment)) delete process.env[key];
  }
  Object.assign(process.env, originalEnvironment);
  fs.rmSync(settingsDirectory, { recursive: true, force: true });
});

test("SMTP_DISABLED prevents transporter creation and reports unconfigured", () => {
  resetState();
  setSavedSmtpCredentials();

  assert.equal(smtpTransport.isConfigured(), false);
  assert.equal(smtpTransport.getTransporter(), null);
  assert.equal(createdTransporters.length, 0);
});

test("SMTP_DISABLED blocks customer notification email", async () => {
  resetState();
  setSavedSmtpCredentials();

  const result = await sendCustomerEmail("customer@example.test", "Test", "Test body");

  assert.equal(result.emailed, false);
  assert.equal(createdTransporters.length, 0);
});

test("SMTP_DISABLED blocks invoice email", async () => {
  resetState();
  setSavedSmtpCredentials();

  const result = await sendInvoice({
    id: "INV-TEST",
    customerEmail: "customer@example.test",
    amount: 1000
  }, "invoice-test.pdf");

  assert.equal(result.emailed, false);
  assert.equal(createdTransporters.length, 0);
});

test("SMTP_DISABLED blocks the email test endpoint without sending", async () => {
  resetState();
  setSavedSmtpCredentials();
  const response = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    }
  };

  await settingsController.testEmail({ body: { email: "test@example.test" } }, response);

  assert.equal(response.statusCode, 502);
  assert.equal(createdTransporters.length, 0);
});

test("saved SMTP credentials remain unchanged and cannot override SMTP_DISABLED", () => {
  resetState();
  setSavedSmtpCredentials();
  const savedSettings = fs.readFileSync(settingsFile, "utf8");

  process.env.SMTP_DISABLED = "true";

  assert.equal(smtpTransport.isConfigured(), false);
  assert.equal(smtpTransport.getTransporter(), null);
  assert.equal(fs.readFileSync(settingsFile, "utf8"), savedSettings);
  assert.equal(createdTransporters.length, 0);
});

test("NODE_ENV=test continues to disable SMTP without SMTP_DISABLED", () => {
  resetState();
  setSavedSmtpCredentials();
  process.env.NODE_ENV = "test";
  delete process.env.SMTP_DISABLED;

  assert.equal(smtpTransport.isConfigured(), false);
  assert.equal(smtpTransport.getTransporter(), null);
  assert.equal(createdTransporters.length, 0);
});

test("disabling SMTP closes an already-created transporter", () => {
  resetState();
  setSavedSmtpCredentials();
  delete process.env.SMTP_DISABLED;

  const existingTransporter = smtpTransport.getTransporter();
  assert.ok(existingTransporter);
  assert.equal(createdTransporters.length, 1);

  process.env.SMTP_DISABLED = "true";

  assert.equal(smtpTransport.isConfigured(), false);
  assert.equal(existingTransporter.closeCalls, 1);
  assert.equal(smtpTransport.getTransporter(), null);
  assert.equal(existingTransporter.closeCalls, 1);
});

test("production SMTP remains available when SMTP_DISABLED is false or absent", () => {
  resetState();
  setSavedSmtpCredentials();
  for (const disabledValue of ["false", undefined]) {
    smtpTransport.resetTransporter();
    if (disabledValue === undefined) delete process.env.SMTP_DISABLED;
    else process.env.SMTP_DISABLED = disabledValue;

    assert.equal(smtpTransport.isConfigured(), true);
    assert.ok(smtpTransport.getTransporter());
  }

  assert.equal(createdTransporters.length, 2);
  assert.equal(createdTransporters.every((transporter) => transporter.sendMailCalls === 0), true);
  assert.equal(createdTransporters.every((transporter) => transporter.verifyCalls === 0), true);
});
