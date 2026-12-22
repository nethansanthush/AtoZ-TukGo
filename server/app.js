"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { URL } = require("node:url");

const {
  hashPassword,
  verifyPassword,
  signToken,
  verifyToken,
  extractBearerToken,
  normalizeIdOrNic,
  validateSixDigitPin,
  maskPhoneNumber,
} = require("./auth");
const { validateCoordinates, haversineMeters } = require("./geo");
const { validateLocationHierarchy } = require("../sl-locations");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

const BLOCKED_STATIC_PREFIXES = ["/server/", "/data/", "/tests/", "/docs/", "/.git/"];
const BLOCKED_STATIC_FILES = new Set(["/package.json", "/package-lock.json", "/proto-state.js.bak"]);

const MAX_PHOTO_DECODED_BYTES = 350 * 1024;
const ALLOWED_IMAGE_DATA_URL_RE = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i;

function normalizePhoneDigits(phone) {
  let digits = String(phone || "").replace(/\D/g, "");
  if (digits.startsWith("94") && digits.length === 11) {
    digits = `0${digits.slice(2)}`;
  }
  return digits;
}

function isValidSriLankanPhone(phone) {
  const digits = normalizePhoneDigits(phone);
  return /^0\d{9}$/.test(digits);
}

function isValidSriLankanNic(nicRaw) {
  const norm = normalizeIdOrNic(nicRaw);
  return /^(?:\d{9}[VX]|\d{12})$/.test(norm);
}

function normalizeVehicleReg(regRaw) {
  return String(regRaw || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

function parseValidatedPhotoDataUrl(photoInput, fieldLabel) {
  if (photoInput === undefined || photoInput === null || photoInput === "") {
    return { provided: false, dataUrl: null };
  }
  let candidate = "";
  if (typeof photoInput === "string") {
    candidate = photoInput.trim();
  } else if (typeof photoInput === "object" && typeof photoInput.dataUrl === "string") {
    candidate = photoInput.dataUrl.trim();
  } else {
    return { provided: true, error: `Invalid ${fieldLabel} payload.` };
  }

  if (!candidate) return { provided: false, dataUrl: null };

  const match = candidate.match(ALLOWED_IMAGE_DATA_URL_RE);
  if (!match) {
    return {
      provided: true,
      error: `${fieldLabel} must be a valid JPEG, PNG, or WebP image.`,
    };
  }
  const base64Body = match[2];
  const decoded = Buffer.from(base64Body, "base64");
  if (!decoded.length || decoded.length > MAX_PHOTO_DECODED_BYTES) {
    return {
      provided: true,
      error: `${fieldLabel} image size exceeds maximum allowed limit.`,
    };
  }
  return { provided: true, dataUrl: candidate };
}

function generateNextAppId(db) {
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

function sendJson(res, statusCode, data) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 65536) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(Object.assign(new Error("Request body too large."), { statusCode: 400 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error("Invalid JSON body."), { statusCode: 400 }));
      }
    });
    req.on("error", () => {
      reject(Object.assign(new Error("Failed to read request body."), { statusCode: 400 }));
    });
  });
}

function toDriverSelfDto(row) {
  return {
    id: row.id,
    appId: row.app_id,
    firstName: row.first_name,
    name: row.name,
    serviceName: row.service_name,
    phone: row.phone,
    whatsapp: row.whatsapp,
    vehicleType: row.vehicle_type,
    regNo: row.reg_no,
    model: row.model,
    colour: row.colour,
    area: row.area,
    province: row.province || null,
    district: row.district || null,
    dsDivision: row.ds_division || null,
    town: row.town || null,
    rating: row.rating,
    photoUrl: row.photo_url,
    approvalStatus: row.approval_status,
    availabilityStatus: row.availability_status,
    blocked: Boolean(row.blocked),
    blockReason: row.block_reason || "",
    blockedDate: row.blocked_date || "",
    paymentStatus: row.payment_status,
    dueDate: row.due_date || "",
    latestLatitude: row.latest_latitude,
    latestLongitude: row.latest_longitude,
    latestAccuracy: row.latest_accuracy,
    latestLocationAt: row.latest_location_at,
    hasPin: Boolean(row.pin_hash),
  };
}

function toAdminDriverDto(row, nowMs, maxAgeMs) {
  const fresh =
    row.latest_location_at !== null &&
    row.latest_location_at !== undefined &&
    nowMs - row.latest_location_at <= maxAgeMs;
  const customerVisible =
    row.approval_status === "approved" &&
    row.blocked === 0 &&
    (row.availability_status === "available" || row.availability_status === "coming") &&
    row.latest_latitude !== null &&
    row.latest_longitude !== null &&
    fresh;

  return {
    ...toDriverSelfDto(row),
    nic: row.nic,
    gpsFresh: fresh,
    customerVisible,
  };
}

function toCustomerNearbyDto(row, distanceMeters, nowMs) {
  const ageSec =
    typeof row.latest_location_at === "number"
      ? Math.max(0, Math.round((nowMs - row.latest_location_at) / 1000))
      : null;

  return {
    id: row.id,
    name: row.first_name,
    fullName: row.name,
    serviceName: row.service_name,
    vehicle: row.vehicle_type,
    model: row.model,
    colour: row.colour,
    regNo: row.reg_no,
    area: row.area,
    rating: row.rating,
    phone: row.phone,
    photoUrl: row.photo_url,
    status: row.availability_status,
    latitude: row.latest_latitude,
    longitude: row.latest_longitude,
    accuracy: row.latest_accuracy,
    distanceMeters,
    locationAgeSeconds: ageSec,
  };
}

function serveStaticFile(req, res, pathname, rootDir) {
  let targetPath = pathname === "/" ? "/index.html" : pathname;
  try {
    targetPath = decodeURIComponent(targetPath);
  } catch {
    sendJson(res, 400, { error: "Malformed URL path." });
    return;
  }

  if (
    BLOCKED_STATIC_FILES.has(targetPath) ||
    BLOCKED_STATIC_PREFIXES.some((prefix) => targetPath.startsWith(prefix)) ||
    targetPath.endsWith(".sqlite") ||
    targetPath.endsWith(".sql")
  ) {
    sendJson(res, 404, { error: "Not found." });
    return;
  }

  const resolved = path.resolve(rootDir, "." + targetPath);
  if (!resolved.startsWith(path.resolve(rootDir))) {
    sendJson(res, 403, { error: "Forbidden." });
    return;
  }

  fs.readFile(resolved, (err, data) => {
    if (err) {
      sendJson(res, 404, { error: "Not found." });
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
    res.end(data);
  });
}

function createApp({ db, config, sendOtp = null }) {
  const maxAgeMs = config.LOCATION_MAX_AGE_SECONDS * 1000;
  const loginWindowMs = config.DRIVER_LOGIN_WINDOW_MS || 60000;
  const loginMaxAttempts = config.DRIVER_LOGIN_MAX_ATTEMPTS || 15;
  const idLockoutMs = config.DRIVER_ID_LOCKOUT_MS || 15 * 60 * 1000;
  const idMaxAttempts = config.DRIVER_ID_MAX_ATTEMPTS || 5;
  const pinChallengeTtlMs = config.PIN_CHALLENGE_TTL_MS || 15 * 60 * 1000;
  const pinChallengeMaxAttempts = config.PIN_CHALLENGE_MAX_ATTEMPTS || 5;

  const driverIpFailures = new Map();
  const driverIdFailures = new Map();
  const dummyHash = hashPassword("000000");

  function getClientIp(req) {
    if (config.TRUST_PROXY) {
      const xff = req.headers && req.headers["x-forwarded-for"];
      if (typeof xff === "string" && xff.trim()) {
        const parts = xff.split(",").map((s) => s.trim()).filter(Boolean);
        if (parts.length > 0) return parts[parts.length - 1];
      }
      const cfIp = req.headers && req.headers["cf-connecting-ip"];
      if (typeof cfIp === "string" && cfIp.trim()) return cfIp.trim();
    }
    return (req.socket && req.socket.remoteAddress) || "unknown";
  }

  function isIpRateLimited(ip, now) {
    const list = driverIpFailures.get(ip);
    if (!list) return false;
    const recent = list.filter((ts) => now - ts < loginWindowMs);
    if (recent.length) driverIpFailures.set(ip, recent);
    else driverIpFailures.delete(ip);
    return recent.length >= loginMaxAttempts;
  }

  function isIdentifierLockedOut(normId, now) {
    if (!normId) return { locked: false, retryAfterSeconds: 0 };
    const entry = driverIdFailures.get(normId);
    if (!entry) return { locked: false, retryAfterSeconds: 0 };

    if (entry.lockedUntil && now < entry.lockedUntil) {
      return {
        locked: true,
        retryAfterSeconds: Math.max(1, Math.ceil((entry.lockedUntil - now) / 1000)),
      };
    }

    const recent = entry.timestamps.filter((ts) => now - ts < idLockoutMs);
    if (!recent.length) {
      driverIdFailures.delete(normId);
      return { locked: false, retryAfterSeconds: 0 };
    }
    entry.timestamps = recent;
    return { locked: false, retryAfterSeconds: 0 };
  }

  function recordAuthFailure(ip, normId, now) {
    const ipList = (driverIpFailures.get(ip) || []).filter((ts) => now - ts < loginWindowMs);
    ipList.push(now);
    driverIpFailures.set(ip, ipList);

    if (normId) {
      const entry = driverIdFailures.get(normId) || {
        timestamps: [],
        lockedUntil: 0,
        lockCount: 0,
      };
      const recent = entry.timestamps.filter((ts) => now - ts < idLockoutMs);
      recent.push(now);
      entry.timestamps = recent;
      if (recent.length >= idMaxAttempts) {
        entry.lockCount = Math.min(entry.lockCount + 1, 5);
        const cooldownMs = Math.min(idLockoutMs, 60000 * Math.pow(2, entry.lockCount - 1));
        entry.lockedUntil = now + cooldownMs;
        entry.timestamps = [];
      }
      driverIdFailures.set(normId, entry);
    }
  }

  function clearAuthFailures(ip, ...keys) {
    driverIpFailures.delete(ip);
    for (const k of keys) {
      if (k) driverIdFailures.delete(k);
    }
  }

  function createStoredPinChallenge(driverId, purpose, now) {
    if (purpose === "admin_reset") {
      db.prepare(
        "UPDATE driver_pin_challenges SET used_at = ? WHERE driver_id = ? AND used_at IS NULL"
      ).run(now, driverId);
    } else {
      db.prepare(
        "UPDATE driver_pin_challenges SET used_at = ? WHERE driver_id = ? AND used_at IS NULL AND purpose != 'admin_reset'"
      ).run(now, driverId);
    }
    const code = String(crypto.randomInt(100000, 1000000));
    const challengeId = `pch_${crypto.randomUUID().slice(0, 10)}`;
    const codeHash = hashPassword(code);
    const expiresAt = now + pinChallengeTtlMs;
    db.prepare(`
      INSERT INTO driver_pin_challenges (id, driver_id, code_hash, purpose, attempts, expires_at, used_at, created_at)
      VALUES (?, ?, ?, ?, 0, ?, NULL, ?)
    `).run(challengeId, driverId, codeHash, purpose, expiresAt, now);
    return { challengeId, code, expiresAt };
  }

  async function dispatchPinChallengeOtp({ driver, maskedPhone, code, purpose }) {
    if (typeof sendOtp === "function") {
      await sendOtp({
        driverId: driver.id,
        phone: driver.phone,
        maskedPhone,
        code,
        purpose,
      });
      return true;
    }
    if (config.SMS_WEBHOOK_URL) {
      const resp = await fetch(config.SMS_WEBHOOK_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: driver.phone,
          maskedPhone,
          code,
          purpose,
        }),
      });
      return resp.ok;
    }
    return false;
  }

  function isSmsOtpConfigured() {
    return typeof sendOtp === "function" || Boolean(config.SMS_WEBHOOK_URL);
  }

  function hasPendingAdminResetChallenge(driverId, now) {
    const row = db
      .prepare(
        `SELECT id FROM driver_pin_challenges
         WHERE driver_id = ? AND purpose = 'admin_reset' AND used_at IS NULL AND expires_at >= ?
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(driverId, now);
    return Boolean(row);
  }

  function authenticate(req, requiredRole) {
    const token = extractBearerToken(req);
    if (!token) return { ok: false, status: 401, error: "Authentication required." };
    const payload = verifyToken(token, config.TOKEN_SECRET);
    if (!payload) return { ok: false, status: 401, error: "Invalid or expired token." };
    if (requiredRole && payload.role !== requiredRole) {
      return { ok: false, status: 403, error: "Forbidden for current role." };
    }
    return { ok: true, payload };
  }

  function findUniqueDriverByIdOrNic(idNumberRaw) {
    const norm = normalizeIdOrNic(idNumberRaw);
    if (!norm || norm.length < 5) return { driver: null, ambiguous: false };
    const rows = db.prepare("SELECT * FROM drivers").all();
    const matches = rows.filter(
      (r) => normalizeIdOrNic(r.nic) === norm || normalizeIdOrNic(r.app_id) === norm
    );
    if (matches.length === 1) return { driver: matches[0], ambiguous: false };
    if (matches.length > 1) return { driver: null, ambiguous: true };
    return { driver: null, ambiguous: false };
  }

  return async function requestHandler(req, res) {
    try {
      const parsedUrl = new URL(req.url, `http://${req.headers.host || "127.0.0.1"}`);
      const pathname = parsedUrl.pathname;
      const method = req.method.toUpperCase();

      // Static Assets & Pages (Non-API GET/HEAD)
      if (!pathname.startsWith("/api/")) {
        if (method !== "GET" && method !== "HEAD") {
          sendJson(res, 405, { error: "Method not allowed." });
          return;
        }
        serveStaticFile(req, res, pathname, config.ROOT_DIR);
        return;
      }

      // ------------------------------------------------------------------
      // GET /api/health
      // ------------------------------------------------------------------
      if (method === "GET" && pathname === "/api/health") {
        sendJson(res, 200, {
          ok: true,
          locationMaxAgeSeconds: config.LOCATION_MAX_AGE_SECONDS,
        });
        return;
      }

      // ------------------------------------------------------------------
      // POST /api/auth/driver/login  (Driver ID/NIC Number + 6-Digit PIN)
      // ------------------------------------------------------------------
      if (method === "POST" && pathname === "/api/auth/driver/login") {
        const now = Date.now();
        const clientIp = getClientIp(req);

        if (isIpRateLimited(clientIp, now)) {
          sendJson(res, 429, {
            error: "Too many login attempts. Please wait a minute and try again.",
          });
          return;
        }

        const body = await readJsonBody(req);
        if (!body.idNumber || typeof body.idNumber !== "string" || !body.idNumber.trim()) {
          sendJson(res, 400, { error: "Driver ID or NIC number is required." });
          return;
        }

        const normId = normalizeIdOrNic(body.idNumber);
        const lockState = isIdentifierLockedOut(normId, now);
        if (lockState.locked) {
          sendJson(res, 429, {
            error: "Too many failed PIN attempts for this account. Please wait and try again.",
            retryAfterSeconds: lockState.retryAfterSeconds,
          });
          return;
        }

        const pinCheck = validateSixDigitPin(body.pin);
        if (!pinCheck.valid) {
          sendJson(res, 400, { error: pinCheck.error });
          return;
        }

        const { driver, ambiguous } = findUniqueDriverByIdOrNic(body.idNumber);
        if (ambiguous || !driver) {
          verifyPassword(body.pin, dummyHash);
          recordAuthFailure(clientIp, normId, now);
          sendJson(res, 401, { error: "Invalid Driver ID/NIC or PIN." });
          return;
        }

        const driverLockKey = `drv:${driver.id}`;
        const driverLockState = isIdentifierLockedOut(driverLockKey, now);
        if (driverLockState.locked) {
          sendJson(res, 429, {
            error: "Too many failed PIN attempts for this account. Please wait and try again.",
            retryAfterSeconds: driverLockState.retryAfterSeconds,
          });
          return;
        }

        if (driver.approval_status === "pending") {
          sendJson(res, 403, {
            error: "Your driver application is still pending Admin approval.",
            code: "DRIVER_PENDING",
          });
          return;
        }

        if (driver.approval_status === "rejected") {
          sendJson(res, 403, {
            error: "Your driver application was not approved. Please contact AtoZ TukGo support.",
            code: "DRIVER_REJECTED",
          });
          return;
        }

        if (driver.approval_status !== "approved") {
          sendJson(res, 403, { error: "Driver account is not eligible to log in." });
          return;
        }

        if (driver.blocked) {
          recordAuthFailure(clientIp, normId, now);
          recordAuthFailure(clientIp, driverLockKey, now);
          sendJson(res, 403, {
            error: "Your Driver Account is Blocked. Please contact Admin.",
            code: "DRIVER_BLOCKED",
          });
          return;
        }

        if (!driver.pin_hash) {
          const selfVerifyAllowed =
            !isSmsOtpConfigured() && !hasPendingAdminResetChallenge(driver.id, now);
          sendJson(res, 403, {
            error: "Please set your 6-digit Driver PIN to continue.",
            code: "PIN_SETUP_REQUIRED",
            maskedPhone: maskPhoneNumber(driver.phone),
            selfVerifyAllowed,
          });
          return;
        }

        if (!verifyPassword(body.pin, driver.pin_hash)) {
          recordAuthFailure(clientIp, normId, now);
          recordAuthFailure(clientIp, driverLockKey, now);
          sendJson(res, 401, { error: "Invalid Driver ID/NIC or PIN." });
          return;
        }

        clearAuthFailures(clientIp, normId, driverLockKey);

        // Approved + Unblocked driver always starts OFFLINE after login
        db.prepare(
          "UPDATE drivers SET availability_status = 'offline', latest_location_at = NULL, updated_at = ? WHERE id = ?"
        ).run(now, driver.id);

        const updated = db.prepare("SELECT * FROM drivers WHERE id = ?").get(driver.id);
        const token = signToken(
          { sub: updated.id, role: "driver" },
          config.TOKEN_SECRET,
          config.TOKEN_TTL_SECONDS
        );
        sendJson(res, 200, {
          token,
          driver: toDriverSelfDto(updated),
        });
        return;
      }

      // ------------------------------------------------------------------
      // POST /api/auth/driver/pin/challenge  (Ownership OTP Request)
      // ------------------------------------------------------------------
      if (method === "POST" && pathname === "/api/auth/driver/pin/challenge") {
        const now = Date.now();
        const clientIp = getClientIp(req);

        if (isIpRateLimited(clientIp, now)) {
          sendJson(res, 429, {
            error: "Too many verification requests. Please wait a minute and try again.",
          });
          return;
        }

        const body = await readJsonBody(req);
        if (!body.idNumber || typeof body.idNumber !== "string" || !body.idNumber.trim()) {
          sendJson(res, 400, { error: "Driver ID or NIC number is required." });
          return;
        }

        const normId = normalizeIdOrNic(body.idNumber);
        const lockState = isIdentifierLockedOut(normId, now);
        if (lockState.locked) {
          sendJson(res, 429, {
            error: "Too many verification attempts. Please wait and try again.",
            retryAfterSeconds: lockState.retryAfterSeconds,
          });
          return;
        }

        const { driver, ambiguous } = findUniqueDriverByIdOrNic(body.idNumber);
        if (ambiguous || !driver) {
          recordAuthFailure(clientIp, normId, now);
          sendJson(res, 401, { error: "Unable to verify driver account." });
          return;
        }

        if (driver.approval_status === "pending") {
          sendJson(res, 403, {
            error: "Your driver application is still pending Admin approval.",
            code: "DRIVER_PENDING",
          });
          return;
        }

        if (driver.approval_status === "rejected") {
          sendJson(res, 403, {
            error: "Your driver application was not approved.",
            code: "DRIVER_REJECTED",
          });
          return;
        }

        if (driver.approval_status !== "approved") {
          sendJson(res, 403, { error: "Driver account is not eligible for PIN verification." });
          return;
        }

        if (driver.blocked) {
          sendJson(res, 403, {
            error: "Your Driver Account is Blocked. Please contact Admin.",
            code: "DRIVER_BLOCKED",
          });
          return;
        }

        const driverLockKey = `drv:${driver.id}`;
        const driverLockState = isIdentifierLockedOut(driverLockKey, now);
        if (driverLockState.locked) {
          sendJson(res, 429, {
            error: "Too many verification attempts. Please wait and try again.",
            retryAfterSeconds: driverLockState.retryAfterSeconds,
          });
          return;
        }

        const purpose = body.purpose === "reset" ? "reset" : "setup";
        const pendingAdminReset = hasPendingAdminResetChallenge(driver.id, now);
        if (purpose === "setup" && driver.pin_hash) {
          sendJson(res, 400, {
            error: "A 6-digit PIN is already set for this account. Please use Forgot PIN.",
          });
          return;
        }
        if (purpose === "reset" && !driver.pin_hash && !pendingAdminReset) {
          sendJson(res, 400, {
            error: "No PIN is set yet for this account. Please use Set Your 6-Digit PIN.",
          });
          return;
        }

        const maskedPhone = maskPhoneNumber(driver.phone);
        if (!isSmsOtpConfigured() && pendingAdminReset) {
          sendJson(res, 200, {
            ok: true,
            maskedPhone,
            smsDelivered: false,
            selfVerifyAllowed: false,
            expiresInSeconds: Math.round(pinChallengeTtlMs / 1000),
            message: `An Admin verification code is already active for phone ${maskedPhone}. Enter that 6-digit code below.`,
          });
          return;
        }

        const { code } = createStoredPinChallenge(driver.id, purpose, now);
        const smsDelivered = await dispatchPinChallengeOtp({
          driver,
          maskedPhone,
          code,
          purpose,
        });

        const selfVerifyAllowed =
          !driver.pin_hash &&
          !isSmsOtpConfigured() &&
          !pendingAdminReset;

        sendJson(res, 200, {
          ok: true,
          maskedPhone,
          smsDelivered,
          selfVerifyAllowed,
          expiresInSeconds: Math.round(pinChallengeTtlMs / 1000),
          message: smsDelivered
            ? `OTP sent to ${maskedPhone}`
            : selfVerifyAllowed
              ? `SMS is not configured. Verify using your registered details (phone ${maskedPhone}, NIC, and vehicle number), or obtain a 6-digit code from Admin.`
              : `Verification needed for phone ${maskedPhone}. Contact AtoZ TukGo Admin to obtain your single-use setup/reset code.`,
        });
        return;
      }

      // ------------------------------------------------------------------
      // POST /api/auth/driver/pin/setup  (Set / Reset 6-Digit Driver PIN)
      // ------------------------------------------------------------------
      if (method === "POST" && pathname === "/api/auth/driver/pin/setup") {
        const now = Date.now();
        const clientIp = getClientIp(req);

        if (isIpRateLimited(clientIp, now)) {
          sendJson(res, 429, {
            error: "Too many PIN setup attempts. Please wait a minute and try again.",
          });
          return;
        }

        const body = await readJsonBody(req);
        if (!body.idNumber || typeof body.idNumber !== "string" || !body.idNumber.trim()) {
          sendJson(res, 400, { error: "Driver ID or NIC number is required." });
          return;
        }

        const normId = normalizeIdOrNic(body.idNumber);
        const lockState = isIdentifierLockedOut(normId, now);
        if (lockState.locked) {
          sendJson(res, 429, {
            error: "Too many failed attempts for this account. Please wait and try again.",
            retryAfterSeconds: lockState.retryAfterSeconds,
          });
          return;
        }

        const rawCode =
          typeof body.verificationCode === "string" ? body.verificationCode.trim() : "";
        const pinCheck = validateSixDigitPin(body.pin);
        if (!pinCheck.valid) {
          sendJson(res, 400, { error: pinCheck.error });
          return;
        }

        if (body.pin !== body.confirmPin) {
          sendJson(res, 400, { error: "PIN and Confirm PIN do not match." });
          return;
        }

        const { driver, ambiguous } = findUniqueDriverByIdOrNic(body.idNumber);
        if (ambiguous || !driver) {
          verifyPassword(rawCode || "000000", dummyHash);
          recordAuthFailure(clientIp, normId, now);
          sendJson(res, 401, { error: "Invalid Driver ID/NIC or verification details." });
          return;
        }

        if (driver.approval_status === "pending") {
          sendJson(res, 403, {
            error: "Your driver application is still pending Admin approval.",
            code: "DRIVER_PENDING",
          });
          return;
        }

        if (driver.approval_status === "rejected") {
          sendJson(res, 403, {
            error: "Your driver application was not approved.",
            code: "DRIVER_REJECTED",
          });
          return;
        }

        if (driver.approval_status !== "approved") {
          sendJson(res, 403, { error: "Driver account is not eligible for PIN setup." });
          return;
        }

        if (driver.blocked) {
          sendJson(res, 403, {
            error: "Your Driver Account is Blocked. Please contact Admin.",
            code: "DRIVER_BLOCKED",
          });
          return;
        }

        const driverLockKey = `drv:${driver.id}`;
        const driverLockState = isIdentifierLockedOut(driverLockKey, now);
        if (driverLockState.locked) {
          sendJson(res, 429, {
            error: "Too many failed attempts for this account. Please wait and try again.",
            retryAfterSeconds: driverLockState.retryAfterSeconds,
          });
          return;
        }

        const reqPurpose =
          body.purpose === "reset" ? "reset" : body.purpose === "setup" ? "setup" : "";
        if (reqPurpose === "setup" && driver.pin_hash) {
          sendJson(res, 400, {
            error: "A 6-digit PIN is already set for this account. Please use Forgot PIN.",
            code: "OTP_REQUIRED",
          });
          return;
        }
        if (reqPurpose === "reset" && !driver.pin_hash && !hasPendingAdminResetChallenge(driver.id, now)) {
          sendJson(res, 400, {
            error: "No PIN is set yet for this account. Please complete First-Time PIN Setup.",
          });
          return;
        }

        const canUseOwnershipFallback =
          !driver.pin_hash &&
          !isSmsOtpConfigured() &&
          !hasPendingAdminResetChallenge(driver.id, now) &&
          reqPurpose !== "reset";

        if (rawCode) {
          const codeCheck = validateSixDigitPin(rawCode);
          if (!codeCheck.valid) {
            sendJson(res, 400, { error: "Verification code must be 6 digits." });
            return;
          }

          const allowedPurposes = driver.pin_hash ? ["reset", "admin_reset"] : ["setup", "admin_reset"];
          const challenge = db
            .prepare(
              `SELECT * FROM driver_pin_challenges
               WHERE driver_id = ? AND used_at IS NULL AND purpose IN (?, ?)
               ORDER BY created_at DESC LIMIT 1`
            )
            .get(driver.id, allowedPurposes[0], allowedPurposes[1]);

          if (
            !challenge ||
            challenge.expires_at < now ||
            challenge.attempts >= pinChallengeMaxAttempts
          ) {
            verifyPassword(rawCode, dummyHash);
            recordAuthFailure(clientIp, normId, now);
            recordAuthFailure(clientIp, driverLockKey, now);
            sendJson(res, 401, { error: "Invalid or expired verification code." });
            return;
          }

          if (!verifyPassword(rawCode, challenge.code_hash)) {
            const nextAttempts = Number(challenge.attempts || 0) + 1;
            const exhaustTs = nextAttempts >= pinChallengeMaxAttempts ? now : null;
            db.prepare(
              "UPDATE driver_pin_challenges SET attempts = ?, used_at = COALESCE(?, used_at) WHERE id = ?"
            ).run(nextAttempts, exhaustTs, challenge.id);
            recordAuthFailure(clientIp, normId, now);
            recordAuthFailure(clientIp, driverLockKey, now);
            sendJson(res, 401, { error: "Invalid or expired verification code." });
            return;
          }

          db.prepare("UPDATE driver_pin_challenges SET used_at = ? WHERE id = ?").run(
            now,
            challenge.id
          );
        } else if (canUseOwnershipFallback) {
          const suppliedPhone = normalizePhoneDigits(body.registeredPhone);
          const suppliedNic = normalizeIdOrNic(body.nic);
          const suppliedReg = normalizeVehicleReg(body.vehicleReg);

          if (!suppliedPhone || !suppliedNic || !suppliedReg) {
            sendJson(res, 400, {
              error:
                "Please enter your Registered Phone Number, NIC Number, and Vehicle Registration Number (or a 6-digit verification code).",
            });
            return;
          }

          const storedPhone = normalizePhoneDigits(driver.phone);
          const storedNic = normalizeIdOrNic(driver.nic);
          const storedReg = normalizeVehicleReg(driver.reg_no);
          const detailsMatch =
            Boolean(storedPhone && storedNic && storedReg) &&
            suppliedPhone === storedPhone &&
            suppliedNic === storedNic &&
            suppliedReg === storedReg;

          if (!detailsMatch) {
            verifyPassword("000000", dummyHash);
            recordAuthFailure(clientIp, normId, now);
            recordAuthFailure(clientIp, driverLockKey, now);
            sendJson(res, 401, {
              error: "Verification details did not match this driver account.",
            });
            return;
          }
        } else {
          sendJson(res, 400, {
            error: "Verification code must be 6 digits.",
            code: "OTP_REQUIRED",
          });
          return;
        }

        const newPinHash = hashPassword(body.pin);
        db.prepare(
          "UPDATE drivers SET pin_hash = ?, pin_updated_at = ?, availability_status = 'offline', latest_location_at = NULL, updated_at = ? WHERE id = ?"
        ).run(newPinHash, now, now, driver.id);
        db.prepare(
          "UPDATE driver_pin_challenges SET used_at = ? WHERE driver_id = ? AND used_at IS NULL"
        ).run(now, driver.id);

        clearAuthFailures(clientIp, normId, driverLockKey);

        const updated = db.prepare("SELECT * FROM drivers WHERE id = ?").get(driver.id);
        const token = signToken(
          { sub: updated.id, role: "driver" },
          config.TOKEN_SECRET,
          config.TOKEN_TTL_SECONDS
        );
        sendJson(res, 200, {
          ok: true,
          message: "6-digit Driver PIN saved successfully.",
          token,
          driver: toDriverSelfDto(updated),
        });
        return;
      }

      // ------------------------------------------------------------------
      // POST /api/auth/admin/login
      // ------------------------------------------------------------------
      if (method === "POST" && pathname === "/api/auth/admin/login") {
        const body = await readJsonBody(req);
        if (
          !body.email ||
          typeof body.email !== "string" ||
          !body.password ||
          typeof body.password !== "string"
        ) {
          sendJson(res, 400, { error: "Admin email and password are required." });
          return;
        }
        const normalizedEmail = body.email.trim().toLowerCase();
        const admin = db
          .prepare("SELECT id, email, password_hash FROM admins WHERE lower(email) = ?")
          .get(normalizedEmail);

        if (!admin || !verifyPassword(body.password, admin.password_hash)) {
          sendJson(res, 401, { error: "Invalid email or password." });
          return;
        }

        const token = signToken(
          { sub: admin.id, email: admin.email, role: "admin" },
          config.TOKEN_SECRET,
          config.TOKEN_TTL_SECONDS
        );
        sendJson(res, 200, { token, role: "admin", email: admin.email });
        return;
      }

      // ------------------------------------------------------------------
      // GET /api/drivers/me
      // ------------------------------------------------------------------
      if (method === "GET" && pathname === "/api/drivers/me") {
        const auth = authenticate(req, "driver");
        if (!auth.ok) {
          sendJson(res, auth.status, { error: auth.error });
          return;
        }
        const driver = db.prepare("SELECT * FROM drivers WHERE id = ?").get(auth.payload.sub);
        if (!driver) {
          sendJson(res, 404, { error: "Driver not found." });
          return;
        }
        if (driver.blocked) {
          sendJson(res, 403, {
            error: "Your Driver Account is Blocked. Please contact Admin.",
            code: "DRIVER_BLOCKED",
          });
          return;
        }
        if (driver.approval_status !== "approved") {
          sendJson(res, 403, { error: "Driver account is not approved." });
          return;
        }
        sendJson(res, 200, { driver: toDriverSelfDto(driver) });
        return;
      }

      // ------------------------------------------------------------------
      // POST /api/drivers/availability
      // ------------------------------------------------------------------
      if (method === "POST" && pathname === "/api/drivers/availability") {
        const auth = authenticate(req, "driver");
        if (!auth.ok) {
          sendJson(res, auth.status, { error: auth.error });
          return;
        }
        const body = await readJsonBody(req);
        if (typeof body.available !== "boolean") {
          sendJson(res, 400, { error: "Request must include boolean field 'available'." });
          return;
        }

        const driver = db.prepare("SELECT * FROM drivers WHERE id = ?").get(auth.payload.sub);
        if (!driver) {
          sendJson(res, 404, { error: "Driver not found." });
          return;
        }

        if (body.available) {
          if (driver.approval_status !== "approved") {
            sendJson(res, 403, { error: "Driver account is not approved." });
            return;
          }
          if (driver.blocked) {
            sendJson(res, 403, { error: "Driver account is blocked by an administrator." });
            return;
          }
        }

        const nextStatus = body.available ? "available" : "offline";
        const now = Date.now();

        if (body.available) {
          db.prepare(
            "UPDATE drivers SET availability_status = ?, updated_at = ? WHERE id = ?"
          ).run(nextStatus, now, driver.id);
        } else {
          // Going offline stops publishing active location visibility immediately
          db.prepare(
            "UPDATE drivers SET availability_status = 'offline', latest_location_at = NULL, updated_at = ? WHERE id = ?"
          ).run(now, driver.id);
        }

        const updated = db.prepare("SELECT * FROM drivers WHERE id = ?").get(driver.id);
        sendJson(res, 200, {
          ok: true,
          driver: toDriverSelfDto(updated),
        });
        return;
      }

      // ------------------------------------------------------------------
      // POST /api/drivers/location
      // ------------------------------------------------------------------
      if (method === "POST" && pathname === "/api/drivers/location") {
        const auth = authenticate(req, "driver");
        if (!auth.ok) {
          sendJson(res, auth.status, { error: auth.error });
          return;
        }
        const body = await readJsonBody(req);
        const check = validateCoordinates(body.latitude, body.longitude, body.accuracy);
        if (!check.valid) {
          sendJson(res, 400, { error: check.error });
          return;
        }

        const driver = db.prepare("SELECT * FROM drivers WHERE id = ?").get(auth.payload.sub);
        if (!driver) {
          sendJson(res, 404, { error: "Driver not found." });
          return;
        }
        if (driver.approval_status !== "approved") {
          sendJson(res, 403, { error: "Unapproved drivers cannot publish location." });
          return;
        }
        if (driver.blocked) {
          sendJson(res, 403, { error: "Blocked drivers cannot publish location." });
          return;
        }
        if (driver.availability_status !== "available" && driver.availability_status !== "coming") {
          sendJson(res, 403, { error: "Offline drivers cannot publish active GPS location." });
          return;
        }

        const now = Date.now();
        db.prepare(`
          UPDATE drivers
          SET latest_latitude = ?, latest_longitude = ?, latest_accuracy = ?, latest_location_at = ?, updated_at = ?
          WHERE id = ?
        `).run(check.latitude, check.longitude, check.accuracy, now, now, driver.id);

        db.prepare(`
          INSERT INTO driver_locations (driver_id, latitude, longitude, accuracy, recorded_at)
          VALUES (?, ?, ?, ?, ?)
        `).run(driver.id, check.latitude, check.longitude, check.accuracy, now);

        sendJson(res, 200, {
          ok: true,
          driverId: driver.id,
          latitude: check.latitude,
          longitude: check.longitude,
          accuracy: check.accuracy,
          timestamp: new Date(now).toISOString(),
        });
        return;
      }

      // ------------------------------------------------------------------
      // GET /api/drivers/nearby?lat=...&lng=...&radius=5000
      // ------------------------------------------------------------------
      if (method === "GET" && pathname === "/api/drivers/nearby") {
        const latParam = parsedUrl.searchParams.get("lat");
        const lngParam = parsedUrl.searchParams.get("lng");
        const radiusParam = parsedUrl.searchParams.get("radius");

        if (latParam === null || lngParam === null) {
          sendJson(res, 400, { error: "Query parameters 'lat' and 'lng' are required." });
          return;
        }

        const latNum = Number(latParam);
        const lngNum = Number(lngParam);
        const check = validateCoordinates(latNum, lngNum);
        if (!check.valid) {
          sendJson(res, 400, { error: check.error });
          return;
        }

        const radiusMeters =
          radiusParam !== null ? Number(radiusParam) : config.DEFAULT_RADIUS_METERS;
        if (!Number.isFinite(radiusMeters) || radiusMeters <= 0 || radiusMeters > config.MAX_RADIUS_METERS) {
          sendJson(res, 400, {
            error: `Invalid radius: must be between 1 and ${config.MAX_RADIUS_METERS} meters.`,
          });
          return;
        }

        const now = Date.now();
        const freshCutoff = now - maxAgeMs;

        const candidates = db
          .prepare(`
            SELECT id, first_name, name, service_name, vehicle_type, reg_no, model, colour,
                   area, rating, phone, photo_url, availability_status,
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

        const nearby = [];
        for (const row of candidates) {
          const distanceMeters = haversineMeters(
            check.latitude,
            check.longitude,
            row.latest_latitude,
            row.latest_longitude
          );
          if (distanceMeters <= radiusMeters) {
            nearby.push(toCustomerNearbyDto(row, distanceMeters, now));
          }
        }

        nearby.sort((a, b) => a.distanceMeters - b.distanceMeters);

        sendJson(res, 200, {
          drivers: nearby,
          meta: {
            customerLatitude: check.latitude,
            customerLongitude: check.longitude,
            radiusMeters,
            locationMaxAgeSeconds: config.LOCATION_MAX_AGE_SECONDS,
            count: nearby.length,
          },
        });
        return;
      }

      // ------------------------------------------------------------------
      // POST /api/driver-requests  (Create request before driver accepts)
      // ------------------------------------------------------------------
      if (method === "POST" && pathname === "/api/driver-requests") {
        const body = await readJsonBody(req);
        if (!body.driverId || typeof body.driverId !== "string") {
          sendJson(res, 400, { error: "driverId is required." });
          return;
        }
        const driver = db.prepare("SELECT * FROM drivers WHERE id = ?").get(body.driverId);
        if (!driver) {
          sendJson(res, 404, { error: "Driver not found." });
          return;
        }
        if (
          driver.approval_status !== "approved" ||
          driver.blocked ||
          driver.availability_status !== "available"
        ) {
          sendJson(res, 403, { error: "Driver is not currently available for requests." });
          return;
        }

        let custLat = null;
        let custLng = null;
        if (body.customerLatitude !== undefined || body.customerLongitude !== undefined) {
          const check = validateCoordinates(body.customerLatitude, body.customerLongitude);
          if (!check.valid) {
            sendJson(res, 400, { error: check.error });
            return;
          }
          custLat = check.latitude;
          custLng = check.longitude;
        }

        const requestId = `req_${crypto.randomUUID().slice(0, 8)}`;
        const now = Date.now();
        db.prepare(`
          INSERT INTO driver_requests (id, driver_id, customer_latitude, customer_longitude, status, created_at, updated_at)
          VALUES (?, ?, ?, ?, 'pending', ?, ?)
        `).run(requestId, driver.id, custLat, custLng, now, now);

        sendJson(res, 201, {
          request: {
            id: requestId,
            driverId: driver.id,
            customerLatitude: custLat,
            customerLongitude: custLng,
            status: "pending",
          },
        });
        return;
      }

      // ------------------------------------------------------------------
      // POST /api/driver-requests/:requestId/accept -> COMING_TO_CUSTOMER
      // POST /api/driver-requests/:requestId/complete -> returns to available
      // ------------------------------------------------------------------
      const reqActionMatch = pathname.match(/^\/api\/driver-requests\/([^/]+)\/(accept|complete)$/);
      if (method === "POST" && reqActionMatch) {
        const auth = authenticate(req, "driver");
        if (!auth.ok) {
          sendJson(res, auth.status, { error: auth.error });
          return;
        }
        const [, requestId, action] = reqActionMatch;
        const reqRow = db.prepare("SELECT * FROM driver_requests WHERE id = ?").get(requestId);
        if (!reqRow) {
          sendJson(res, 404, { error: "Driver request not found." });
          return;
        }
        if (reqRow.driver_id !== auth.payload.sub) {
          sendJson(res, 403, { error: "Cannot modify another driver's request." });
          return;
        }
        const driver = db.prepare("SELECT * FROM drivers WHERE id = ?").get(auth.payload.sub);
        if (!driver || driver.approval_status !== "approved" || driver.blocked) {
          sendJson(res, 403, { error: "Driver account is not eligible." });
          return;
        }

        const now = Date.now();
        if (action === "accept") {
          db.prepare(
            "UPDATE driver_requests SET status = 'COMING_TO_CUSTOMER', updated_at = ? WHERE id = ?"
          ).run(now, requestId);
          db.prepare(
            "UPDATE drivers SET availability_status = 'coming', updated_at = ? WHERE id = ?"
          ).run(now, driver.id);
        } else {
          db.prepare(
            "UPDATE driver_requests SET status = 'completed', updated_at = ? WHERE id = ?"
          ).run(now, requestId);
          db.prepare(
            "UPDATE drivers SET availability_status = 'available', updated_at = ? WHERE id = ?"
          ).run(now, driver.id);
        }

        const updatedReq = db.prepare("SELECT * FROM driver_requests WHERE id = ?").get(requestId);
        const updatedDriver = db.prepare("SELECT * FROM drivers WHERE id = ?").get(driver.id);
        sendJson(res, 200, {
          ok: true,
          request: {
            id: updatedReq.id,
            driverId: updatedReq.driver_id,
            status: updatedReq.status,
          },
          driver: toDriverSelfDto(updatedDriver),
        });
        return;
      }

      // ------------------------------------------------------------------
      // POST /api/drivers/register  (Public Driver Application Submission)
      // ------------------------------------------------------------------
      if (method === "POST" && pathname === "/api/drivers/register") {
        const now = Date.now();
        const clientIp = getClientIp(req);
        if (isIpRateLimited(clientIp, now)) {
          sendJson(res, 429, {
            error: "Too many registration attempts. Please wait a minute and try again.",
          });
          return;
        }

        const body = await readJsonBody(req, 1048576);
        const fullName = typeof body.fullName === "string" ? body.fullName.trim().replace(/\s+/g, " ") : "";
        const nicRaw = typeof body.nic === "string" ? body.nic.trim() : "";
        const phoneRaw = typeof body.phone === "string" ? body.phone.trim() : "";
        const whatsappRaw = typeof body.whatsapp === "string" ? body.whatsapp.trim() : "";
        const emailRaw = typeof body.email === "string" ? body.email.trim() : "";
        const vehicleRegRaw =
          typeof body.vehicleReg === "string" ? body.vehicleReg.trim().replace(/\s+/g, " ") : "";
        const vehicleTypeRaw =
          typeof body.vehicleType === "string" ? body.vehicleType.trim() : "";
        const vehicleModel =
          typeof body.vehicleModel === "string" ? body.vehicleModel.trim().replace(/\s+/g, " ") : "";
        const vehicleColour =
          typeof body.vehicleColour === "string" ? body.vehicleColour.trim().replace(/\s+/g, " ") : "";
        const province = typeof body.province === "string" ? body.province.trim() : "";
        const district = typeof body.district === "string" ? body.district.trim() : "";
        const dsDivision =
          typeof body.dsDivision === "string"
            ? body.dsDivision.trim()
            : typeof body.ds_division === "string"
              ? body.ds_division.trim()
              : "";
        const townInput =
          typeof body.town === "string"
            ? body.town
            : typeof body.cityTown === "string"
              ? body.cityTown
              : "";
        const town = townInput.trim().replace(/\s+/g, " ");

        if (fullName.length < 2 || fullName.length > 120) {
          sendJson(res, 400, { error: "Full Name is required (2–120 characters)." });
          return;
        }
        if (!isValidSriLankanNic(nicRaw)) {
          sendJson(res, 400, {
            error: "Please enter a valid Sri Lankan NIC number (e.g. 901234567V or 199012345678).",
          });
          return;
        }
        if (!isValidSriLankanPhone(phoneRaw)) {
          sendJson(res, 400, { error: "Please enter a valid 10-digit Sri Lankan phone number." });
          return;
        }
        if (!isValidSriLankanPhone(whatsappRaw)) {
          sendJson(res, 400, { error: "Please enter a valid 10-digit Sri Lankan WhatsApp number." });
          return;
        }
        if (emailRaw && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw)) {
          sendJson(res, 400, { error: "Please enter a valid email address." });
          return;
        }
        if (!/^[A-Z0-9][A-Z0-9 -]{3,19}$/i.test(vehicleRegRaw)) {
          sendJson(res, 400, { error: "Please enter a valid Vehicle Registration Number." });
          return;
        }
        if (!["Tuk / Three-Wheeler", "Tuk"].includes(vehicleTypeRaw)) {
          sendJson(res, 400, { error: "Vehicle Type must be Tuk / Three-Wheeler." });
          return;
        }
        if (vehicleModel.length < 2 || vehicleModel.length > 80) {
          sendJson(res, 400, { error: "Vehicle Model is required." });
          return;
        }
        if (vehicleColour.length < 2 || vehicleColour.length > 50) {
          sendJson(res, 400, { error: "Vehicle Colour is required." });
          return;
        }
        const locCheck = validateLocationHierarchy({
          province,
          district,
          dsDivision,
          town,
        });
        if (!locCheck.valid) {
          sendJson(res, 400, { error: locCheck.error });
          return;
        }
        const loc = locCheck.normalized;
        if (body.agreeTerms !== true) {
          sendJson(res, 400, { error: "You must agree to the AtoZ TukGo Terms & Conditions." });
          return;
        }

        const driverPhotoCheck = parseValidatedPhotoDataUrl(body.driverPhoto, "Driver Photo");
        if (driverPhotoCheck.error) {
          sendJson(res, 400, { error: driverPhotoCheck.error });
          return;
        }
        const vehiclePhotoCheck = parseValidatedPhotoDataUrl(body.vehiclePhoto, "Vehicle Photo");
        if (vehiclePhotoCheck.error) {
          sendJson(res, 400, { error: vehiclePhotoCheck.error });
          return;
        }

        const normNic = normalizeIdOrNic(nicRaw);
        const normPhone = normalizePhoneDigits(phoneRaw);
        const normReg = normalizeVehicleReg(vehicleRegRaw);
        const existingDrivers = db.prepare("SELECT nic, phone, reg_no FROM drivers").all();

        for (const existing of existingDrivers) {
          if (existing.nic && normalizeIdOrNic(existing.nic) === normNic) {
            sendJson(res, 409, {
              error: "A driver application with this NIC number already exists.",
            });
            return;
          }
          if (existing.phone && normalizePhoneDigits(existing.phone) === normPhone) {
            sendJson(res, 409, {
              error: "A driver application with this phone number already exists.",
            });
            return;
          }
          if (existing.reg_no && normalizeVehicleReg(existing.reg_no) === normReg) {
            sendJson(res, 409, {
              error: "A driver application with this vehicle registration number already exists.",
            });
            return;
          }
        }

        const firstName = fullName.split(" ")[0] || fullName;
        const serviceName = `${firstName} Tuk Service`;
        const normalizedNicStored = normNic;
        const normalizedRegStored = vehicleRegRaw.toUpperCase();
        const districtShort = loc.district.replace(/\s+District$/i, "");
        const areaDisplay = `${loc.town}, ${districtShort}`;
        const photoUrl = driverPhotoCheck.dataUrl || "assets/driver-nimal.jpg";
        const placeholderHash = hashPassword(crypto.randomBytes(24).toString("hex"));

        const driverId = `drv_${crypto.randomUUID().replace(/-/g, "").slice(0, 10)}`;
        const appId = generateNextAppId(db);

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
          appId,
          firstName,
          fullName,
          serviceName,
          phoneRaw,
          whatsappRaw,
          normalizedNicStored,
          placeholderHash,
          vehicleTypeRaw,
          normalizedRegStored,
          vehicleModel,
          vehicleColour,
          areaDisplay,
          loc.province,
          loc.district,
          loc.dsDivision,
          loc.town,
          photoUrl,
          now,
          now
        );

        const created = db.prepare("SELECT * FROM drivers WHERE id = ?").get(driverId);
        sendJson(res, 201, {
          ok: true,
          applicationId: created.app_id,
          status: created.approval_status,
          driver: toDriverSelfDto(created),
        });
        return;
      }

      // ------------------------------------------------------------------
      // ADMIN ENDPOINTS (requireAdmin)
      // ------------------------------------------------------------------
      if (method === "GET" && pathname === "/api/admin/drivers") {
        const auth = authenticate(req, "admin");
        if (!auth.ok) {
          sendJson(res, auth.status, { error: auth.error });
          return;
        }
        const now = Date.now();
        const rows = db.prepare("SELECT * FROM drivers ORDER BY created_at DESC").all();
        sendJson(res, 200, {
          drivers: rows.map((r) => toAdminDriverDto(r, now, maxAgeMs)),
        });
        return;
      }

      const adminDriverAction = pathname.match(
        /^\/api\/admin\/drivers\/([^/]+)\/(approve|reject|block|unblock|payment|reset-pin)$/
      );
      if (method === "POST" && adminDriverAction) {
        const auth = authenticate(req, "admin");
        if (!auth.ok) {
          sendJson(res, auth.status, { error: auth.error });
          return;
        }
        const [, driverId, action] = adminDriverAction;
        const driver = db.prepare("SELECT * FROM drivers WHERE id = ?").get(driverId);
        if (!driver) {
          sendJson(res, 404, { error: "Driver not found." });
          return;
        }

        const body = await readJsonBody(req);
        const now = Date.now();
        let resetChallenge = null;

        if (action === "approve") {
          db.prepare(
            "UPDATE drivers SET approval_status = 'approved', availability_status = 'offline', updated_at = ? WHERE id = ?"
          ).run(now, driverId);
        } else if (action === "reject") {
          db.prepare(
            "UPDATE drivers SET approval_status = 'rejected', availability_status = 'offline', latest_location_at = NULL, updated_at = ? WHERE id = ?"
          ).run(now, driverId);
        } else if (action === "block") {
          const reason =
            typeof body.reason === "string" && body.reason.trim()
              ? body.reason.trim()
              : driver.payment_status === "overdue"
                ? "Payment not received by the required date."
                : "Blocked by administrator.";
          const blockedDate =
            typeof body.blockedDate === "string" && body.blockedDate.trim()
              ? body.blockedDate.trim()
              : new Date(now).toLocaleDateString("en-GB", {
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                });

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
        } else if (action === "unblock") {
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
        } else if (action === "payment") {
          const status = body.paymentStatus;
          if (!["paid", "due", "overdue"].includes(status)) {
            sendJson(res, 400, { error: "Invalid paymentStatus: must be paid, due, or overdue." });
            return;
          }
          const dueDate =
            typeof body.dueDate === "string" && body.dueDate.trim()
              ? body.dueDate.trim()
              : status === "paid"
                ? "25 December 2026"
                : driver.due_date;
          db.prepare(
            "UPDATE drivers SET payment_status = ?, due_date = ?, updated_at = ? WHERE id = ?"
          ).run(status, dueDate, now, driverId);
        } else if (action === "reset-pin") {
          // Invalidate driver's existing PIN; Admin never sets or views the driver's new PIN
          db.prepare(
            "UPDATE drivers SET pin_hash = NULL, pin_updated_at = NULL, updated_at = ? WHERE id = ?"
          ).run(now, driverId);
          db.prepare(
            "UPDATE driver_pin_challenges SET used_at = ? WHERE driver_id = ? AND used_at IS NULL"
          ).run(now, driverId);

          if (driver.approval_status === "approved" && !driver.blocked) {
            const created = createStoredPinChallenge(driver.id, "admin_reset", now);
            resetChallenge = {
              verificationCode: created.code,
              maskedPhone: maskPhoneNumber(driver.phone),
              expiresInSeconds: Math.round(pinChallengeTtlMs / 1000),
            };
          }
        }

        const updated = db.prepare("SELECT * FROM drivers WHERE id = ?").get(driverId);
        sendJson(res, 200, {
          ok: true,
          driver: toAdminDriverDto(updated, now, maxAgeMs),
          ...(resetChallenge ? { resetChallenge } : {}),
        });
        return;
      }

      function permanentlyDeleteDriverRecord(driverId, expectedApprovalStatus) {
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
      }

      const adminPermDeleteMatch = pathname.match(
        /^\/api\/admin\/drivers\/([^/]+)\/permanent$/
      );
      if (method === "DELETE" && adminPermDeleteMatch) {
        const auth = authenticate(req, "admin");
        if (!auth.ok) {
          sendJson(res, auth.status, { error: auth.error });
          return;
        }
        const driverId = decodeURIComponent(adminPermDeleteMatch[1]);
        const driver = db
          .prepare("SELECT id, app_id, approval_status FROM drivers WHERE id = ?")
          .get(driverId);
        if (!driver) {
          sendJson(res, 404, { error: "Driver application not found." });
          return;
        }
        if (driver.approval_status !== "rejected") {
          sendJson(res, 409, {
            error: "Only rejected applications can be permanently deleted.",
          });
          return;
        }

        permanentlyDeleteDriverRecord(driverId, "rejected");

        sendJson(res, 200, {
          ok: true,
          deletedId: driver.id,
          appId: driver.app_id,
          message: "Application deleted successfully.",
        });
        return;
      }

      const adminApprovedPermDeleteMatch = pathname.match(
        /^\/api\/admin\/drivers\/([^/]+)\/permanent-approved$/
      );
      if (method === "DELETE" && adminApprovedPermDeleteMatch) {
        const auth = authenticate(req, "admin");
        if (!auth.ok) {
          sendJson(res, auth.status, { error: auth.error });
          return;
        }
        const driverId = decodeURIComponent(adminApprovedPermDeleteMatch[1]);
        const driver = db
          .prepare("SELECT id, app_id, approval_status FROM drivers WHERE id = ?")
          .get(driverId);
        if (!driver) {
          sendJson(res, 404, { error: "Driver not found." });
          return;
        }
        if (driver.approval_status !== "approved") {
          sendJson(res, 409, {
            error: "Only approved drivers can be permanently deleted via this endpoint.",
          });
          return;
        }

        permanentlyDeleteDriverRecord(driverId, "approved");

        sendJson(res, 200, {
          ok: true,
          deletedId: driver.id,
          appId: driver.app_id,
          message: "Approved driver permanently deleted.",
        });
        return;
      }

      const adminLocationMatch = pathname.match(/^\/api\/admin\/drivers\/([^/]+)\/location$/);
      if (method === "POST" && adminLocationMatch) {
        const auth = authenticate(req, "admin");
        if (!auth.ok) {
          sendJson(res, auth.status, { error: auth.error });
          return;
        }
        const driverId = decodeURIComponent(adminLocationMatch[1]);
        const driver = db.prepare("SELECT id FROM drivers WHERE id = ?").get(driverId);
        if (!driver) {
          sendJson(res, 404, { error: "Driver not found." });
          return;
        }

        const body = await readJsonBody(req);
        const province = typeof body.province === "string" ? body.province.trim() : "";
        const district = typeof body.district === "string" ? body.district.trim() : "";
        const dsDivision =
          typeof body.dsDivision === "string"
            ? body.dsDivision.trim()
            : typeof body.ds_division === "string"
              ? body.ds_division.trim()
              : "";
        const town = typeof body.town === "string" ? body.town.trim() : "";

        const locCheck = validateLocationHierarchy({
          province,
          district,
          dsDivision,
          town,
        });
        if (!locCheck.valid) {
          sendJson(res, 400, { error: locCheck.error });
          return;
        }
        const loc = locCheck.normalized;

        const now = Date.now();
        db.prepare(
          `UPDATE drivers
             SET province = ?, district = ?, ds_division = ?, town = ?, updated_at = ?
           WHERE id = ?`
        ).run(
          loc.province,
          loc.district,
          loc.dsDivision,
          loc.town,
          now,
          driverId
        );

        const updated = db.prepare("SELECT * FROM drivers WHERE id = ?").get(driverId);
        sendJson(res, 200, {
          ok: true,
          driver: toAdminDriverDto(updated, now, config.gpsMaxAgeMs),
        });
        return;
      }

      sendJson(res, 404, { error: "API route not found." });
    } catch (err) {
      const code = err && err.statusCode ? err.statusCode : 500;
      const msg = code < 500 ? err.message : "Internal server error.";
      sendJson(res, code, { error: msg });
    }
  };
}

function createHttpServer({ db, config }) {
  const handler = createApp({ db, config });
  return http.createServer(handler);
}

module.exports = {
  createApp,
  createHttpServer,
};
