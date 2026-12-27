"use strict";

const { normalizeIdOrNic } = require("../auth");

/**
 * Create the Phase 0 SQLite repository adapter wrapping an active node:sqlite instance.
 * All methods return Promises cleanly so future PostgreSQL / Redis adapters can share
 * the exact same async contract without changing route handlers.
 */
function createSqliteStore({ db }) {
  if (!db) {
    throw new Error("createSqliteStore requires an initialized SQLite database handle.");
  }

  function findNextAppIdSync() {
    const rows = db.prepare("SELECT app_id FROM drivers").all();
    let maxNum = 125;
    for (const r of rows) {
      const m = /^ATG-(\d+)$/i.exec(String(r.app_id || "").trim());
      if (m) {
        const n = Number.parseInt(m[1], 10);
        if (Number.isFinite(n) && n > maxNum) maxNum = n;
      }
    }
    return `ATG-${String(maxNum + 1).padStart(6, "0")}`;
  }

  return {
    driverName: "sqlite",

    // ------------------------------------------------------------------
    // Admins
    // ------------------------------------------------------------------
    async findAdminByEmail(normalizedEmail) {
      return (
        db
          .prepare("SELECT id, email, password_hash FROM admins WHERE lower(email) = ?")
          .get(normalizedEmail) || null
      );
    },

    // ------------------------------------------------------------------
    // Driver Lookups & Auth Updates
    // ------------------------------------------------------------------
    async findDriverById(driverId) {
      return db.prepare("SELECT * FROM drivers WHERE id = ?").get(driverId) || null;
    },

    async driverExists(driverId) {
      const row = db.prepare("SELECT id FROM drivers WHERE id = ?").get(driverId);
      return Boolean(row);
    },

    async findUniqueDriverByIdOrNic(idNumberRaw) {
      const norm = normalizeIdOrNic(idNumberRaw);
      if (!norm || norm.length < 5) return { driver: null, ambiguous: false };
      // Phase 1 PostgreSQL migration will replace full-table scan with indexed norm columns.
      const rows = db.prepare("SELECT * FROM drivers").all();
      const matches = rows.filter(
        (r) => normalizeIdOrNic(r.nic) === norm || normalizeIdOrNic(r.app_id) === norm
      );
      if (matches.length === 1) return { driver: matches[0], ambiguous: false };
      if (matches.length > 1) return { driver: null, ambiguous: true };
      return { driver: null, ambiguous: false };
    },

    async listAllDriversNewestFirst() {
      return db.prepare("SELECT * FROM drivers ORDER BY created_at DESC").all();
    },

    async setDriverOfflineAndClearGps(driverId, now) {
      db.prepare(
        "UPDATE drivers SET availability_status = 'offline', latest_location_at = NULL, updated_at = ? WHERE id = ?"
      ).run(now, driverId);
      return db.prepare("SELECT * FROM drivers WHERE id = ?").get(driverId) || null;
    },

    async setDriverPinOffline({ driverId, pinHash, now }) {
      db.prepare(
        "UPDATE drivers SET pin_hash = ?, pin_updated_at = ?, availability_status = 'offline', latest_location_at = NULL, updated_at = ? WHERE id = ?"
      ).run(pinHash, now, now, driverId);
      db.prepare(
        "UPDATE driver_pin_challenges SET used_at = ? WHERE driver_id = ? AND used_at IS NULL"
      ).run(now, driverId);
      return db.prepare("SELECT * FROM drivers WHERE id = ?").get(driverId) || null;
    },

    // ------------------------------------------------------------------
    // Driver PIN Challenges
    // ------------------------------------------------------------------
    async hasPendingAdminResetChallenge(driverId, now) {
      const row = db
        .prepare(
          `SELECT id FROM driver_pin_challenges
           WHERE driver_id = ? AND purpose = 'admin_reset' AND used_at IS NULL AND expires_at >= ?
           ORDER BY created_at DESC LIMIT 1`
        )
        .get(driverId, now);
      return Boolean(row);
    },

    async createPinChallenge({ challengeId, driverId, codeHash, purpose, expiresAt, now }) {
      if (purpose === "admin_reset") {
        db.prepare(
          "UPDATE driver_pin_challenges SET used_at = ? WHERE driver_id = ? AND used_at IS NULL"
        ).run(now, driverId);
      } else {
        db.prepare(
          "UPDATE driver_pin_challenges SET used_at = ? WHERE driver_id = ? AND used_at IS NULL AND purpose != 'admin_reset'"
        ).run(now, driverId);
      }
      db.prepare(`
        INSERT INTO driver_pin_challenges (id, driver_id, code_hash, purpose, attempts, expires_at, used_at, created_at)
        VALUES (?, ?, ?, ?, 0, ?, NULL, ?)
      `).run(challengeId, driverId, codeHash, purpose, expiresAt, now);
    },

    async findLatestActivePinChallenge(driverId, allowedPurposes) {
      return (
        db
          .prepare(
            `SELECT * FROM driver_pin_challenges
             WHERE driver_id = ? AND used_at IS NULL AND purpose IN (?, ?)
             ORDER BY created_at DESC LIMIT 1`
          )
          .get(driverId, allowedPurposes[0], allowedPurposes[1]) || null
      );
    },

    async recordPinChallengeFailedAttempt({ challengeId, nextAttempts, exhaustAt }) {
      db.prepare(
        "UPDATE driver_pin_challenges SET attempts = ?, used_at = COALESCE(?, used_at) WHERE id = ?"
      ).run(nextAttempts, exhaustAt, challengeId);
    },

    async markPinChallengeUsed(challengeId, now) {
      db.prepare("UPDATE driver_pin_challenges SET used_at = ? WHERE id = ?").run(now, challengeId);
    },

    // ------------------------------------------------------------------
    // Driver Availability, GPS & Nearby Search
    // ------------------------------------------------------------------
    async updateDriverAvailability({ driverId, available, now }) {
      if (available) {
        db.prepare(
          "UPDATE drivers SET availability_status = 'available', updated_at = ? WHERE id = ?"
        ).run(now, driverId);
      } else {
        // Going offline stops publishing active location visibility immediately
        db.prepare(
          "UPDATE drivers SET availability_status = 'offline', latest_location_at = NULL, updated_at = ? WHERE id = ?"
        ).run(now, driverId);
      }
      return db.prepare("SELECT * FROM drivers WHERE id = ?").get(driverId) || null;
    },

    async recordDriverLocation({ driverId, latitude, longitude, accuracy, now }) {
      db.prepare(`
        UPDATE drivers
        SET latest_latitude = ?, latest_longitude = ?, latest_accuracy = ?, latest_location_at = ?, updated_at = ?
        WHERE id = ?
      `).run(latitude, longitude, accuracy, now, now, driverId);

      db.prepare(`
        INSERT INTO driver_locations (driver_id, latitude, longitude, accuracy, recorded_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(driverId, latitude, longitude, accuracy, now);
    },

    async findFreshEligibleDrivers(freshCutoff) {
      return db
        .prepare(`
          SELECT id, first_name, name, service_name, vehicle_type, reg_no, model, colour,
                 area, province, district, ds_division, town, rating, phone, photo_url, availability_status,
                 latest_latitude, latest_longitude, latest_accuracy, latest_location_at
          FROM drivers
          WHERE approval_status = 'approved'
            AND blocked = 0
            AND availability_status IN ('available', 'coming')
            AND latest_latitude IS NOT NULL
            AND latest_longitude IS NOT NULL
            AND latest_location_at IS NOT NULL
            AND latest_location_at >= ?
        `)
        .all(freshCutoff);
    },

    async findApprovedOfflineDrivers() {
      return db
        .prepare(`
          SELECT id, first_name, name, service_name, vehicle_type, reg_no, model, colour,
                 area, province, district, ds_division, town, rating, phone, photo_url,
                 availability_status, updated_at
          FROM drivers
          WHERE approval_status = 'approved'
            AND blocked = 0
            AND availability_status = 'offline'
        `)
        .all();
    },

    // ------------------------------------------------------------------
    // Driver Requests
    // ------------------------------------------------------------------
    async createDriverRequest({ id, driverId, customerLatitude, customerLongitude, now }) {
      db.prepare(`
        INSERT INTO driver_requests (id, driver_id, customer_latitude, customer_longitude, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'pending', ?, ?)
      `).run(id, driverId, customerLatitude, customerLongitude, now, now);
    },

    async findDriverRequestById(requestId) {
      return db.prepare("SELECT * FROM driver_requests WHERE id = ?").get(requestId) || null;
    },

    async updateDriverRequestStatus({ requestId, driverId, action, now }) {
      if (action === "accept") {
        db.prepare(
          "UPDATE driver_requests SET status = 'COMING_TO_CUSTOMER', updated_at = ? WHERE id = ?"
        ).run(now, requestId);
        db.prepare(
          "UPDATE drivers SET availability_status = 'coming', updated_at = ? WHERE id = ?"
        ).run(now, driverId);
      } else {
        db.prepare(
          "UPDATE driver_requests SET status = 'completed', updated_at = ? WHERE id = ?"
        ).run(now, requestId);
        db.prepare(
          "UPDATE drivers SET availability_status = 'available', updated_at = ? WHERE id = ?"
        ).run(now, driverId);
      }
      return {
        request: db.prepare("SELECT * FROM driver_requests WHERE id = ?").get(requestId) || null,
        driver: db.prepare("SELECT * FROM drivers WHERE id = ?").get(driverId) || null,
      };
    },

    // ------------------------------------------------------------------
    // Driver Registration
    // ------------------------------------------------------------------
    async getAllDriverIdentityFields() {
      // Phase 1 PostgreSQL migration will replace scan with indexed norm lookups.
      return db.prepare("SELECT nic, phone, reg_no FROM drivers").all();
    },

    async generateNextAppId() {
      return findNextAppIdSync();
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
      const assignedAppId = appId || findNextAppIdSync();
      db.prepare(`
        INSERT INTO drivers (
          id, app_id, first_name, name, service_name, phone, whatsapp, nic, password_hash,
          pin_hash, pin_updated_at,
          vehicle_type, reg_no, model, colour, area, province, district, ds_division, town, rating, photo_url,
          approval_status, availability_status, blocked, block_reason, blocked_date,
          payment_status, due_date, latest_latitude, latest_longitude, latest_accuracy,
          latest_location_at, created_at, updated_at
        ) VALUES (
          ?, ?, ?, ?, ?, ?, ?, ?, ?,
          NULL, NULL,
          ?, ?, ?, ?, ?, ?, ?, ?, ?, 4.8, ?,
          'pending', 'offline', 0, '', '',
          'paid', '25 December 2026', NULL, NULL, NULL,
          NULL, ?, ?
        )
      `).run(
        driverId,
        assignedAppId,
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
        now
      );

      return db.prepare("SELECT * FROM drivers WHERE id = ?").get(driverId) || null;
    },

    // ------------------------------------------------------------------
    // Admin Actions & Cascade Deletion
    // ------------------------------------------------------------------
    async approveDriver(driverId, now) {
      db.prepare(
        "UPDATE drivers SET approval_status = 'approved', availability_status = 'offline', updated_at = ? WHERE id = ?"
      ).run(now, driverId);
      return db.prepare("SELECT * FROM drivers WHERE id = ?").get(driverId) || null;
    },

    async rejectDriver(driverId, now) {
      db.prepare(
        "UPDATE drivers SET approval_status = 'rejected', availability_status = 'offline', latest_location_at = NULL, updated_at = ? WHERE id = ?"
      ).run(now, driverId);
      return db.prepare("SELECT * FROM drivers WHERE id = ?").get(driverId) || null;
    },

    async blockDriver({ driverId, reason, blockedDate, now }) {
      db.prepare(`
        UPDATE drivers
        SET blocked = 1,
            block_reason = ?,
            blocked_date = ?,
            availability_status = 'offline',
            latest_location_at = NULL,
            updated_at = ?
        WHERE id = ?
      `).run(reason, blockedDate, now, driverId);
      return db.prepare("SELECT * FROM drivers WHERE id = ?").get(driverId) || null;
    },

    async unblockDriver(driverId, now) {
      // Critical rule: Unblocked != Automatically Available; always remains OFFLINE
      db.prepare(`
        UPDATE drivers
        SET blocked = 0,
            block_reason = '',
            blocked_date = '',
            availability_status = 'offline',
            updated_at = ?
        WHERE id = ?
      `).run(now, driverId);
      return db.prepare("SELECT * FROM drivers WHERE id = ?").get(driverId) || null;
    },

    async updateDriverPayment({ driverId, paymentStatus, dueDate, now }) {
      db.prepare(
        "UPDATE drivers SET payment_status = ?, due_date = ?, updated_at = ? WHERE id = ?"
      ).run(paymentStatus, dueDate, now, driverId);
      return db.prepare("SELECT * FROM drivers WHERE id = ?").get(driverId) || null;
    },

    async resetDriverPinByAdmin({ driverId, issueResetChallenge, challenge, now }) {
      // Invalidate driver's existing PIN; Admin never sets or views the driver's new PIN
      db.prepare(
        "UPDATE drivers SET pin_hash = NULL, pin_updated_at = NULL, updated_at = ? WHERE id = ?"
      ).run(now, driverId);
      db.prepare(
        "UPDATE driver_pin_challenges SET used_at = ? WHERE driver_id = ? AND used_at IS NULL"
      ).run(now, driverId);

      if (issueResetChallenge && challenge) {
        db.prepare(`
          INSERT INTO driver_pin_challenges (id, driver_id, code_hash, purpose, attempts, expires_at, used_at, created_at)
          VALUES (?, ?, ?, 'admin_reset', 0, ?, NULL, ?)
        `).run(challenge.challengeId, driverId, challenge.codeHash, challenge.expiresAt, now);
      }
      return db.prepare("SELECT * FROM drivers WHERE id = ?").get(driverId) || null;
    },

    async permanentlyDeleteDriver(driverId, expectedApprovalStatus) {
      db.exec("BEGIN IMMEDIATE");
      try {
        db.prepare("DELETE FROM driver_pin_challenges WHERE driver_id = ?").run(driverId);
        db.prepare("DELETE FROM driver_requests WHERE driver_id = ?").run(driverId);
        db.prepare("DELETE FROM driver_locations WHERE driver_id = ?").run(driverId);
        db.prepare(
          "DELETE FROM drivers WHERE id = ? AND approval_status = ?"
        ).run(driverId, expectedApprovalStatus);
        db.exec("COMMIT");
      } catch (delErr) {
        try {
          db.exec("ROLLBACK");
        } catch {
          // ignore rollback error
        }
        throw delErr;
      }
    },

    async updateDriverStructuredLocation({ driverId, province, district, dsDivision, town, now }) {
      db.prepare(
        `UPDATE drivers
           SET province = ?, district = ?, ds_division = ?, town = ?, updated_at = ?
         WHERE id = ?`
      ).run(province, district, dsDivision, town, now, driverId);
      return db.prepare("SELECT * FROM drivers WHERE id = ?").get(driverId) || null;
    },
  };
}

module.exports = {
  createSqliteStore,
};
