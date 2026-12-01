const store = new Map();
const CLEANUP_INTERVAL_MS = 60 * 1000;
let nextCleanupAt = 0;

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
  const maxIpAttempts = maxAttempts * 10;

  function getEntry(key, now) {
    let entry = store.get(key);
    if (!entry || entry.expiresAt <= now) {
      entry = { failures: 0, expiresAt: now + windowMs };
      store.set(key, entry);
    }
    return entry;
  }

  return function loginRateLimit(req, res, next) {
    const ip = req.ip || req.socket?.remoteAddress || "unknown";
    const email = String(req.body?.email || "").trim().toLowerCase().slice(0, 254);
    const key = `credential:${ip}\u0000${email}`;
    const ipKey = `ip:${ip}`;
    const now = Date.now();
    if (now >= nextCleanupAt) {
      for (const [bucketKey, bucket] of store) {
        if (bucket.expiresAt <= now) store.delete(bucketKey);
      }
      nextCleanupAt = now + CLEANUP_INTERVAL_MS;
    }
    const ipEntry = getEntry(ipKey, now);

    if (ipEntry.failures >= maxIpAttempts) {
      const retryAfterSeconds = Math.max(1, Math.ceil((ipEntry.expiresAt - now) / 1000));
      res.setHeader("RateLimit-Limit", String(maxIpAttempts));
      res.setHeader("RateLimit-Remaining", "0");
      res.setHeader("RateLimit-Reset", String(Math.ceil(ipEntry.expiresAt / 1000)));
      res.setHeader("Retry-After", String(retryAfterSeconds));
      return res.status(429).json({
        error: "Terlalu banyak percobaan login. Silakan coba lagi nanti."
      });
    }

    const entry = getEntry(key, now);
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
      if (res.statusCode === 200) {
        store.delete(key);
        const currentIp = store.get(ipKey);
        if (currentIp?.failures === 0) store.delete(ipKey);
      } else if (res.statusCode === 401 || res.statusCode === 403) {
        const finishedAt = Date.now();
        if (!current || current.expiresAt <= finishedAt) {
          store.set(key, { failures: 1, expiresAt: finishedAt + windowMs });
        } else {
          current.failures += 1;
        }
        const currentIp = store.get(ipKey);
        if (!currentIp || currentIp.expiresAt <= finishedAt) {
          store.set(ipKey, { failures: 1, expiresAt: finishedAt + windowMs });
        } else {
          currentIp.failures += 1;
        }
      } else {
        if (current?.failures === 0) store.delete(key);
        const currentIp = store.get(ipKey);
        if (currentIp?.failures === 0) store.delete(ipKey);
      }
    });

    next();
  };
}

const loginRateLimit = createLoginRateLimiter();

function resetLoginRateLimiter() {
  store.clear();
  nextCleanupAt = 0;
}

module.exports = {
  createLoginRateLimiter,
  loginRateLimit,
  resetLoginRateLimiter
};
