const store = new Map();

function positiveInteger(value, fallback) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function createLoginRateLimiter(options = {}) {
  const maxAttempts = positiveInteger(
    options.maxAttempts ?? process.env.LOGIN_RATE_LIMIT_MAX,
    10
  );
  const windowMs = positiveInteger(
    options.windowMs ?? process.env.LOGIN_RATE_LIMIT_WINDOW_MS,
    15 * 60 * 1000
  );

  return function loginRateLimit(req, res, next) {
    const key = req.ip || req.socket?.remoteAddress || "unknown";
    const now = Date.now();
    let entry = store.get(key);

    if (!entry || entry.expiresAt <= now) {
      entry = { failures: 0, expiresAt: now + windowMs };
      store.set(key, entry);
    }

    res.setHeader("RateLimit-Limit", String(maxAttempts));
    res.setHeader("RateLimit-Remaining", String(Math.max(0, maxAttempts - entry.failures)));
    res.setHeader("RateLimit-Reset", String(Math.ceil(entry.expiresAt / 1000)));

    if (entry.failures >= maxAttempts) {
      const retryAfterSeconds = Math.max(1, Math.ceil((entry.expiresAt - now) / 1000));
      res.setHeader("Retry-After", String(retryAfterSeconds));
      return res.status(429).json({
        error: "Terlalu banyak percobaan login. Silakan coba lagi nanti."
      });
    }

    res.on("finish", () => {
      const current = store.get(key);
      if (!current || current.expiresAt <= Date.now()) {
        if (res.statusCode === 401 || res.statusCode === 403) {
          store.set(key, { failures: 1, expiresAt: Date.now() + windowMs });
        }
        return;
      }

      if (res.statusCode === 200) {
        store.delete(key);
      } else if (res.statusCode === 401 || res.statusCode === 403) {
        current.failures += 1;
      }
    });

    next();
  };
}

const loginRateLimit = createLoginRateLimiter();

function resetLoginRateLimiter() {
  store.clear();
}

module.exports = {
  createLoginRateLimiter,
  loginRateLimit,
  resetLoginRateLimiter
};
