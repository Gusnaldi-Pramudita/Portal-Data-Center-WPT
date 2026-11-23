const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const { createTestEnvironment, getSessionCookie, readJson } = require("../helpers/testEnvironment");

let environment;
let customerCookie;

before(async () => {
  environment = await createTestEnvironment();
  const response = await environment.request("/api/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "klien@wpt.local", password: "WptDemo2026!" })
  });
  assert.equal(response.status, 200);
  customerCookie = getSessionCookie(response);
});

after(async () => {
  await environment.close();
});

test("protected endpoint rejects unauthenticated requests", async () => {
  const response = await environment.request("/api/internal/dashboard");
  assert.equal(response.status, 401);
  assert.equal((await readJson(response)).error, "Silakan masuk untuk melanjutkan.");
});

test("customer session cannot access internal portal", async () => {
  const response = await environment.request("/api/internal/dashboard", {
    headers: { cookie: customerCookie }
  });
  assert.equal(response.status, 403);
  assert.equal((await readJson(response)).error, "Portal ini hanya tersedia untuk tim internal WPT.");
});

test("customer session can access its customer dashboard", async () => {
  const response = await environment.request("/api/customer/dashboard", {
    headers: { cookie: customerCookie }
  });
  assert.equal(response.status, 200);
  const body = await readJson(response);
  assert.deepEqual(body.permissions, {
    servers: true,
    tickets: true,
    requestSmartHands: true,
    requestInventory: true,
    invoices: true,
    arrivalRequests: true,
    manageStaff: true
  });
});
