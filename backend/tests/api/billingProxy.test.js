const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const http = require("node:http");
const { after, before, test } = require("node:test");
const { createTestEnvironment, getCsrfToken, login, readJson } = require("../helpers/testEnvironment");
const env = require("../../src/config/env");

let environment;
let customerCookie;
let adminCookie;
let mockServer;
let mockPort;
let lastCapturedHeaders = null;
const originalBillingApi = { ...env.billingApi };
const SHARED_SECRET = "express-laravel-test-secret";

before(async () => {
  mockServer = http.createServer((req, res) => {
    lastCapturedHeaders = req.headers;
    if (req.url === "/api/billing/summary" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ data: { total_customers: 3, active_customers: 2 } }));
      return;
    }
    if (req.url === "/api/billing/invoices/42/pdf" && req.method === "GET") {
      res.writeHead(200, {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="INV-202612-0001.pdf"'
      });
      res.end(Buffer.from("%PDF-1.4\n%WPTech-Test\n"));
      return;
    }
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ message: "Not found" }));
  });

  await new Promise((resolve) => {
    mockServer.listen(0, "127.0.0.1", () => {
      mockPort = mockServer.address().port;
      resolve();
    });
  });

  environment = await createTestEnvironment();
  const customerLogin = await login(environment, "klien@wpt.local", "WptDemo2026!");
  assert.equal(customerLogin.response.status, 200);
  customerCookie = customerLogin.cookie;

  const adminLogin = await login(environment, "admin@wpt.local", "WptDemo2026!");
  assert.equal(adminLogin.response.status, 200);
  adminCookie = adminLogin.cookie;
});

after(async () => {
  env.billingApi = originalBillingApi;
  await environment.close();
  await new Promise((resolve) => mockServer.close(resolve));
});

test("unauthenticated and client users cannot access internal billing proxy", async () => {
  const unauthRes = await environment.request("/api/internal/billing/summary");
  assert.equal(unauthRes.status, 401);

  const clientRes = await environment.request("/api/internal/billing/summary", {
    headers: { cookie: customerCookie }
  });
  assert.equal(clientRes.status, 403);
});

test("admin gets 503 when Laravel billing bridge is not configured", async () => {
  env.billingApi = { url: "", sharedSecret: "", timeoutMs: 5000 };
  const res = await environment.request("/api/internal/billing/summary", {
    headers: { cookie: adminCookie }
  });
  assert.equal(res.status, 503);
});

test("admin request forwards signed HMAC headers and streams private PDF", async () => {
  env.billingApi = {
    url: `http://127.0.0.1:${mockPort}`,
    sharedSecret: SHARED_SECRET,
    timeoutMs: 5000
  };

  const sumRes = await environment.request("/api/internal/billing/summary", {
    headers: { cookie: adminCookie }
  });
  assert.equal(sumRes.status, 200);
  const body = await readJson(sumRes);
  assert.equal(body.data.total_customers, 3);

  assert.ok(lastCapturedHeaders["x-wpt-actor-id"]);
  assert.equal(lastCapturedHeaders["x-wpt-actor-email"], "admin@wpt.local");
  assert.equal(lastCapturedHeaders["x-wpt-actor-role"], "admin");
  const ts = lastCapturedHeaders["x-wpt-actor-timestamp"];
  const expectedPayload = `${ts}|${lastCapturedHeaders["x-wpt-actor-id"]}|admin@wpt.local|admin`;
  const expectedSig = crypto.createHmac("sha256", SHARED_SECRET).update(expectedPayload).digest("hex");
  assert.equal(lastCapturedHeaders["x-wpt-signature"], expectedSig);

  const pdfRes = await environment.request("/api/internal/billing/invoices/42/pdf", {
    headers: { cookie: adminCookie }
  });
  assert.equal(pdfRes.status, 200);
  assert.equal(pdfRes.headers.get("content-type"), "application/pdf");
  const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
  assert.ok(pdfBuf.toString("utf8").startsWith("%PDF-1.4"));
});

test("POST mutation requires valid CSRF token for admin", async () => {
  env.billingApi = {
    url: `http://127.0.0.1:${mockPort}`,
    sharedSecret: SHARED_SECRET,
    timeoutMs: 5000
  };
  const csrf = await getCsrfToken(environment, adminCookie);
  const res = await environment.request("/api/internal/billing/customers", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-csrf-token": csrf.token,
      cookie: csrf.cookie
    },
    body: JSON.stringify({ code: "TEST", name: "Test" })
  });
  // Reaches upstream mock (404 from mockServer) rather than failing CSRF/auth
  assert.equal(res.status, 404);
});
