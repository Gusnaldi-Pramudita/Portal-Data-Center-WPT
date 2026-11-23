const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createSessionStore, SESSION_TTL_MS } = require("../../src/services/sessionStore");

test("development session store uses MemoryStore behavior", async () => {
  const result = await createSessionStore({
    isProduction: false,
    sessionDb: {}
  });
  assert.equal(result.type, "memory");
  assert.equal(result.store, undefined);
  await result.close();
});

test("production session store rejects incomplete database configuration", async () => {
  await assert.rejects(
    createSessionStore({
      isProduction: true,
      sessionDb: {
        host: "",
        port: 3306,
        database: "",
        user: "",
        password: ""
      }
    }),
    /Konfigurasi database session produksi tidak lengkap/
  );
});

test("production session policy uses the existing eight-hour TTL", () => {
  assert.equal(SESSION_TTL_MS, 8 * 60 * 60 * 1000);
});
