"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { normalizeIdOrNic, normalizePhone } = require("../auth");

const PG_SCHEMA_PATH = path.join(__dirname, "..", "schema.pg.sql");

function toNullableNumber(val) {
  if (val === null || val === undefined) return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

function normalizeVehicleReg(regRaw) {
  return String(regRaw || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

function normalizeDriverRow(row) {
  if (!row) return null;
  return {
    ...row,
    // Keep SQLite-compatible 0/1 numeric boolean so existing checks like `row.blocked === 0` work identically
    blocked: row.blocked ? 1 : 0,
    rating: row.rating !== null && row.rating !== undefined ? Number(row.rating) : 4.8,
    pin_updated_at: toNullableNumber(row.pin_updated_at),
    latest_latitude: toNullableNumber(row.latest_latitude),
    latest_longitude: toNullableNumber(row.latest_longitude),
    latest_accuracy: toNullableNumber(row.latest_accuracy),
    latest_location_at: toNullableNumber(row.latest_location_at),
    created_at: toNullableNumber(row.created_at),
    updated_at: toNullableNumber(row.updated_at),
  };
}

function normalizeAdminRow(row) {
  if (!row) return null;
  return {
    ...row,
    created_at: toNullableNumber(row.created_at),
    updated_at: toNullableNumber(row.updated_at),
  };
}

function normalizeChallengeRow(row) {
  if (!row) return null;
  return {
    ...row,
    attempts: Number(row.attempts || 0),
    expires_at: toNullableNumber(row.expires_at),
    used_at: toNullableNumber(row.used_at),
    created_at: toNullableNumber(row.created_at),
  };
}

function normalizeRequestRow(row) {
  if (!row) return null;
  return {
    ...row,
    customer_latitude: toNullableNumber(row.customer_latitude),
    customer_longitude: toNullableNumber(row.customer_longitude),
    created_at: toNullableNumber(row.created_at),
    updated_at: toNullableNumber(row.updated_at),
  };
}

function formatAppId(seqNum) {
  return `ATG-${String(Number(seqNum)).padStart(6, "0")}`;
}

const MANAGED_PG_SSL_HOST_SUFFIXES = [
  ".render.com",
  ".supabase.co",
  ".supabase.com",
  ".neon.tech",
  ".amazonaws.com",
  ".azure.com",
  ".aivencloud.com",
  ".digitalocean.com",
  ".timescale.com",
  ".elephantsql.com",
];

function isLocalPgHost(hostname) {
  const host = String(hostname || "").trim().toLowerCase();
  return (
    !host ||
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host === "[::1]" ||
    host.endsWith(".local")
  );
}

function isManagedSslHost(hostname) {
  const host = String(hostname || "").trim().toLowerCase();
  return MANAGED_PG_SSL_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

function parsePgUrlMetadata(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return {
      hostname: String(parsed.hostname || "").toLowerCase(),
      sslmode: String(parsed.searchParams.get("sslmode") || "").trim().toLowerCase(),
      sslParam: String(parsed.searchParams.get("ssl") || "").trim().toLowerCase(),
      hasUrlSslParams:
        parsed.searchParams.has("sslmode") ||
        parsed.searchParams.has("ssl") ||
        parsed.searchParams.has("uselibpqcompat"),
    };
  } catch {
    return { hostname: "", sslmode: "", sslParam: "", hasUrlSslParams: false };
  }
}

function stripUrlSslParams(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    parsed.searchParams.delete("sslmode");
    parsed.searchParams.delete("ssl");
    parsed.searchParams.delete("uselibpqcompat");
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

function resolvePgSslConfig(config, rawUrl, meta, env = process.env) {
  const sslRaw = String(config.PG_SSL || "").trim().toLowerCase();
  if (["0", "false", "no", "off", "disable"].includes(sslRaw)) {
    return false;
  }
  if (sslRaw === "no-verify") {
    return { rejectUnauthorized: false };
  }
  if (["1", "true", "yes", "require", "on", "verify-full", "verify-ca"].includes(sslRaw)) {
    return { rejectUnauthorized: true };
  }

  // Respect URL ?sslmode= / ?ssl= when PG_SSL is not explicitly set
  if (meta.sslmode === "disable" || meta.sslParam === "false" || meta.sslParam === "0") {
    return false;
  }
  if (meta.sslmode === "verify-full" || meta.sslmode === "verify-ca") {
    return { rejectUnauthorized: true };
  }
  if (
    ["no-verify", "require", "prefer", "allow"].includes(meta.sslmode) ||
    ["true", "1"].includes(meta.sslParam)
  ) {
    return { rejectUnauthorized: false };
  }

  // Respect PGSSLMODE environment variable if set
  const pgSslMode = String((env && env.PGSSLMODE) || "").trim().toLowerCase();
  if (pgSslMode === "disable") return false;
  if (pgSslMode === "verify-full" || pgSslMode === "verify-ca") {
    return { rejectUnauthorized: true };
  }
  if (["no-verify", "require", "prefer", "allow"].includes(pgSslMode)) {
    return { rejectUnauthorized: false };
  }

  // Cloud-managed external hosts (e.g. Render *.render.com) reject plaintext TCP with ECONNRESET
  if (!isLocalPgHost(meta.hostname) && isManagedSslHost(meta.hostname)) {
    return { rejectUnauthorized: false };
  }

  return false;
}

function buildPgPoolOptions(config) {
  if (!config || !config.DATABASE_URL || !String(config.DATABASE_URL).trim()) {
    throw new Error("DATABASE_URL is required when ATOZ_DB_DRIVER=postgres.");
  }

  const rawUrl = String(config.DATABASE_URL).trim();
  const meta = parsePgUrlMetadata(rawUrl);
  const ssl = resolvePgSslConfig(config, rawUrl, meta);

  // pg-connection-string re-parses connectionString and overwrites config.ssl if ?sslmode= / ?ssl= remain.
  // Strip conflicting URL SSL query parameters once we have resolved the exact SSL configuration.
  const connectionString = meta.hasUrlSslParams ? stripUrlSslParams(rawUrl) : rawUrl;

  const opts = {
    connectionString,
    max: Number(config.PG_POOL_MAX || 20),
    ssl,
  };

  // Preserve pg defaults unless explicitly requested (prevents premature 15s timeout on slow/cold cloud Postgres connects)
  const connectTimeoutMs = Number(config.PG_CONNECT_TIMEOUT_MS || 0);
  if (Number.isFinite(connectTimeoutMs) && connectTimeoutMs > 0) {
    opts.connectionTimeoutMillis = connectTimeoutMs;
  }
  if (config.PG_KEEP_ALIVE === "1" || config.PG_KEEP_ALIVE === true) {
    opts.keepAlive = true;
  } else if (config.PG_KEEP_ALIVE === "0" || config.PG_KEEP_ALIVE === false) {
    opts.keepAlive = false;
  }

  return opts;
}

function createPostgresPool(config, pgModule = null) {
  const pg = pgModule || require("pg");
  return new pg.Pool(buildPgPoolOptions(config));
}

async function initPostgresSchema(pool, { adminEmail, adminPasswordHash } = {}) {
  const schemaSql = fs.readFileSync(PG_SCHEMA_PATH, "utf8");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(schemaSql);
    if (adminEmail && adminPasswordHash) {
      const now = Date.now();
      await client.query(
        `
        INSERT INTO admins (id, email, password_hash, created_at, updated_at)
        VALUES ('admin-primary', $1, $2, $3, $4)
        ON CONFLICT (id) DO UPDATE SET
          email = EXCLUDED.email,
          password_hash = EXCLUDED.password_hash,
          updated_at = EXCLUDED.updated_at
        `,
        [adminEmail, adminPasswordHash, now, now]
      );
    }
    await client.query("COMMIT");
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // ignore rollback error
    }
    throw err;
  } finally {
    client.release();
  }
}

/**
 * PostgreSQL repository adapter implementing the exact async contract exposed by
 * server/repos/sqlite.js so server/app.js behaves identically regardless of driver.
 */
function createPostgresStore({ pool }) {
  if (!pool || typeof pool.query !== "function") {
    throw new Error("createPostgresStore requires an initialized pg Pool instance.");
  }

  async function withTransaction(fn) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await fn(client);
      await client.query("COMMIT");
      return result;
    } catch (err) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // ignore rollback error
      }
      throw err;
    } finally {
      client.release();
    }
  }

  async function allocateNextAppId(queryable = pool) {
    const seqRes = await queryable.query(
      "SELECT nextval('driver_app_id_seq') AS next_val"
    );
    const seqVal = Number(seqRes.rows[0]?.next_val || 126);
    return formatAppId(seqVal);
  }

  return {
    driverName: "postgres",

    // ------------------------------------------------------------------
    // Admins
    // ------------------------------------------------------------------
    async findAdminByEmail(normalizedEmail) {
      const res = await pool.query(
        "SELECT id, email, password_hash FROM admins WHERE LOWER(email) = $1 LIMIT 1",
        [normalizedEmail]
      );
      return normalizeAdminRow(res.rows[0] || null);
    },

    // ------------------------------------------------------------------
    // Driver Lookups & Auth Updates
    // ------------------------------------------------------------------
    async findDriverById(driverId) {
      const res = await pool.query("SELECT * FROM drivers WHERE id = $1 LIMIT 1", [driverId]);
      return normalizeDriverRow(res.rows[0] || null);
    },

    async driverExists(driverId) {
      const res = await pool.query("SELECT id FROM drivers WHERE id = $1 LIMIT 1", [driverId]);
      return res.rows.length > 0;
    },

    async findUniqueDriverByIdOrNic(idNumberRaw) {
      const norm = normalizeIdOrNic(idNumberRaw);
      if (!norm || norm.length < 5) return { driver: null, ambiguous: false };
      const res = await pool.query(
        "SELECT * FROM drivers WHERE nic_norm = $1 OR app_id_norm = $1 LIMIT 2",
        [norm]
      );
      if (res.rows.length === 1) {
        return { driver: normalizeDriverRow(res.rows[0]), ambiguous: false };
      }
      if (res.rows.length > 1) {
        return { driver: null, ambiguous: true };
      }
      return { driver: null, ambiguous: false };
    },

    async listAllDriversNewestFirst() {
      const res = await pool.query("SELECT * FROM drivers ORDER BY created_at DESC");
      return res.rows.map(normalizeDriverRow);
    },

    async setDriverOfflineAndClearGps(driverId, now) {
      const res = await pool.query(
        `UPDATE drivers
            SET availability_status = 'offline', latest_location_at = NULL, updated_at = $1
          WHERE id = $2
          RETURNING *`,
        [now, driverId]
      );
      return normalizeDriverRow(res.rows[0] || null);
    },

    async setDriverPinOffline({ driverId, pinHash, now }) {
      return withTransaction(async (client) => {
        const res = await client.query(
          `UPDATE drivers
              SET pin_hash = $1, pin_updated_at = $2, availability_status = 'offline',
                  latest_location_at = NULL, updated_at = $3
            WHERE id = $4
            RETURNING *`,
          [pinHash, now, now, driverId]
        );
        await client.query(
          "UPDATE driver_pin_challenges SET used_at = $1 WHERE driver_id = $2 AND used_at IS NULL",
          [now, driverId]
        );
        return normalizeDriverRow(res.rows[0] || null);
      });
    },

    // ------------------------------------------------------------------
    // Driver PIN Challenges
    // ------------------------------------------------------------------
    async hasPendingAdminResetChallenge(driverId, now) {
      const res = await pool.query(
        `SELECT id FROM driver_pin_challenges
         WHERE driver_id = $1 AND purpose = 'admin_reset' AND used_at IS NULL AND expires_at >= $2
         ORDER BY created_at DESC LIMIT 1`,
        [driverId, now]
      );
      return res.rows.length > 0;
    },

    async createPinChallenge({ challengeId, driverId, codeHash, purpose, expiresAt, now }) {
      await withTransaction(async (client) => {
        if (purpose === "admin_reset") {
          await client.query(
            "UPDATE driver_pin_challenges SET used_at = $1 WHERE driver_id = $2 AND used_at IS NULL",
            [now, driverId]
          );
        } else {
          await client.query(
            "UPDATE driver_pin_challenges SET used_at = $1 WHERE driver_id = $2 AND used_at IS NULL AND purpose != 'admin_reset'",
            [now, driverId]
          );
        }
        await client.query(
          `INSERT INTO driver_pin_challenges (id, driver_id, code_hash, purpose, attempts, expires_at, used_at, created_at)
           VALUES ($1, $2, $3, $4, 0, $5, NULL, $6)`,
          [challengeId, driverId, codeHash, purpose, expiresAt, now]
        );
      });
    },

    async findLatestActivePinChallenge(driverId, allowedPurposes) {
      const res = await pool.query(
        `SELECT * FROM driver_pin_challenges
         WHERE driver_id = $1 AND used_at IS NULL AND purpose IN ($2, $3)
         ORDER BY created_at DESC LIMIT 1`,
        [driverId, allowedPurposes[0], allowedPurposes[1]]
      );
      return normalizeChallengeRow(res.rows[0] || null);
    },

    async recordPinChallengeFailedAttempt({ challengeId, nextAttempts, exhaustAt }) {
      await pool.query(
        "UPDATE driver_pin_challenges SET attempts = $1, used_at = COALESCE($2, used_at) WHERE id = $3",
        [nextAttempts, exhaustAt, challengeId]
      );
    },

    async markPinChallengeUsed(challengeId, now) {
      await pool.query("UPDATE driver_pin_challenges SET used_at = $1 WHERE id = $2", [
        now,
        challengeId,
      ]);
    },

    // ------------------------------------------------------------------
    // Driver Availability, GPS & Nearby Search
    // ------------------------------------------------------------------
    async updateDriverAvailability({ driverId, available, now }) {
      const res = available
        ? await pool.query(
            "UPDATE drivers SET availability_status = 'available', updated_at = $1 WHERE id = $2 RETURNING *",
            [now, driverId]
          )
        : await pool.query(
            "UPDATE drivers SET availability_status = 'offline', latest_location_at = NULL, updated_at = $1 WHERE id = $2 RETURNING *",
            [now, driverId]
          );
      return normalizeDriverRow(res.rows[0] || null);
    },

    async recordDriverLocation({ driverId, latitude, longitude, accuracy, now }) {
      await withTransaction(async (client) => {
        await client.query(
          `UPDATE drivers
              SET latest_latitude = $1, latest_longitude = $2, latest_accuracy = $3,
                  latest_location_at = $4, updated_at = $5
            WHERE id = $6`,
          [latitude, longitude, accuracy, now, now, driverId]
        );
        await client.query(
          `INSERT INTO driver_locations (driver_id, latitude, longitude, accuracy, recorded_at)
           VALUES ($1, $2, $3, $4, $5)`,
          [driverId, latitude, longitude, accuracy, now]
        );
      });
    },

    async findFreshEligibleDrivers(freshCutoff) {
      const res = await pool.query(
        `SELECT id, first_name, name, service_name, vehicle_type, reg_no, model, colour,
                area, province, district, ds_division, town, rating, phone, photo_url, availability_status,
                latest_latitude, latest_longitude, latest_accuracy, latest_location_at
         FROM drivers
         WHERE approval_status = 'approved'
           AND blocked = FALSE
           AND availability_status IN ('available', 'coming')
           AND latest_latitude IS NOT NULL
           AND latest_longitude IS NOT NULL
           AND latest_location_at IS NOT NULL
           AND latest_location_at >= $1`,
        [freshCutoff]
      );
      return res.rows.map(normalizeDriverRow);
    },

    async findApprovedOfflineDrivers() {
      const res = await pool.query(
        `SELECT id, first_name, name, service_name, vehicle_type, reg_no, model, colour,
                area, province, district, ds_division, town, rating, phone, photo_url,
                availability_status, updated_at
         FROM drivers
         WHERE approval_status = 'approved'
           AND blocked = FALSE
           AND availability_status = 'offline'`
      );
      return res.rows.map(normalizeDriverRow);
    },

    // ------------------------------------------------------------------
    // Driver Requests
    // ------------------------------------------------------------------
    async createDriverRequest({ id, driverId, customerLatitude, customerLongitude, now }) {
      await pool.query(
        `INSERT INTO driver_requests (id, driver_id, customer_latitude, customer_longitude, status, created_at, updated_at)
         VALUES ($1, $2, $3, $4, 'pending', $5, $6)`,
        [id, driverId, customerLatitude, customerLongitude, now, now]
      );
    },

    async findDriverRequestById(requestId) {
      const res = await pool.query("SELECT * FROM driver_requests WHERE id = $1 LIMIT 1", [
        requestId,
      ]);
      return normalizeRequestRow(res.rows[0] || null);
    },

    async updateDriverRequestStatus({ requestId, driverId, action, now }) {
      return withTransaction(async (client) => {
        const reqStatus = action === "accept" ? "COMING_TO_CUSTOMER" : "completed";
        const drvStatus = action === "accept" ? "coming" : "available";
        const reqRes = await client.query(
          "UPDATE driver_requests SET status = $1, updated_at = $2 WHERE id = $3 RETURNING *",
          [reqStatus, now, requestId]
        );
        const drvRes = await client.query(
          "UPDATE drivers SET availability_status = $1, updated_at = $2 WHERE id = $3 RETURNING *",
          [drvStatus, now, driverId]
        );
        return {
          request: normalizeRequestRow(reqRes.rows[0] || null),
          driver: normalizeDriverRow(drvRes.rows[0] || null),
        };
      });
    },

    // ------------------------------------------------------------------
    // Driver Registration
    // ------------------------------------------------------------------
    async getAllDriverIdentityFields() {
      const res = await pool.query("SELECT nic, phone, reg_no FROM drivers");
      return res.rows;
    },

    async generateNextAppId() {
      return allocateNextAppId(pool);
    },

    async createPendingDriver({
      driverId,
      appId,
      firstName,
      fullName,
      serviceName,
      phone,
      whatsapp,
      nic,
      passwordHash,
      vehicleType,
      regNo,
      vehicleModel,
      vehicleColour,
      areaDisplay,
      province,
      district,
      dsDivision,
      town,
      photoUrl,
      now,
    }) {
      const assignedAppId = appId || (await allocateNextAppId(pool));
      const appIdNorm = normalizeIdOrNic(assignedAppId);
      const phoneNorm = normalizePhone(phone);
      const nicNorm = normalizeIdOrNic(nic);
      const regNoNorm = normalizeVehicleReg(regNo);

      const res = await pool.query(
        `INSERT INTO drivers (
          id, app_id, app_id_norm, first_name, name, service_name, phone, phone_norm, whatsapp,
          nic, nic_norm, password_hash, pin_hash, pin_updated_at,
          vehicle_type, reg_no, reg_no_norm, model, colour, area,
          province, district, ds_division, town, rating, photo_url,
          approval_status, availability_status, blocked, block_reason, blocked_date,
          payment_status, due_date, latest_latitude, latest_longitude, latest_accuracy,
          latest_location_at, created_at, updated_at
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9,
          $10, $11, $12, NULL, NULL,
          $13, $14, $15, $16, $17, $18,
          $19, $20, $21, $22, 4.8, $23,
          'pending', 'offline', FALSE, '', '',
          'paid', '25 December 2026', NULL, NULL, NULL,
          NULL, $24, $25
        ) RETURNING *`,
        [
          driverId,
          assignedAppId,
          appIdNorm,
          firstName,
          fullName,
          serviceName,
          phone,
          phoneNorm,
          whatsapp,
          nic,
          nicNorm,
          passwordHash,
          vehicleType,
          regNo,
          regNoNorm,
          vehicleModel,
          vehicleColour,
          areaDisplay,
          province,
          district,
          dsDivision,
          town,
          photoUrl,
          now,
          now,
        ]
      );
      return normalizeDriverRow(res.rows[0] || null);
    },

    // ------------------------------------------------------------------
    // Admin Actions & Cascade Deletion
    // ------------------------------------------------------------------
    async approveDriver(driverId, now) {
      const res = await pool.query(
        "UPDATE drivers SET approval_status = 'approved', availability_status = 'offline', updated_at = $1 WHERE id = $2 RETURNING *",
        [now, driverId]
      );
      return normalizeDriverRow(res.rows[0] || null);
    },

    async rejectDriver(driverId, now) {
      const res = await pool.query(
        "UPDATE drivers SET approval_status = 'rejected', availability_status = 'offline', latest_location_at = NULL, updated_at = $1 WHERE id = $2 RETURNING *",
        [now, driverId]
      );
      return normalizeDriverRow(res.rows[0] || null);
    },

    async blockDriver({ driverId, reason, blockedDate, now }) {
      const res = await pool.query(
        `UPDATE drivers
            SET blocked = TRUE,
                block_reason = $1,
                blocked_date = $2,
                availability_status = 'offline',
                latest_location_at = NULL,
                updated_at = $3
          WHERE id = $4
          RETURNING *`,
        [reason, blockedDate, now, driverId]
      );
      return normalizeDriverRow(res.rows[0] || null);
    },

    async unblockDriver(driverId, now) {
      // Critical rule: Unblocked != Automatically Available; always remains OFFLINE
      const res = await pool.query(
        `UPDATE drivers
            SET blocked = FALSE,
                block_reason = '',
                blocked_date = '',
                availability_status = 'offline',
                updated_at = $1
          WHERE id = $2
          RETURNING *`,
        [now, driverId]
      );
      return normalizeDriverRow(res.rows[0] || null);
    },

    async updateDriverPayment({ driverId, paymentStatus, dueDate, now }) {
      const res = await pool.query(
        "UPDATE drivers SET payment_status = $1, due_date = $2, updated_at = $3 WHERE id = $4 RETURNING *",
        [paymentStatus, dueDate, now, driverId]
      );
      return normalizeDriverRow(res.rows[0] || null);
    },

    async resetDriverPinByAdmin({ driverId, issueResetChallenge, challenge, now }) {
      return withTransaction(async (client) => {
        await client.query(
          "UPDATE drivers SET pin_hash = NULL, pin_updated_at = NULL, updated_at = $1 WHERE id = $2",
          [now, driverId]
        );
        await client.query(
          "UPDATE driver_pin_challenges SET used_at = $1 WHERE driver_id = $2 AND used_at IS NULL",
          [now, driverId]
        );
        if (issueResetChallenge && challenge) {
          await client.query(
            `INSERT INTO driver_pin_challenges (id, driver_id, code_hash, purpose, attempts, expires_at, used_at, created_at)
             VALUES ($1, $2, $3, 'admin_reset', 0, $4, NULL, $5)`,
            [challenge.challengeId, driverId, challenge.codeHash, challenge.expiresAt, now]
          );
        }
        const res = await client.query("SELECT * FROM drivers WHERE id = $1 LIMIT 1", [driverId]);
        return normalizeDriverRow(res.rows[0] || null);
      });
    },

    async permanentlyDeleteDriver(driverId, expectedApprovalStatus) {
      await withTransaction(async (client) => {
        const existingRes = await client.query(
          "SELECT id, approval_status FROM drivers WHERE id = $1 FOR UPDATE",
          [driverId]
        );
        const existing = existingRes.rows[0] || null;
        if (!existing) {
          const err = new Error(
            expectedApprovalStatus === "rejected"
              ? "Driver application not found."
              : "Driver not found."
          );
          err.statusCode = 404;
          throw err;
        }
        if (existing.approval_status !== expectedApprovalStatus) {
          const err = new Error(
            expectedApprovalStatus === "rejected"
              ? "Only rejected applications can be permanently deleted."
              : expectedApprovalStatus === "approved"
              ? "Only approved drivers can be permanently deleted via this endpoint."
              : "Driver approval status does not allow permanent deletion."
          );
          err.statusCode = 409;
          throw err;
        }

        await client.query("DELETE FROM driver_pin_challenges WHERE driver_id = $1", [driverId]);
        await client.query("DELETE FROM driver_requests WHERE driver_id = $1", [driverId]);
        await client.query("DELETE FROM driver_locations WHERE driver_id = $1", [driverId]);
        const delRes = await client.query(
          "DELETE FROM drivers WHERE id = $1 AND approval_status = $2",
          [driverId, expectedApprovalStatus]
        );
        if ((delRes.rowCount || 0) !== 1) {
          const err = new Error("Failed to permanently delete driver record.");
          err.statusCode = 409;
          throw err;
        }
      });
    },

    async updateDriverStructuredLocation({ driverId, province, district, dsDivision, town, now }) {
      const res = await pool.query(
        `UPDATE drivers
            SET province = $1, district = $2, ds_division = $3, town = $4, updated_at = $5
          WHERE id = $6
          RETURNING *`,
        [province, district, dsDivision, town, now, driverId]
      );
      return normalizeDriverRow(res.rows[0] || null);
    },
  };
}

module.exports = {
  PG_SCHEMA_PATH,
  normalizeVehicleReg,
  normalizeDriverRow,
  normalizeAdminRow,
  normalizeChallengeRow,
  normalizeRequestRow,
  formatAppId,
  buildPgPoolOptions,
  createPostgresPool,
  initPostgresSchema,
  createPostgresStore,
};
