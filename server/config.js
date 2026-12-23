"use strict";

const path = require("node:path");
const crypto = require("node:crypto");

const ROOT_DIR = path.resolve(__dirname, "..");

module.exports = {
  ROOT_DIR,
  PORT: Number(process.env.PORT || 4173),
  HOST: process.env.HOST || "127.0.0.1",
  DB_DRIVER: (process.env.ATOZ_DB_DRIVER || "sqlite").trim().toLowerCase() || "sqlite",
  DB_PATH: process.env.ATOZ_DB_PATH || path.join(ROOT_DIR, "data", "atoz-tukgo.sqlite"),
  DATABASE_URL: process.env.DATABASE_URL || "",
  PG_POOL_MAX: Number(process.env.PG_POOL_MAX || 20),
  PG_SSL: process.env.PG_SSL || "",
  RATE_LIMIT_STORE:
    (process.env.ATOZ_RATE_LIMIT_STORE || "memory").trim().toLowerCase() || "memory",
  LOCATION_MAX_AGE_SECONDS: Number(process.env.LOCATION_MAX_AGE_SECONDS || 60),
  DEFAULT_RADIUS_METERS: Number(process.env.DEFAULT_RADIUS_METERS || 5000),
  MAX_RADIUS_METERS: 50000,
  TOKEN_SECRET:
    process.env.ATOZ_TOKEN_SECRET ||
    crypto.createHash("sha256").update("atoz-tukgo-dev-secret-change-in-prod").digest("hex"),
  TOKEN_TTL_SECONDS: Number(process.env.ATOZ_TOKEN_TTL_SECONDS || 60 * 60 * 12),
  DRIVER_LOGIN_WINDOW_MS: Number(process.env.ATOZ_DRIVER_LOGIN_WINDOW_MS || 60 * 1000),
  DRIVER_LOGIN_MAX_ATTEMPTS: Number(process.env.ATOZ_DRIVER_LOGIN_MAX_ATTEMPTS || 15),
  DRIVER_ID_LOCKOUT_MS: Number(process.env.ATOZ_DRIVER_ID_LOCKOUT_MS || 15 * 60 * 1000),
  DRIVER_ID_MAX_ATTEMPTS: Number(process.env.ATOZ_DRIVER_ID_MAX_ATTEMPTS || 5),
  PIN_CHALLENGE_TTL_MS: Number(process.env.ATOZ_PIN_CHALLENGE_TTL_MS || 15 * 60 * 1000),
  PIN_CHALLENGE_MAX_ATTEMPTS: Number(process.env.ATOZ_PIN_CHALLENGE_MAX_ATTEMPTS || 5),
  TRUST_PROXY: process.env.ATOZ_TRUST_PROXY === "1" || Boolean(process.env.RENDER),
  SMS_WEBHOOK_URL: process.env.ATOZ_SMS_WEBHOOK_URL || "",
};
