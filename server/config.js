"use strict";

const path = require("node:path");
const crypto = require("node:crypto");

const ROOT_DIR = path.resolve(__dirname, "..");

module.exports = {
  ROOT_DIR,
  PORT: Number(process.env.PORT || 4173),
  HOST: process.env.HOST || "127.0.0.1",
  DB_PATH: process.env.ATOZ_DB_PATH || path.join(ROOT_DIR, "data", "atoz-tukgo.sqlite"),
  LOCATION_MAX_AGE_SECONDS: Number(process.env.LOCATION_MAX_AGE_SECONDS || 60),
  DEFAULT_RADIUS_METERS: Number(process.env.DEFAULT_RADIUS_METERS || 5000),
  MAX_RADIUS_METERS: 50000,
  TOKEN_SECRET:
    process.env.ATOZ_TOKEN_SECRET ||
    crypto.createHash("sha256").update("atoz-tukgo-dev-secret-change-in-prod").digest("hex"),
  TOKEN_TTL_SECONDS: Number(process.env.ATOZ_TOKEN_TTL_SECONDS || 60 * 60 * 12),
  DRIVER_LOGIN_WINDOW_MS: Number(process.env.ATOZ_DRIVER_LOGIN_WINDOW_MS || 60 * 1000),
  DRIVER_LOGIN_MAX_ATTEMPTS: Number(process.env.ATOZ_DRIVER_LOGIN_MAX_ATTEMPTS || 15),
};
