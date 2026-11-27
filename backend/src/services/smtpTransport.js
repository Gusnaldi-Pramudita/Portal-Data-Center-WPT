const nodemailer = require("nodemailer");
const { getEmailConfig } = require("./emailSettingsStore");

let transporter;

function isConfigured() {
  if (process.env.NODE_ENV === "test" || process.env.SMTP_DISABLED === "true") {
    resetTransporter();
    return false;
  }
  const { host, user, authType, pass, clientId, clientSecret, refreshToken } = getEmailConfig();
  return Boolean(host && user && (authType === "oauth2" ? clientId && clientSecret && refreshToken : pass));
}

function getTransporter() {
  if (!isConfigured()) return null;
  const config = getEmailConfig();
  if (!transporter) {
    const auth = config.authType === "oauth2"
      ? {
          type: "OAuth2",
          user: config.user,
          clientId: config.clientId,
          clientSecret: config.clientSecret,
          refreshToken: config.refreshToken,
          accessUrl: config.oauthTokenUrl
        }
      : { user: config.user, pass: config.pass };
    transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      requireTLS: config.requireTLS,
      auth
    });
  }
  return transporter;
}

function resetTransporter() {
  const currentTransporter = transporter;
  transporter = null;
  currentTransporter?.close();
}

module.exports = { getTransporter, isConfigured, resetTransporter };
