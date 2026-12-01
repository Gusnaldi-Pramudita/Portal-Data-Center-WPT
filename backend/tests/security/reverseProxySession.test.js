const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const { after, before, test } = require("node:test");
const session = require("express-session");
const { createTestEnvironment, readJson } = require("../helpers/testEnvironment");

let environment;
let config;
let resetLoginRateLimiter;
let originalProduction;
let originalTrustProxy;
const backendRoot = path.resolve(__dirname, "../..");

before(async () => {
  environment = await createTestEnvironment();
  config = require("../../src/config/env");
  ({ resetLoginRateLimiter } = require("../../src/middlewares/loginRateLimit"));
  originalProduction = config.isProduction;
  originalTrustProxy = config.trustProxy;
});

after(async () => {
  config.isProduction = originalProduction;
  config.trustProxy = originalTrustProxy;
  await environment.close();
});

async function withProductionApp(trustProxy, callback) {
  config.isProduction = true;
  config.trustProxy = trustProxy;
  const { createApp } = require("../../src/server");
  const app = createApp({ store: new session.MemoryStore() });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  try {
    await callback({
      app,
      request: (url, options = {}) => fetch(`http://127.0.0.1:${server.address().port}${url}`, options)
    });
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

function sessionCookie(response) {
  const cookies = response.headers.getSetCookie
    ? response.headers.getSetCookie()
    : [response.headers.get("set-cookie")].filter(Boolean);
  return cookies.find((cookie) => cookie.startsWith("wpt.sid=")) || "";
}

function cookieValue(setCookie) {
  return setCookie.split(";")[0];
}

test("TRUST_PROXY is disabled by default and rejects trust-all settings", () => {
  const script = 'process.stdout.write(JSON.stringify(require("./src/config/env").trustProxy))';
  const defaults = spawnSync(process.execPath, ["-e", script], {
    cwd: backendRoot,
    env: { ...process.env, NODE_ENV: "test", TRUST_PROXY: "" },
    encoding: "utf8"
  });
  assert.equal(defaults.status, 0, defaults.stderr);
  assert.equal(defaults.stdout, "false");

  const trustedIp = spawnSync(process.execPath, ["-e", script], {
    cwd: backendRoot,
    env: { ...process.env, NODE_ENV: "test", TRUST_PROXY: "192.0.2.10" },
    encoding: "utf8"
  });
  assert.equal(trustedIp.status, 0, trustedIp.stderr);
  assert.equal(trustedIp.stdout, '"192.0.2.10"');

  const trustAll = spawnSync(process.execPath, ["-e", script], {
    cwd: backendRoot,
    env: { ...process.env, NODE_ENV: "test", TRUST_PROXY: "true" },
    encoding: "utf8"
  });
  assert.notEqual(trustAll.status, 0);
  assert.match(trustAll.stderr, /TRUST_PROXY harus false/);
});

test("default configuration does not trust forwarded protocol headers", async () => {
  assert.equal(config.trustProxy, false);
  await withProductionApp(config.trustProxy, async ({ app, request }) => {
    assert.equal(app.get("trust proxy"), false);
    const response = await request("/api/auth/csrf", {
      headers: { "x-forwarded-proto": "https" }
    });
    assert.equal(response.status, 200);
    assert.equal(sessionCookie(response), "");
  });
});

test("trusted HTTPS proxy preserves secure session and CSRF through login", async () => {
  resetLoginRateLimiter();
  await withProductionApp("127.0.0.1", async ({ app, request }) => {
    assert.equal(app.get("trust proxy"), "127.0.0.1");
    const bootstrap = await request("/api/auth/csrf", {
      headers: { "x-forwarded-proto": "https" }
    });
    assert.equal(bootstrap.status, 200);
    const bootstrapCookie = sessionCookie(bootstrap);
    assert.match(bootstrapCookie, /;\s*Secure/i);
    assert.match(bootstrapCookie, /;\s*HttpOnly/i);
    assert.match(bootstrapCookie, /;\s*SameSite=Strict/i);
    const csrf = await readJson(bootstrap);
    const cookie = cookieValue(bootstrapCookie);

    const missingCsrf = await request("/api/auth/login", {
      method: "POST",
      headers: { cookie, "x-forwarded-proto": "https", "content-type": "application/json" },
      body: JSON.stringify({ email: "admin@wpt.local", password: "WptDemo2026!" })
    });
    assert.equal(missingCsrf.status, 403);

    const invalidCsrf = await request("/api/auth/login", {
      method: "POST",
      headers: { cookie, "x-forwarded-proto": "https", "x-csrf-token": "invalid", "content-type": "application/json" },
      body: JSON.stringify({ email: "admin@wpt.local", password: "WptDemo2026!" })
    });
    assert.equal(invalidCsrf.status, 403);

    const login = await request("/api/auth/login", {
      method: "POST",
      headers: { cookie, "x-forwarded-proto": "https", "x-csrf-token": csrf.csrfToken, "content-type": "application/json" },
      body: JSON.stringify({ email: "admin@wpt.local", password: "WptDemo2026!" })
    });
    assert.equal(login.status, 200);
    const loginCookie = sessionCookie(login);
    assert.match(loginCookie, /;\s*Secure/i);
    assert.match(loginCookie, /;\s*HttpOnly/i);
    assert.match(loginCookie, /;\s*SameSite=Strict/i);
    const authenticatedCookie = cookieValue(loginCookie);

    const csrfAfterLogin = await request("/api/auth/csrf", {
      headers: { cookie: authenticatedCookie, "x-forwarded-proto": "https" }
    });
    assert.equal(csrfAfterLogin.status, 200);
    assert.ok((await readJson(csrfAfterLogin)).csrfToken);
    const current = await request("/api/auth/me", {
      headers: { cookie: authenticatedCookie, "x-forwarded-proto": "https" }
    });
    assert.equal(current.status, 200);
    assert.equal((await readJson(current)).user.email, "admin@wpt.local");
  });
});

test("production secure cookie is withheld without a trusted HTTPS context", async () => {
  await withProductionApp("127.0.0.1", async ({ request }) => {
    const response = await request("/api/auth/csrf");
    assert.equal(response.status, 200);
    assert.equal(sessionCookie(response), "");
  });
});

test("untrusted direct peer cannot assert HTTPS using forwarded headers", async () => {
  await withProductionApp("192.0.2.10", async ({ request }) => {
    const response = await request("/api/auth/csrf", {
      headers: { "x-forwarded-proto": "https" }
    });
    assert.equal(response.status, 200);
    assert.equal(sessionCookie(response), "");
  });
});
