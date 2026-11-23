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

test("customer inventory contains only customer-owned items", async () => {
  const response = await environment.request("/api/customer/inventory", {
    headers: { cookie: customerCookie }
  });
  assert.equal(response.status, 200);
  const items = await readJson(response);
  assert.ok(items.length > 0);
  assert.ok(items.every((item) => item.customerId === "usr-client"));
  assert.ok(items.every((item) => item.email === "klien@wpt.local"));
});

test("customer server list contains only customer-owned servers", async () => {
  const response = await environment.request("/api/customer/servers", {
    headers: { cookie: customerCookie }
  });
  assert.equal(response.status, 200);
  const servers = await readJson(response);
  assert.ok(servers.length > 0);
  assert.ok(servers.every((server) => server.customerId === "usr-client"));
});
