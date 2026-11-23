const crypto = require("node:crypto");

const CSRF_HEADER = "x-csrf-token";

function generateToken() {
  return crypto.randomBytes(32).toString("base64url");
}

function safeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length &&
    crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function rotateCsrfToken(req) {
  req.session.csrfToken = generateToken();
  return req.session.csrfToken;
}

function issueCsrfToken(req, res) {
  if (!req.session.csrfToken) rotateCsrfToken(req);
  res.json({ csrfToken: req.session.csrfToken });
}

function csrfProtection(req, res, next) {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) return next();

  const sessionToken = req.session?.csrfToken;
  const headerToken = req.get(CSRF_HEADER);
  if (!sessionToken || !headerToken || !safeEqual(sessionToken, headerToken)) {
    return res.status(403).json({
      error: "Permintaan ditolak karena token keamanan tidak valid."
    });
  }
  next();
}

module.exports = {
  generateToken,
  issueCsrfToken,
  rotateCsrfToken,
  csrfProtection
};
