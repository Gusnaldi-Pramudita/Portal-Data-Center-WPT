const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const { after, before, test } = require("node:test");
const { createTestEnvironment } = require("../helpers/testEnvironment");

let environment;
let productionDataBefore;

before(async () => {
  environment = await createTestEnvironment();
  productionDataBefore = await fs.readFile(environment.productionDataFile);
});

after(async () => {
  await environment.close();
});

test("test app uses temporary data and report paths", async () => {
  assert.notEqual(environment.dataFile, environment.productionDataFile);
  assert.match(environment.dataFile, /wpt-backend-test-[^\\]+\\portal\.json$/);
  assert.match(environment.reportsDir, /wpt-backend-test-[^\\]+\\reports$/);
  assert.ok(await fs.stat(environment.dataFile));
});

test("test requests do not modify production portal data", async () => {
  const response = await environment.request("/api/auth/me");
  assert.equal(response.status, 200);
  assert.deepEqual(await fs.readFile(environment.productionDataFile), productionDataBefore);
});
