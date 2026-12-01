const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const { createTestEnvironment, getCsrfToken, login, readJson } = require("../helpers/testEnvironment");

let environment;
let customerCookie;
let adminCookie;

before(async () => {
  environment = await createTestEnvironment();
  const customerLogin = await login(environment, "klien@wpt.local", "WptDemo2026!");
  assert.equal(customerLogin.response.status, 200);
  customerCookie = customerLogin.cookie;
  const adminLogin = await login(environment, "admin@wpt.local", "WptDemo2026!");
  assert.equal(adminLogin.response.status, 200);
  adminCookie = adminLogin.cookie;
});

after(async () => {
  await environment.close();
});

test("invalid credentials do not create an authenticated session", async () => {
  const bootstrap = await getCsrfToken(environment);
  const response = await environment.request("/api/auth/login", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-csrf-token": bootstrap.token,
      cookie: bootstrap.cookie
    },
    body: JSON.stringify({ email: "klien@wpt.local", password: "wrong-password" })
  });
  assert.equal(response.status, 401);
  assert.equal((await readJson(response)).error, "Email atau kata sandi tidak sesuai.");
});

test("valid login remains successful under the limiter", async () => {
  const { resetLoginRateLimiter } = require("../../src/middlewares/loginRateLimit");
  resetLoginRateLimiter();
  const bootstrap = await getCsrfToken(environment);
  const response = await environment.request("/api/auth/login", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-csrf-token": bootstrap.token,
      cookie: bootstrap.cookie
    },
    body: JSON.stringify({ email: "klien@wpt.local", password: "WptDemo2026!" })
  });
  assert.equal(response.status, 200);
  assert.ok((await readJson(response)).user);
});

test("repeated invalid login attempts return HTTP 429", async () => {
  const { resetLoginRateLimiter } = require("../../src/middlewares/loginRateLimit");
  resetLoginRateLimiter();
  const bootstrap = await getCsrfToken(environment);

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await environment.request("/api/auth/login", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-csrf-token": bootstrap.token,
        cookie: bootstrap.cookie
      },
      body: JSON.stringify({ email: "klien@wpt.local", password: "wrong-password" })
    });
    assert.equal(response.status, 401);
  }

  const limited = await environment.request("/api/auth/login", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-csrf-token": bootstrap.token,
      cookie: bootstrap.cookie
    },
    body: JSON.stringify({ email: "klien@wpt.local", password: "wrong-password" })
  });
  assert.equal(limited.status, 429);
  assert.ok(limited.headers.get("retry-after"));
  assert.equal(
    (await readJson(limited)).error,
    "Terlalu banyak percobaan login. Silakan coba lagi nanti."
  );
});

test("failed attempts for one customer do not lock out another user behind the same IP", async () => {
  const { resetLoginRateLimiter } = require("../../src/middlewares/loginRateLimit");
  resetLoginRateLimiter();
  const bootstrap = await getCsrfToken(environment);

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await environment.request("/api/auth/login", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-csrf-token": bootstrap.token,
        cookie: bootstrap.cookie
      },
      body: JSON.stringify({ email: "klien@wpt.local", password: "wrong-password" })
    });
    assert.equal(response.status, 401);
  }

  const otherUser = await environment.request("/api/auth/login", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-csrf-token": bootstrap.token,
      cookie: bootstrap.cookie
    },
    body: JSON.stringify({ email: "admin@wpt.local", password: "WptDemo2026!" })
  });
  assert.equal(otherUser.status, 200);
});

test("per-IP aggregate ceiling limits credential spraying without the per-account threshold", async () => {
  const { resetLoginRateLimiter } = require("../../src/middlewares/loginRateLimit");
  resetLoginRateLimiter();
  const bootstrap = await getCsrfToken(environment);

  for (let attempt = 0; attempt < 30; attempt += 1) {
    const response = await environment.request("/api/auth/login", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-csrf-token": bootstrap.token,
        cookie: bootstrap.cookie
      },
      body: JSON.stringify({ email: `spray-${attempt}@example.test`, password: "wrong-password" })
    });
    assert.equal(response.status, 401);
  }

  const limited = await environment.request("/api/auth/login", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-csrf-token": bootstrap.token,
      cookie: bootstrap.cookie
    },
    body: JSON.stringify({ email: "admin@wpt.local", password: "WptDemo2026!" })
  });
  assert.equal(limited.status, 429);
});

test("rate limiter does not affect unrelated endpoints", async () => {
  const response = await environment.request("/api/auth/me");
  assert.equal(response.status, 200);
});

test("resetting the test limiter allows login attempts again", async () => {
  const { resetLoginRateLimiter } = require("../../src/middlewares/loginRateLimit");
  resetLoginRateLimiter();
  const bootstrap = await getCsrfToken(environment);
  const response = await environment.request("/api/auth/login", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-csrf-token": bootstrap.token,
      cookie: bootstrap.cookie
    },
    body: JSON.stringify({ email: "klien@wpt.local", password: "wrong-password" })
  });
  assert.equal(response.status, 401);
});

test("customer ticket validation rejects incomplete JSON", async () => {
  const bootstrap = await getCsrfToken(environment, customerCookie);
  const response = await environment.request("/api/customer/tickets", {
    method: "POST",
    headers: {
      cookie: bootstrap.cookie,
      "content-type": "application/json",
      "x-csrf-token": bootstrap.token
    },
    body: JSON.stringify({})
  });
  assert.equal(response.status, 400);
  assert.equal((await readJson(response)).error, "Judul, deskripsi, dan lokasi wajib diisi.");
});

test("unknown API endpoint returns JSON 404", async () => {
  const response = await environment.request("/api/not-a-real-endpoint", {
    headers: { cookie: adminCookie }
  });
  assert.equal(response.status, 404);
  assert.equal((await readJson(response)).error, "Endpoint tidak ditemukan.");
});

test("SMTP transport is disabled in test mode", () => {
  const { isConfigured } = require("../../src/services/smtpTransport");
  assert.equal(isConfigured(), false);
});

test("protected POST without CSRF token is rejected", async () => {
  const response = await environment.request("/api/customer/tickets", {
    method: "POST",
    headers: { cookie: customerCookie, "content-type": "application/json" },
    body: JSON.stringify({ title: "Tes", description: "Tes", location: "A-01", priority: "Normal" })
  });
  assert.equal(response.status, 403);
  assert.equal((await readJson(response)).error, "Permintaan ditolak karena token keamanan tidak valid.");
});

test("protected PATCH without CSRF token is rejected", async () => {
  const response = await environment.request("/api/internal/cabinet/not-found", {
    method: "PATCH",
    headers: { cookie: adminCookie, "content-type": "application/json" },
    body: JSON.stringify({ name: "A-99" })
  });
  assert.equal(response.status, 403);
});

test("invalid CSRF token is rejected", async () => {
  const response = await environment.request("/api/customer/tickets", {
    method: "POST",
    headers: {
      cookie: customerCookie,
      "content-type": "application/json",
      "x-csrf-token": "invalid-token"
    },
    body: JSON.stringify({ title: "Tes", description: "Tes", location: "A-01", priority: "Normal" })
  });
  assert.equal(response.status, 403);
});

test("valid CSRF token succeeds with authenticated customer", async () => {
  const bootstrap = await getCsrfToken(environment, customerCookie);
  const response = await environment.request("/api/customer/tickets", {
    method: "POST",
    headers: {
      cookie: bootstrap.cookie,
      "content-type": "application/json",
      "x-csrf-token": bootstrap.token
    },
    body: JSON.stringify({ title: "Tes", description: "Tes", location: "A-01", priority: "Normal" })
  });
  assert.equal(response.status, 201);
});

test("CSRF tokens from separate sessions cannot be interchanged", async () => {
  const bootstrapA = await getCsrfToken(environment);
  const bootstrapB = await getCsrfToken(environment);
  const response = await environment.request("/api/auth/logout", {
    method: "POST",
    headers: {
      cookie: bootstrapA.cookie,
      "content-type": "application/json",
      "x-csrf-token": bootstrapB.token
    }
  });
  assert.equal(response.status, 403);
});

test("registration works with the CSRF bootstrap flow", async () => {
  const bootstrap = await getCsrfToken(environment);
  const response = await environment.request("/api/auth/register", {
    method: "POST",
    headers: {
      cookie: bootstrap.cookie,
      "content-type": "application/json",
      "x-csrf-token": bootstrap.token
    },
    body: JSON.stringify({
      name: "CSRF Test User",
      company: "CSRF Test Company",
      email: "csrf-test@example.com",
      password: "TestPassword123!"
    })
  });
  assert.equal(response.status, 201);
});

test("logout invalidates the session", async () => {
  const loggedIn = await login(environment, "klien@wpt.local", "WptDemo2026!");
  assert.equal(loggedIn.response.status, 200);
  const bootstrap = await getCsrfToken(environment, loggedIn.cookie);
  const logout = await environment.request("/api/auth/logout", {
    method: "POST",
    headers: {
      cookie: bootstrap.cookie,
      "content-type": "application/json",
      "x-csrf-token": bootstrap.token
    }
  });
  assert.equal(logout.status, 200);

  const me = await environment.request("/api/auth/me", {
    headers: { cookie: bootstrap.cookie }
  });
  assert.equal(me.status, 200);
  assert.equal((await readJson(me)).user, null);
});

test("changing an account password invalidates its existing session", async () => {
  const { resetLoginRateLimiter } = require("../../src/middlewares/loginRateLimit");
  resetLoginRateLimiter();
  const customerLogin = await login(environment, "klien@wpt.local", "WptDemo2026!");
  assert.equal(customerLogin.response.status, 200);

  const usersResponse = await environment.request("/api/internal/users", {
    headers: { cookie: adminCookie }
  });
  assert.equal(usersResponse.status, 200);
  const customer = (await readJson(usersResponse)).find((user) => user.email === "klien@wpt.local");
  assert.ok(customer);

  const bootstrap = await getCsrfToken(environment, adminCookie);
  const update = await environment.request(`/api/internal/users/${customer.id}`, {
    method: "PATCH",
    headers: {
      cookie: bootstrap.cookie,
      "content-type": "application/json",
      "x-csrf-token": bootstrap.token
    },
    body: JSON.stringify({ password: "ChangedFixturePassword2026!" })
  });
  assert.equal(update.status, 200);

  const me = await environment.request("/api/auth/me", {
    headers: { cookie: customerLogin.cookie }
  });
  assert.equal(me.status, 200);
  assert.equal((await readJson(me)).user, null);

  const protectedRequest = await environment.request("/api/customer/dashboard", {
    headers: { cookie: customerLogin.cookie }
  });
  assert.equal(protectedRequest.status, 401);
});
