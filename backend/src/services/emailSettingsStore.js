const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const config = require("../config/env");

const mailbox = "cs@wptech.co.id";
const secretFields = ["pass", "clientId", "clientSecret", "refreshToken"];
const encryptionKey = crypto.scryptSync(config.sessionSecret, "wpt-email-settings-v1", 32);

function validationError(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

function stringValue(value) {
  return typeof value === "string" ? value.trim() : "";
}

function encrypt(value) {
  if (!value) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey, iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return {
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    value: encrypted.toString("base64")
  };
}

function decrypt(value) {
  if (!value) return "";
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey, Buffer.from(value.iv, "base64"));
    decipher.setAuthTag(Buffer.from(value.tag, "base64"));
    return Buffer.concat([
      decipher.update(Buffer.from(value.value, "base64")),
      decipher.final()
    ]).toString("utf8");
  } catch {
    throw new Error("Kredensial email tidak dapat dibuka. Pulihkan SESSION_SECRET sebelumnya atau hapus file data/email-settings.json lalu atur ulang email.");
  }
}

function readStoredSettings() {
  if (!fs.existsSync(config.emailSettingsFile)) return null;
  const stored = JSON.parse(fs.readFileSync(config.emailSettingsFile, "utf8"));
  const credentials = Object.fromEntries(secretFields.map((field) => [field, decrypt(stored.credentials?.[field])]));
  return { ...stored, ...credentials };
}

function getEmailConfig() {
  const stored = readStoredSettings();
  if (!stored) {
    return {
      ...config.smtp,
      host: config.smtp.host || "smtp.office365.com",
      port: config.smtp.port || 587,
      secure: config.smtp.secure,
      requireTLS: config.smtp.requireTLS,
      user: config.smtp.user || mailbox,
      from: mailbox,
      oauthTokenUrl: config.smtp.oauthTokenUrl
    };
  }
  return {
    host: stored.host,
    port: stored.port,
    secure: stored.secure,
    requireTLS: stored.requireTLS,
    authType: stored.authType,
    user: stored.user,
    from: stored.from,
    pass: stored.pass,
    clientId: stored.clientId,
    clientSecret: stored.clientSecret,
    refreshToken: stored.refreshToken,
    oauthTokenUrl: stored.oauthTokenUrl
  };
}

function saveEmailConfig(input) {
  const current = getEmailConfig();
  const authType = input.authType;
  const sameAuthType = current.authType === authType;
  const emailConfig = {
    host: "smtp.office365.com",
    port: 587,
    secure: false,
    requireTLS: true,
    authType,
    user: mailbox,
    from: mailbox,
    oauthTokenUrl: stringValue(input.oauthTokenUrl) || stringValue(current.oauthTokenUrl) || config.smtp.oauthTokenUrl
  };

  if (authType === "basic") {
    emailConfig.pass = stringValue(input.password) || (sameAuthType ? stringValue(current.pass) : "");
    if (!emailConfig.pass) throw validationError("Masukkan kata sandi atau app password mailbox Outlook.");
  } else {
    emailConfig.clientId = stringValue(input.clientId) || (sameAuthType ? stringValue(current.clientId) : "");
    emailConfig.clientSecret = stringValue(input.clientSecret) || (sameAuthType ? stringValue(current.clientSecret) : "");
    emailConfig.refreshToken = stringValue(input.refreshToken) || (sameAuthType ? stringValue(current.refreshToken) : "");
    if (!emailConfig.clientId || !emailConfig.clientSecret || !emailConfig.refreshToken) {
      throw validationError("Client ID, client secret, dan refresh token OAuth 2.0 wajib diisi.");
    }
    let tokenUrl;
    try {
      tokenUrl = new URL(emailConfig.oauthTokenUrl);
    } catch {
      throw validationError("URL token OAuth harus berupa alamat HTTPS yang valid.");
    }
    if (tokenUrl.protocol !== "https:" || !tokenUrl.hostname) {
      throw validationError("URL token OAuth harus berupa alamat HTTPS yang valid.");
    }
  }

  const stored = {
    host: emailConfig.host,
    port: emailConfig.port,
    secure: emailConfig.secure,
    requireTLS: emailConfig.requireTLS,
    authType: emailConfig.authType,
    user: emailConfig.user,
    from: emailConfig.from,
    oauthTokenUrl: emailConfig.oauthTokenUrl,
    credentials: Object.fromEntries(secretFields.map((field) => [field, encrypt(emailConfig[field])]))
  };
  fs.mkdirSync(path.dirname(config.emailSettingsFile), { recursive: true });
  const temporaryFile = `${config.emailSettingsFile}.${process.pid}.tmp`;
  fs.writeFileSync(temporaryFile, JSON.stringify(stored, null, 2), { mode: 0o600 });
  fs.renameSync(temporaryFile, config.emailSettingsFile);
  return emailConfig;
}

function publicEmailSettings() {
  const emailConfig = getEmailConfig();
  const passwordSet = Boolean(emailConfig.pass);
  const oauthConfigured = Boolean(emailConfig.clientId && emailConfig.clientSecret && emailConfig.refreshToken);
  return {
    host: emailConfig.host || "",
    port: emailConfig.port,
    secure: emailConfig.secure,
    requireTLS: emailConfig.requireTLS,
    authType: emailConfig.authType,
    authUser: emailConfig.user || "",
    from: emailConfig.from || "",
    oauthTokenUrl: emailConfig.oauthTokenUrl || "",
    passwordSet,
    oauthConfigured,
    source: fs.existsSync(config.emailSettingsFile) ? "portal" : "environment"
  };
}

module.exports = { getEmailConfig, saveEmailConfig, publicEmailSettings, mailbox };
