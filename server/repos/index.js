"use strict";

const { createSqliteStore } = require("./sqlite");
const { createPostgresStore, createPostgresPool, initPostgresSchema } = require("./postgres");
const { createInMemoryRateLimiter } = require("./rate-limiter");

function resolveDbDriver(driverValue) {
  const raw =
    driverValue !== undefined && driverValue !== null
      ? String(driverValue).trim().toLowerCase()
      : "";
  return raw || "sqlite";
}

function assertSupportedDbDriver(driverValue) {
  const driver = resolveDbDriver(driverValue);
  if (driver !== "sqlite" && driver !== "postgres") {
    throw new Error(
      `Unsupported ATOZ_DB_DRIVER="${driverValue}". Supported drivers: "sqlite" (default), "postgres".`
    );
  }
  return driver;
}

function resolveRateLimitStore(storeValue) {
  const raw =
    storeValue !== undefined && storeValue !== null
      ? String(storeValue).trim().toLowerCase()
      : "";
  return raw || "memory";
}

function createStore({ db = null, pgPool = null, config = {} }) {
  const driver = assertSupportedDbDriver(
    config.DB_DRIVER !== undefined ? config.DB_DRIVER : process.env.ATOZ_DB_DRIVER
  );
  if (driver === "sqlite") {
    return createSqliteStore({ db });
  }
  if (driver === "postgres") {
    if (!pgPool) {
      throw new Error("PostgreSQL driver selected (ATOZ_DB_DRIVER=postgres) requires a pgPool instance.");
    }
    return createPostgresStore({ pool: pgPool });
  }
  throw new Error(`Unsupported database driver: ${driver}`);
}

function createRateLimiter({ config = {} } = {}) {
  const storeName = resolveRateLimitStore(
    config.RATE_LIMIT_STORE !== undefined
      ? config.RATE_LIMIT_STORE
      : process.env.ATOZ_RATE_LIMIT_STORE
  );
  if (storeName !== "memory") {
    throw new Error(
      `Unsupported ATOZ_RATE_LIMIT_STORE="${storeName}". Only "memory" is supported currently.`
    );
  }

  return createInMemoryRateLimiter({
    loginWindowMs: config.DRIVER_LOGIN_WINDOW_MS || 60000,
    loginMaxAttempts: config.DRIVER_LOGIN_MAX_ATTEMPTS || 15,
    idLockoutMs: config.DRIVER_ID_LOCKOUT_MS || 15 * 60 * 1000,
    idMaxAttempts: config.DRIVER_ID_MAX_ATTEMPTS || 5,
  });
}

module.exports = {
  resolveDbDriver,
  assertSupportedDbDriver,
  resolveRateLimitStore,
  createStore,
  createPostgresStore,
  createPostgresPool,
  initPostgresSchema,
  createRateLimiter,
};
