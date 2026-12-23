const path = require("node:path");
const net = require("node:net");
require("dotenv").config({ path: path.resolve(__dirname, "../../../.env") });

const root = path.resolve(__dirname, "../../..");
const isProduction = process.env.NODE_ENV === "production";
const sessionSecret = process.env.SESSION_SECRET || "wpt-local-development-session-secret";
const smtpAuthType = process.env.SMTP_AUTH_TYPE || "oauth2";
const trustProxy = parseTrustProxy(process.env.TRUST_PROXY);

if (isProduction && (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32)) {
  throw new Error("Produksi memerlukan SESSION_SECRET acak dengan panjang minimal 32 karakter.");
}
if (!["basic", "oauth2"].includes(smtpAuthType)) {
  throw new Error("SMTP_AUTH_TYPE harus bernilai basic atau oauth2.");
}

function parseTrustProxy(value) {
  const configured = String(value || "").trim();
  if (!configured || configured.toLowerCase() === "false") return false;
  if (/^\d+$/.test(configured)) return Number(configured);
  if (configured.toLowerCase() === "true" || configured === "*") {
    throw new Error("TRUST_PROXY harus false, jumlah hop, atau alamat IP/CIDR proxy tepercaya.");
  }
  const entries = configured.split(",").map((entry) => entry.trim());
  for (const entry of entries) {
    const [address, prefix, ...extra] = entry.split("/");
    const version = net.isIP(address);
    if (!version || extra.length || (prefix !== undefined &&
      (!/^\d+$/.test(prefix) || Number(prefix) < 1 || Number(prefix) > (version === 4 ? 32 : 128)))) {
      throw new Error("TRUST_PROXY harus false, jumlah hop, atau alamat IP/CIDR proxy tepercaya.");
    }
  }
  return configured;
}

module.exports = {
  port: Number(process.env.PORT) || 3000,
  isProduction,
  trustProxy,
  sessionSecret,
  dataFile: path.resolve(root, process.env.DATA_FILE || "./data/portal.json"),
  reportsDir: path.resolve(root, process.env.REPORTS_DIR || "./data/reports"),
  emailSettingsFile: path.resolve(root, process.env.EMAIL_SETTINGS_FILE || "./data/email-settings.json"),
  brandLogoPath: path.resolve(root, "./frontend/src/assets/wpt-logo.png"),
  smtp: {
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 587,
    secure: process.env.SMTP_SECURE === "true",
    requireTLS: process.env.SMTP_REQUIRE_TLS !== "false",
    authType: smtpAuthType,
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
    clientId: process.env.SMTP_CLIENT_ID,
    clientSecret: process.env.SMTP_CLIENT_SECRET,
    refreshToken: process.env.SMTP_REFRESH_TOKEN,
    oauthTokenUrl: process.env.SMTP_OAUTH_TOKEN_URL || "https://login.microsoftonline.com/common/oauth2/v2.0/token"
  },
  adminEmail: process.env.ADMIN_EMAIL,
  adminPassword: process.env.ADMIN_PASSWORD,
  billingApi: {
    url: String(process.env.BILLING_API_URL || "").replace(/\/+$/, ""),
    sharedSecret: process.env.BILLING_INTERNAL_SECRET || "",
    timeoutMs: Number(process.env.BILLING_API_TIMEOUT_MS || 15000)
  },
  sessionDb: {
    host: process.env.SESSION_DB_HOST,
    port: Number(process.env.SESSION_DB_PORT) || 3306,
    database: process.env.SESSION_DB_NAME,
    user: process.env.SESSION_DB_USER,
    password: process.env.SESSION_DB_PASSWORD,
    ssl: process.env.SESSION_DB_SSL === "true"
  }
};
