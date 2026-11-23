const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const { createTestEnvironment, getSessionCookie, readJson } = require("../helpers/testEnvironment");

let environment;
let customerCookie;
let adminCookie;

before(async () => {
  environment = await createTestEnvironment();
  const response = await environment.request("/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "klien@wpt.local", password: "WptDemo2026!" })
  });
  assert.equal(response.status, 200);
  customerCookie = getSessionCookie(response);
  const adminResponse = await environment.request("/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "admin@wpt.local", password: "WptDemo2026!" })
  });
  assert.equal(adminResponse.status, 200);
  adminCookie = getSessionCookie(adminResponse);
});

after(async () => {
  await environment.close();
});

test("invalid credentials do not create an authenticated session", async () => {
  const response = await environment.request("/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "klien@wpt.local", password: "wrong-password" })
  });
  assert.equal(response.status, 401);
  assert.equal((await readJson(response)).error, "Email atau kata sandi tidak sesuai.");
});

test("customer ticket validation rejects incomplete JSON", async () => {
  const response = await environment.request("/api/customer/tickets", {
    method: "POST",
    headers: { cookie: customerCookie, "content-type": "application/json" },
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
