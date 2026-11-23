const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { after, before, test } = require("node:test");
const {
  createTestEnvironment,
  createSecurityFixtures,
  getCsrfToken,
  login,
  readJson
} = require("../helpers/testEnvironment");

let environment;
let fixtures;
let customerACookie;
let customerBCookie;
let staffAllowedCookie;
let staffDeniedCookie;
let adminCookie;

before(async () => {
  environment = await createTestEnvironment();
  fixtures = createSecurityFixtures();
  const customerALogin = await login(environment, "klien@wpt.local", "WptDemo2026!");
  assert.equal(customerALogin.response.status, 200);
  customerACookie = customerALogin.cookie;

  const customerBLogin = await login(environment, "customer-b@example.test", fixtures.password);
  assert.equal(customerBLogin.response.status, 200);
  customerBCookie = customerBLogin.cookie;

  const staffAllowedLogin = await login(environment, "staff-a-full@example.test", fixtures.password);
  assert.equal(staffAllowedLogin.response.status, 200);
  staffAllowedCookie = staffAllowedLogin.cookie;

  const staffDeniedLogin = await login(environment, "staff-a-denied@example.test", fixtures.password);
  assert.equal(staffDeniedLogin.response.status, 200);
  staffDeniedCookie = staffDeniedLogin.cookie;

  const adminLogin = await login(environment, "admin@wpt.local", "WptDemo2026!");
  assert.equal(adminLogin.response.status, 200);
  adminCookie = adminLogin.cookie;
});

after(async () => {
  await environment.close();
});

async function mutation(environment, cookie, url, body) {
  const bootstrap = await getCsrfToken(environment, cookie);
  return environment.request(url, {
    method: "POST",
    headers: {
      cookie: bootstrap.cookie,
      "content-type": "application/json",
      "x-csrf-token": bootstrap.token
    },
    body: JSON.stringify(body)
  });
}

test("Customer A cannot see Customer B inventory", async () => {
  const response = await environment.request("/api/customer/inventory", {
    headers: { cookie: customerACookie }
  });
  assert.equal(response.status, 200);
  const items = await readJson(response);
  assert.ok(items.every((item) => item.customerId === "usr-client"));
  assert.ok(!items.some((item) => item.id === "ITM-FIXTURE-B"));
});

test("Customer A cannot see Customer B servers", async () => {
  const response = await environment.request("/api/customer/servers", {
    headers: { cookie: customerACookie }
  });
  assert.equal(response.status, 200);
  const servers = await readJson(response);
  assert.ok(servers.every((server) => server.customerId === "usr-client"));
  assert.ok(!servers.some((server) => server.id === "srv-fixture-b"));
});

test("Customer A cannot see Customer B tickets", async () => {
  const response = await environment.request("/api/customer/tickets", {
    headers: { cookie: customerACookie }
  });
  assert.equal(response.status, 200);
  const tickets = await readJson(response);
  assert.ok(tickets.every((ticket) => ticket.customerId === "usr-client"));
  assert.ok(!tickets.some((ticket) => ticket.id === "SHT-FIXTURE-B"));
});

test("Customer A cannot see Customer B arrivals", async () => {
  const response = await environment.request("/api/customer/arrivals", {
    headers: { cookie: customerACookie }
  });
  assert.equal(response.status, 200);
  const arrivals = await readJson(response);
  assert.ok(arrivals.every((arrival) => arrival.customerId === "usr-client"));
  assert.ok(!arrivals.some((arrival) => arrival.id === "ARR-FIXTURE-B"));
});

test("Customer A cannot see Customer B invoices", async () => {
  const response = await environment.request("/api/customer/invoices", {
    headers: { cookie: customerACookie }
  });
  assert.equal(response.status, 200);
  const invoices = await readJson(response);
  assert.ok(invoices.every((invoice) => invoice.customerId === "usr-client"));
  assert.ok(!invoices.some((invoice) => invoice.id === "INV-FIXTURE-B"));
});

test("Customer A dashboard excludes Customer B aggregates", async () => {
  const response = await environment.request("/api/customer/dashboard", {
    headers: { cookie: customerACookie }
  });
  assert.equal(response.status, 200);
  const dashboard = await readJson(response);
  assert.ok(dashboard.servers.every((server) => server.customerId === "usr-client"));
  assert.ok(dashboard.tickets.every((ticket) => ticket.customerId === "usr-client"));
  assert.ok(dashboard.invoices.every((invoice) => invoice.customerId === "usr-client"));
  assert.ok(dashboard.arrivals.every((arrival) => arrival.customerId === "usr-client"));
});

test("Customer A cannot download Customer B invoice PDF", async () => {
  const response = await environment.request("/api/customer/invoices/INV-FIXTURE-B/pdf", {
    headers: { cookie: customerACookie }
  });
  assert.equal(response.status, 404);
});

test("Customer A cannot download Customer B report", async () => {
  fs.mkdirSync(path.dirname(environment.reportsDir), { recursive: true });
  fs.mkdirSync(environment.reportsDir, { recursive: true });
  const reportName = "SHT-FIXTURE-B-private.pdf";
  fs.writeFileSync(path.join(environment.reportsDir, reportName), "fixture");
  const response = await environment.request(`/api/reports/${reportName}`, {
    headers: { cookie: customerACookie }
  });
  assert.equal(response.status === 403 || response.status === 404, true);
});

test("Customer A cannot move Customer B inventory item", async () => {
  const response = await mutation(environment, customerACookie, "/api/customer/inventory", {
    direction: "Keluar",
    itemId: "ITM-FIXTURE-B",
    pic: "Unauthorized",
    location: "Outside",
    plannedDate: "2099-01-01",
    notes: "Cross-customer mutation attempt"
  });
  assert.equal(response.status, 400);
});

test("Customer staff denied permission cannot access servers", async () => {
  const response = await environment.request("/api/customer/servers", {
    headers: { cookie: staffDeniedCookie }
  });
  assert.equal(response.status, 403);
});

test("Customer staff denied permission cannot access invoices", async () => {
  const response = await environment.request("/api/customer/invoices", {
    headers: { cookie: staffDeniedCookie }
  });
  assert.equal(response.status, 403);
});

test("Customer staff denied permission cannot manage staff", async () => {
  const response = await environment.request("/api/customer/staff", {
    headers: { cookie: staffDeniedCookie }
  });
  assert.equal(response.status, 403);
});

test("Customer staff denied ticket permission cannot access tickets", async () => {
  const response = await environment.request("/api/customer/tickets", {
    headers: { cookie: staffDeniedCookie }
  });
  assert.equal(response.status, 403);
});

test("Customer staff denied permission cannot create arrival requests", async () => {
  const response = await mutation(environment, staffDeniedCookie, "/api/customer/arrivals", {
    visitorName: "Unauthorized",
    visitorCompany: "Fixture",
    visitorEmail: "unauthorized@example.test",
    visitorPhone: "08123456789",
    visitAt: "2099-01-01T10:00",
    durationHours: 1,
    visitorCount: 1,
    companionNames: "",
    location: "DC",
    purpose: "Fixture",
    equipment: "",
    notes: ""
  });
  assert.equal(response.status, 403);
});

test("Customer staff cannot manage Customer B staff", async () => {
  const bootstrap = await getCsrfToken(environment, staffAllowedCookie);
  const response = await environment.request(`/api/customer/staff/${fixtures.staffBId}`, {
    method: "PATCH",
    headers: {
      cookie: bootstrap.cookie,
      "content-type": "application/json",
      "x-csrf-token": bootstrap.token
    },
    body: JSON.stringify({ name: "Escalated Staff B" })
  });
  assert.equal(response.status, 403);
});

test("Customer staff cannot grant permission beyond the owner", async () => {
  const bootstrap = await getCsrfToken(environment, staffAllowedCookie);
  const response = await environment.request("/api/customer/staff", {
    method: "POST",
    headers: {
      cookie: bootstrap.cookie,
      "content-type": "application/json",
      "x-csrf-token": bootstrap.token
    },
    body: JSON.stringify({
      name: "Unauthorized Staff",
      email: "unauthorized-staff@example.test",
      password: "FixturePassword123!",
      permissions: {
        servers: true,
        tickets: true,
        requestSmartHands: true,
        requestInventory: true,
        invoices: true,
        arrivalRequests: true
      }
    })
  });
  assert.equal(response.status, 403);
});

test("Pending customer login is rejected", async () => {
  const loginResult = await login(environment, "pending@example.test", fixtures.password);
  assert.equal(loginResult.response.status, 403);
});

test("Rejected customer login is rejected", async () => {
  const loginResult = await login(environment, "rejected@example.test", fixtures.password);
  assert.equal(loginResult.response.status, 403);
});

test("Customer cannot access internal routes", async () => {
  const response = await environment.request("/api/internal/users", {
    headers: { cookie: customerACookie }
  });
  assert.equal(response.status, 403);
});

test("Customer staff cannot escalate role through user management route", async () => {
  const bootstrap = await getCsrfToken(environment, staffAllowedCookie);
  const response = await environment.request(`/api/internal/users/${fixtures.staffAllowedId}`, {
    method: "PATCH",
    headers: {
      cookie: bootstrap.cookie,
      "content-type": "application/json",
      "x-csrf-token": bootstrap.token
    },
    body: JSON.stringify({ role: "admin" })
  });
  assert.equal(response.status, 403);
});
