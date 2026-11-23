const session = require("express-session");

const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

function validateProductionDatabaseConfig(sessionDb) {
  if (!sessionDb.host || !sessionDb.database || !sessionDb.user ||
    typeof sessionDb.password !== "string" || !sessionDb.password) {
    throw new Error("Konfigurasi database session produksi tidak lengkap.");
  }
  if (!Number.isInteger(sessionDb.port) || sessionDb.port < 1 || sessionDb.port > 65535) {
    throw new Error("Konfigurasi port database session produksi tidak valid.");
  }
}

async function createSessionStore(config) {
  if (!config.isProduction) {
    return { store: undefined, type: "memory", close: async () => {} };
  }

  validateProductionDatabaseConfig(config.sessionDb);
  const MySQLStore = require("express-mysql-session")(session);
  const mysql = require("mysql2/promise");
  const poolOptions = {
    host: config.sessionDb.host,
    port: config.sessionDb.port,
    database: config.sessionDb.database,
    user: config.sessionDb.user,
    password: config.sessionDb.password,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
  };
  if (config.sessionDb.ssl) {
    poolOptions.ssl = { rejectUnauthorized: true };
  }
  const pool = mysql.createPool(poolOptions);
  const options = {
    clearExpired: true,
    checkExpirationInterval: 15 * 60 * 1000,
    expiration: SESSION_TTL_MS,
    createDatabaseTable: false,
    endConnectionOnClose: true,
    schema: {
      tableName: "sessions",
      columnNames: {
        session_id: "session_id",
        expires: "expires",
        data: "data"
      }
    }
  };

  let store;
  try {
    store = new MySQLStore(options, pool);
    await store.onReady();
    await store.connection.execute(
      "SELECT `session_id`, `expires`, `data` FROM `sessions` LIMIT 0"
    );
  } catch (error) {
    if (store) await store.close().catch(() => {});
    throw new Error("Database session produksi tidak dapat diakses.");
  }

  return {
    store,
    type: "mariadb",
    close: () => store.close()
  };
}

module.exports = { createSessionStore, SESSION_TTL_MS };
