"use strict";

const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const baseConfig = require("../server/config");
const { hashPassword } = require("../server/auth");
const { openDatabase } = require("../server/db");
const { createApp, createHttpServer } = require("../server/app");
const {
  resolveDbDriver,
  assertSupportedDbDriver,
  createStore,
  createRateLimiter,
} = require("../server/repos");

async function jsonFetch(baseUrl, path, { method = "GET", token = null, body = null } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== null ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

describe("AtoZ TukGo Real API + GPS + Driver ID/NIC Auth Integration Tests", () => {
  let db;
  let server;
  let baseUrl;
  let nimalToken;
  let sunilToken;
  let adminToken;
  let prevSeedDemoEnv;

  const testConfig = {
    ...baseConfig,
    LOCATION_MAX_AGE_SECONDS: 60,
    TOKEN_SECRET: crypto.randomBytes(32).toString("hex"),
    DRIVER_LOGIN_WINDOW_MS: 60 * 1000,
    DRIVER_LOGIN_MAX_ATTEMPTS: 50,
    DRIVER_ID_MAX_ATTEMPTS: 20,
    DRIVER_ID_LOCKOUT_MS: 60 * 1000,
  };

  const testAdminEmail = "nilan1616@gmail.com";
  const testAdminPassword = `test-admin-${crypto.randomBytes(8).toString("hex")}`;
  const nimalPin = "048291";
  const sunilPin = "739104";

  before(async () => {
    prevSeedDemoEnv = process.env.ATOZ_SEED_DEMO;
    process.env.ATOZ_SEED_DEMO = "1";
    db = openDatabase(":memory:");
    db.prepare("UPDATE admins SET password_hash = ? WHERE lower(email) = ?").run(
      hashPassword(testAdminPassword),
      testAdminEmail
    );
    server = createHttpServer({ db, config: testConfig });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;

    // Authenticate Admin via email + password (unchanged Admin flow)
    const adminLoginRes = await jsonFetch(baseUrl, "/api/auth/admin/login", {
      method: "POST",
      body: { email: testAdminEmail, password: testAdminPassword },
    });
    assert.equal(adminLoginRes.status, 200);
    adminToken = adminLoginRes.data.token;

    // Existing approved drivers start with NO predictable PIN -> must complete Set PIN first
    const needSetupRes = await jsonFetch(baseUrl, "/api/auth/driver/login", {
      method: "POST",
      body: { idNumber: "1988 1234 5678", pin: "000000" },
    });
    assert.equal(needSetupRes.status, 403);
    assert.equal(needSetupRes.data.code, "PIN_SETUP_REQUIRED");
    assert.equal(needSetupRes.data.maskedPhone, "******8821");

    // Admin issues one-time setup verification code for Nimal (Admin never sees driver's PIN)
    const nimalReset = await jsonFetch(baseUrl, "/api/admin/drivers/nimal/reset-pin", {
      method: "POST",
      token: adminToken,
    });
    assert.equal(nimalReset.status, 200);
    assert.ok(/^\d{6}$/.test(nimalReset.data.resetChallenge.verificationCode));

    const nimalSetup = await jsonFetch(baseUrl, "/api/auth/driver/pin/setup", {
      method: "POST",
      body: {
        idNumber: "1988 1234 5678",
        verificationCode: nimalReset.data.resetChallenge.verificationCode,
        pin: nimalPin,
        confirmPin: nimalPin,
      },
    });
    assert.equal(nimalSetup.status, 200);
    assert.equal(nimalSetup.data.driver.hasPin, true);
    assert.equal(nimalSetup.data.driver.pinHash, undefined);

    // Same setup for Sunil
    const sunilReset = await jsonFetch(baseUrl, "/api/admin/drivers/sunil/reset-pin", {
      method: "POST",
      token: adminToken,
    });
    assert.equal(sunilReset.status, 200);
    const sunilSetup = await jsonFetch(baseUrl, "/api/auth/driver/pin/setup", {
      method: "POST",
      body: {
        idNumber: "atg-000119",
        verificationCode: sunilReset.data.resetChallenge.verificationCode,
        pin: sunilPin,
        confirmPin: sunilPin,
      },
    });
    assert.equal(sunilSetup.status, 200);

    // Authenticate approved drivers via ID/NIC + 6-digit PIN
    const nimalLogin = await jsonFetch(baseUrl, "/api/auth/driver/login", {
      method: "POST",
      body: { idNumber: "1988 1234 5678", pin: nimalPin },
    });
    assert.equal(nimalLogin.status, 200);
    assert.equal(nimalLogin.data.driver.availabilityStatus, "offline");
    assert.equal(nimalLogin.data.driver.passwordHash, undefined);
    assert.equal(nimalLogin.data.driver.pinHash, undefined);
    assert.equal(nimalLogin.data.driver.pin, undefined);
    assert.equal(nimalLogin.data.driver.nic, undefined);
    nimalToken = nimalLogin.data.token;

    const sunilLogin = await jsonFetch(baseUrl, "/api/auth/driver/login", {
      method: "POST",
      body: { idNumber: "atg-000119", pin: sunilPin },
    });
    assert.equal(sunilLogin.status, 200);
    sunilToken = sunilLogin.data.token;
  });

  after(async () => {
    if (prevSeedDemoEnv === undefined) {
      delete process.env.ATOZ_SEED_DEMO;
    } else {
      process.env.ATOZ_SEED_DEMO = prevSeedDemoEnv;
    }
    await new Promise((resolve) => server.close(resolve));
    db.close();
  });

  it("1. Driver ID/NIC + PIN auth: valid Approved ID+PIN succeeds; Unknown/WrongPIN/Pending/Rejected/Blocked rejected", async () => {
    // Unknown ID + PIN -> 401 generic error
    const unknownRes = await jsonFetch(baseUrl, "/api/auth/driver/login", {
      method: "POST",
      body: { idNumber: "999999999V", pin: "123456" },
    });
    assert.equal(unknownRes.status, 401);
    assert.equal(unknownRes.data.error, "Invalid Driver ID/NIC or PIN.");

    // Wrong PIN for Nimal -> identical 401 generic error
    const wrongPinRes = await jsonFetch(baseUrl, "/api/auth/driver/login", {
      method: "POST",
      body: { idNumber: "ATG-000124", pin: "999999" },
    });
    assert.equal(wrongPinRes.status, 401);
    assert.equal(wrongPinRes.data.error, "Invalid Driver ID/NIC or PIN.");

    // Client cannot impersonate via driverId body field
    const impersonateRes = await jsonFetch(baseUrl, "/api/auth/driver/login", {
      method: "POST",
      body: { driverId: "nimal", pin: nimalPin },
    });
    assert.equal(impersonateRes.status, 400);

    // Pending Driver ID (Kavinda: ATG-000125 / 199502348712) -> 403
    const pendingRes = await jsonFetch(baseUrl, "/api/auth/driver/login", {
      method: "POST",
      body: { idNumber: "199502348712", pin: "123456" },
    });
    assert.equal(pendingRes.status, 403);
    assert.equal(pendingRes.data.error, "Your driver application is still pending Admin approval.");

    // Blocked Driver ID (Saman: ATG-000094 / 198501239845) -> 403
    const blockedRes = await jsonFetch(baseUrl, "/api/auth/driver/login", {
      method: "POST",
      body: { idNumber: "198501239845", pin: "123456" },
    });
    assert.equal(blockedRes.status, 403);
    assert.equal(blockedRes.data.error, "Your Driver Account is Blocked. Please contact Admin.");

    // Rejected Driver ID (Amal marked rejected temporarily, then restored) -> 403
    await jsonFetch(baseUrl, "/api/admin/drivers/amal/reject", {
      method: "POST",
      token: adminToken,
    });
    const rejectedRes = await jsonFetch(baseUrl, "/api/auth/driver/login", {
      method: "POST",
      body: { idNumber: "198611234509", pin: "123456" },
    });
    assert.equal(rejectedRes.status, 403);
    await jsonFetch(baseUrl, "/api/admin/drivers/amal/approve", {
      method: "POST",
      token: adminToken,
    });
  });

  it("2. Driver token accesses Driver APIs; unauthenticated/customer cannot access Driver APIs; Driver cannot access Admin APIs", async () => {
    const meRes = await jsonFetch(baseUrl, "/api/drivers/me", { token: nimalToken });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.data.driver.id, "nimal");

    const unauthMe = await jsonFetch(baseUrl, "/api/drivers/me");
    assert.equal(unauthMe.status, 401);

    const unauthAvail = await jsonFetch(baseUrl, "/api/drivers/availability", {
      method: "POST",
      body: { available: true },
    });
    assert.equal(unauthAvail.status, 401);

    const driverAdminAttempt = await jsonFetch(baseUrl, "/api/admin/drivers", {
      token: nimalToken,
    });
    assert.equal(driverAdminAttempt.status, 403);
  });

  it("3. Approved + Available + fresh GPS -> visible with real calculated distance & zero private fields", async () => {
    const avail = await jsonFetch(baseUrl, "/api/drivers/availability", {
      method: "POST",
      token: nimalToken,
      body: { available: true },
    });
    assert.equal(avail.status, 200);
    assert.equal(avail.data.driver.availabilityStatus, "available");

    const loc = await jsonFetch(baseUrl, "/api/drivers/location", {
      method: "POST",
      token: nimalToken,
      body: { latitude: 6.9174, longitude: 79.8612, accuracy: 12 },
    });
    assert.equal(loc.status, 200);

    const nearby = await jsonFetch(
      baseUrl,
      "/api/drivers/nearby?lat=6.9147&lng=79.8612&radius=5000"
    );
    assert.equal(nearby.status, 200);
    assert.equal(nearby.data.drivers.length, 1);

    const d = nearby.data.drivers[0];
    assert.equal(d.id, "nimal");
    assert.ok(d.distanceMeters > 250 && d.distanceMeters < 350);
    assert.equal(d.nic, undefined);
    assert.equal(d.passwordHash, undefined);
    assert.equal(d.paymentStatus, undefined);
  });

  it("4. Approved + Offline -> invisible on nearby API", async () => {
    const nearby = await jsonFetch(
      baseUrl,
      "/api/drivers/nearby?lat=6.9147&lng=79.8612&radius=5000"
    );
    assert.equal(nearby.data.drivers.some((d) => d.id === "sunil"), false);
  });

  it("5. Stale GPS (> LOCATION_MAX_AGE_SECONDS) -> invisible", async () => {
    await jsonFetch(baseUrl, "/api/drivers/availability", {
      method: "POST",
      token: sunilToken,
      body: { available: true },
    });
    await jsonFetch(baseUrl, "/api/drivers/location", {
      method: "POST",
      token: sunilToken,
      body: { latitude: 6.915, longitude: 79.862, accuracy: 15 },
    });

    const staleMs = Date.now() - (testConfig.LOCATION_MAX_AGE_SECONDS + 30) * 1000;
    db.prepare("UPDATE drivers SET latest_location_at = ? WHERE id = 'sunil'").run(staleMs);

    const nearby = await jsonFetch(
      baseUrl,
      "/api/drivers/nearby?lat=6.9147&lng=79.8612&radius=5000"
    );
    assert.equal(nearby.data.drivers.some((d) => d.id === "sunil"), false);
  });

  it("6. Invalid latitude/longitude -> rejected (400 Bad Request)", async () => {
    const badLat = await jsonFetch(baseUrl, "/api/drivers/location", {
      method: "POST",
      token: nimalToken,
      body: { latitude: 95, longitude: 79.8612, accuracy: 10 },
    });
    assert.equal(badLat.status, 400);

    const badLng = await jsonFetch(baseUrl, "/api/drivers/location", {
      method: "POST",
      token: nimalToken,
      body: { latitude: 6.9271, longitude: 185, accuracy: 10 },
    });
    assert.equal(badLng.status, 400);
  });

  it("7. Unauthorized location update -> rejected (401 / 403)", async () => {
    const noToken = await jsonFetch(baseUrl, "/api/drivers/location", {
      method: "POST",
      body: { latitude: 6.9271, longitude: 79.8612, accuracy: 10 },
    });
    assert.equal(noToken.status, 401);

    const wrongRole = await jsonFetch(baseUrl, "/api/drivers/location", {
      method: "POST",
      token: adminToken,
      body: { latitude: 6.9271, longitude: 79.8612, accuracy: 10 },
    });
    assert.equal(wrongRole.status, 403);
  });

  it("8. Nearby radius filtering -> excludes out-of-radius drivers accurately", async () => {
    await jsonFetch(baseUrl, "/api/drivers/location", {
      method: "POST",
      token: sunilToken,
      body: { latitude: 6.9228, longitude: 79.8612, accuracy: 10 },
    });

    const within500 = await jsonFetch(
      baseUrl,
      "/api/drivers/nearby?lat=6.9147&lng=79.8612&radius=500"
    );
    assert.equal(within500.data.drivers.some((d) => d.id === "nimal"), true);
    assert.equal(within500.data.drivers.some((d) => d.id === "sunil"), false);

    const within1500 = await jsonFetch(
      baseUrl,
      "/api/drivers/nearby?lat=6.9147&lng=79.8612&radius=1500"
    );
    assert.equal(within1500.data.drivers.some((d) => d.id === "nimal"), true);
    assert.equal(within1500.data.drivers.some((d) => d.id === "sunil"), true);
  });

  it("9. Driver goes Offline -> stops visibility & rejects offline GPS", async () => {
    const off = await jsonFetch(baseUrl, "/api/drivers/availability", {
      method: "POST",
      token: sunilToken,
      body: { available: false },
    });
    assert.equal(off.status, 200);

    const nearby = await jsonFetch(
      baseUrl,
      "/api/drivers/nearby?lat=6.9147&lng=79.8612&radius=5000"
    );
    assert.equal(nearby.data.drivers.some((d) => d.id === "sunil"), false);

    const locWhileOffline = await jsonFetch(baseUrl, "/api/drivers/location", {
      method: "POST",
      token: sunilToken,
      body: { latitude: 6.915, longitude: 79.8612, accuracy: 10 },
    });
    assert.equal(locWhileOffline.status, 403);
  });

  it("10. Admin block blocks existing driver session/login; Unblock keeps driver OFFLINE until manual GO AVAILABLE", async () => {
    const blockRes = await jsonFetch(baseUrl, "/api/admin/drivers/nimal/block", {
      method: "POST",
      token: adminToken,
      body: { reason: "Payment overdue" },
    });
    assert.equal(blockRes.status, 200);
    assert.equal(blockRes.data.driver.blocked, true);

    // Blocked driver disappears from customer map & loses active /me + login access
    const nearbyAfterBlock = await jsonFetch(
      baseUrl,
      "/api/drivers/nearby?lat=6.9147&lng=79.8612&radius=5000"
    );
    assert.equal(nearbyAfterBlock.data.drivers.some((d) => d.id === "nimal"), false);

    const blockedMe = await jsonFetch(baseUrl, "/api/drivers/me", { token: nimalToken });
    assert.equal(blockedMe.status, 403);

    const blockedLogin = await jsonFetch(baseUrl, "/api/auth/driver/login", {
      method: "POST",
      body: { idNumber: "198812345678", pin: nimalPin },
    });
    assert.equal(blockedLogin.status, 403);

    // Admin unblocks -> remains OFFLINE until manual GO AVAILABLE
    const unblockRes = await jsonFetch(baseUrl, "/api/admin/drivers/nimal/unblock", {
      method: "POST",
      token: adminToken,
    });
    assert.equal(unblockRes.status, 200);
    assert.equal(unblockRes.data.driver.blocked, false);
    assert.equal(unblockRes.data.driver.availabilityStatus, "offline");

    // Re-login after unblock -> succeeds with PIN and starts OFFLINE
    const relogin = await jsonFetch(baseUrl, "/api/auth/driver/login", {
      method: "POST",
      body: { idNumber: "ATG-000124", pin: nimalPin },
    });
    assert.equal(relogin.status, 200);
    assert.equal(relogin.data.driver.availabilityStatus, "offline");
    nimalToken = relogin.data.token;
  });

  it("11. Coming to You request flow & existing Admin auth security unchanged", async () => {
    await jsonFetch(baseUrl, "/api/drivers/availability", {
      method: "POST",
      token: nimalToken,
      body: { available: true },
    });
    await jsonFetch(baseUrl, "/api/drivers/location", {
      method: "POST",
      token: nimalToken,
      body: { latitude: 6.9174, longitude: 79.8612, accuracy: 10 },
    });

    const created = await jsonFetch(baseUrl, "/api/driver-requests", {
      method: "POST",
      body: { driverId: "nimal", customerLatitude: 6.9147, customerLongitude: 79.8612 },
    });
    assert.equal(created.status, 201);

    const accepted = await jsonFetch(
      baseUrl,
      `/api/driver-requests/${created.data.request.id}/accept`,
      { method: "POST", token: nimalToken }
    );
    assert.equal(accepted.status, 200);
    assert.equal(accepted.data.request.status, "COMING_TO_CUSTOMER");

    const completed = await jsonFetch(
      baseUrl,
      `/api/driver-requests/${created.data.request.id}/complete`,
      { method: "POST", token: nimalToken }
    );
    assert.equal(completed.status, 200);
    assert.equal(completed.data.driver.availabilityStatus, "available");

    // Admin auth checks still intact
    const wrongAdminPass = await jsonFetch(baseUrl, "/api/auth/admin/login", {
      method: "POST",
      body: { email: testAdminEmail, password: "wrong-password" },
    });
    assert.equal(wrongAdminPass.status, 401);

    const unauthAdmin = await jsonFetch(baseUrl, "/api/admin/drivers");
    assert.equal(unauthAdmin.status, 401);
  });

  it("12. Dual rate limiting protects Driver Login by IP and per Driver Identifier (proxy-safe)", async () => {
    const rlDb = openDatabase(":memory:");
    const http = require("node:http");
    const rlHandler = createApp({
      db: rlDb,
      config: {
        ...testConfig,
        DRIVER_LOGIN_MAX_ATTEMPTS: 3,
        DRIVER_ID_MAX_ATTEMPTS: 3,
        TRUST_PROXY: true,
      },
    });
    const rlServer = http.createServer(rlHandler);
    await new Promise((resolve) => rlServer.listen(0, "127.0.0.1", resolve));
    const rlUrl = `http://127.0.0.1:${rlServer.address().port}`;

    // Per-identifier throttling across rotating IPs
    for (let i = 0; i < 3; i += 1) {
      const r = await fetch(`${rlUrl}/api/auth/driver/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Forwarded-For": `203.0.113.${10 + i}`,
        },
        body: JSON.stringify({ idNumber: "SAME-TARGET-ID", pin: "111111" }),
      });
      assert.equal(r.status, 401);
    }
    const idLocked429 = await fetch(`${rlUrl}/api/auth/driver/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": "203.0.113.99",
      },
      body: JSON.stringify({ idNumber: "SAME-TARGET-ID", pin: "111111" }),
    });
    assert.equal(idLocked429.status, 429);

    // Another driver from a different forwarded IP is NOT blocked by SAME-TARGET-ID failures
    const otherDriverRes = await fetch(`${rlUrl}/api/auth/driver/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": "198.51.100.25",
      },
      body: JSON.stringify({ idNumber: "198812345678", pin: "000000" }),
    });
    assert.equal(otherDriverRes.status, 403); // PIN_SETUP_REQUIRED, not 429!

    // Per-IP spraying cap also triggers 429
    for (let i = 0; i < 3; i += 1) {
      const r = await fetch(`${rlUrl}/api/auth/driver/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Forwarded-For": "192.0.2.50",
        },
        body: JSON.stringify({ idNumber: `SPRAY-${i}`, pin: "222222" }),
      });
      assert.equal(r.status, 401);
    }
    const ipLocked429 = await fetch(`${rlUrl}/api/auth/driver/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": "192.0.2.50",
      },
      body: JSON.stringify({ idNumber: "198812345678", pin: "000000" }),
    });
    assert.equal(ipLocked429.status, 429);

    await new Promise((resolve) => rlServer.close(resolve));
    rlDb.close();
  });

  it("13. PIN format validation rejects missing, short, long, alphabetic, and special-char PINs", async () => {
    const invalidPins = [undefined, "", "12345", "1234567", "12ab56", "12 456", "12-456", "12!456"];
    for (const badPin of invalidPins) {
      const r = await jsonFetch(baseUrl, "/api/auth/driver/login", {
        method: "POST",
        body: badPin === undefined ? { idNumber: "ATG-000124" } : { idNumber: "ATG-000124", pin: badPin },
      });
      assert.equal(r.status, 400);
    }
  });

  it("14. PIN setup security: salted hashing, no plain/hash leaks, pending/blocked rejected, OTP challenge & Admin reset flow", async () => {
    const http = require("node:http");
    const otpDb = openDatabase(":memory:");
    otpDb.prepare("UPDATE admins SET password_hash = ? WHERE lower(email) = ?").run(
      hashPassword(testAdminPassword),
      testAdminEmail
    );
    const sentOtps = [];
    const otpServer = http.createServer(
      createApp({
        db: otpDb,
        config: testConfig,
        sendOtp: async (payload) => {
          sentOtps.push(payload);
        },
      })
    );
    await new Promise((resolve) => otpServer.listen(0, "127.0.0.1", resolve));
    const otpUrl = `http://127.0.0.1:${otpServer.address().port}`;

    // Pending/Blocked cannot request OTP challenge or complete PIN setup
    const pendingChallenge = await jsonFetch(otpUrl, "/api/auth/driver/pin/challenge", {
      method: "POST",
      body: { idNumber: "ATG-000125" },
    });
    assert.equal(pendingChallenge.status, 403);

    const blockedChallenge = await jsonFetch(otpUrl, "/api/auth/driver/pin/challenge", {
      method: "POST",
      body: { idNumber: "ATG-000094" },
    });
    assert.equal(blockedChallenge.status, 403);

    // Approved driver requests OTP -> response NEVER contains OTP or full phone
    const chal = await jsonFetch(otpUrl, "/api/auth/driver/pin/challenge", {
      method: "POST",
      body: { idNumber: "ATG-000124", purpose: "setup" },
    });
    assert.equal(chal.status, 200);
    assert.equal(chal.data.maskedPhone, "******8821");
    assert.equal(chal.data.code, undefined);
    assert.equal(chal.data.verificationCode, undefined);
    assert.equal(sentOtps.length, 1);

    const otpCode = sentOtps[0].code;

    // Mismatched confirmPin or wrong code rejected
    const mismatchRes = await jsonFetch(otpUrl, "/api/auth/driver/pin/setup", {
      method: "POST",
      body: { idNumber: "ATG-000124", verificationCode: otpCode, pin: "654321", confirmPin: "654322" },
    });
    assert.equal(mismatchRes.status, 400);

    const wrongCodeRes = await jsonFetch(otpUrl, "/api/auth/driver/pin/setup", {
      method: "POST",
      body: { idNumber: "ATG-000124", verificationCode: "000000", pin: "654321", confirmPin: "654321" },
    });
    assert.equal(wrongCodeRes.status, 401);

    // Valid OTP sets PIN for Nimal; also verify two drivers with same PIN get distinct salted hashes
    const setupOk = await jsonFetch(otpUrl, "/api/auth/driver/pin/setup", {
      method: "POST",
      body: { idNumber: "ATG-000124", verificationCode: otpCode, pin: "654321", confirmPin: "654321" },
    });
    assert.equal(setupOk.status, 200);

    // Verification code is single-use
    const reuseRes = await jsonFetch(otpUrl, "/api/auth/driver/pin/setup", {
      method: "POST",
      body: { idNumber: "ATG-000124", verificationCode: otpCode, pin: "112233", confirmPin: "112233" },
    });
    assert.equal(reuseRes.status, 401);

    // Second driver sets identical PIN -> distinct random salt & hash in SQLite
    await jsonFetch(otpUrl, "/api/auth/driver/pin/challenge", {
      method: "POST",
      body: { idNumber: "ATG-000119", purpose: "setup" },
    });
    await jsonFetch(otpUrl, "/api/auth/driver/pin/setup", {
      method: "POST",
      body: {
        idNumber: "ATG-000119",
        verificationCode: sentOtps[1].code,
        pin: "654321",
        confirmPin: "654321",
      },
    });

    const nimalDb = otpDb.prepare("SELECT pin_hash FROM drivers WHERE id = 'nimal'").get();
    const sunilDb = otpDb.prepare("SELECT pin_hash FROM drivers WHERE id = 'sunil'").get();
    assert.ok(nimalDb.pin_hash.includes(":"));
    assert.notEqual(nimalDb.pin_hash, "654321");
    assert.notEqual(nimalDb.pin_hash, sunilDb.pin_hash);

    // Admin resets Nimal's PIN -> old PIN invalidated immediately; Admin cannot see any PIN
    const adminAuth = await jsonFetch(otpUrl, "/api/auth/admin/login", {
      method: "POST",
      body: { email: testAdminEmail, password: testAdminPassword },
    });
    const resetRes = await jsonFetch(otpUrl, "/api/admin/drivers/nimal/reset-pin", {
      method: "POST",
      token: adminAuth.data.token,
    });
    assert.equal(resetRes.status, 200);
    assert.equal(resetRes.data.driver.hasPin, false);
    assert.equal(resetRes.data.driver.pinHash, undefined);

    const oldPinAfterReset = await jsonFetch(otpUrl, "/api/auth/driver/login", {
      method: "POST",
      body: { idNumber: "ATG-000124", pin: "654321" },
    });
    assert.equal(oldPinAfterReset.status, 403);
    assert.equal(oldPinAfterReset.data.code, "PIN_SETUP_REQUIRED");

    // Admin API never returns pin_hash or plaintext PIN on list
    const adminList = await jsonFetch(otpUrl, "/api/admin/drivers", { token: adminAuth.data.token });
    assert.equal(adminList.status, 200);
    assert.equal(adminList.data.drivers.every((d) => d.pinHash === undefined && d.pin === undefined), true);

    await new Promise((resolve) => otpServer.close(resolve));
    otpDb.close();
  });

  it("15. Real Driver Registration validation: missing fields, invalid NIC/phone/Province/District/photo rejected (400), duplicate NIC/phone/vehicle rejected (409)", async () => {
    const validPayload = {
      fullName: "Ruwan Bandara",
      nic: "199412348765",
      phone: "0771239988",
      whatsapp: "0771239988",
      email: "ruwan@example.com",
      vehicleReg: "SP CAB-9012",
      vehicleType: "three_wheel",
      vehicleModel: "Bajaj RE 4S",
      vehicleColour: "Green",
      province: "Southern Province",
      district: "Galle District",
      dsDivision: "Galle Four Gravets",
      town: "China Garden",
      nearbyAreas: true,
      agreeTerms: true,
      driverPhoto: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    };

    // Missing required fields
    const missingName = await jsonFetch(baseUrl, "/api/drivers/register", {
      method: "POST",
      body: { ...validPayload, fullName: "" },
    });
    assert.equal(missingName.status, 400);

    // Invalid Province / District mismatch
    const badProvince = await jsonFetch(baseUrl, "/api/drivers/register", {
      method: "POST",
      body: { ...validPayload, province: "Atlantis Province" },
    });
    assert.equal(badProvince.status, 400);

    const mismatchedDistrict = await jsonFetch(baseUrl, "/api/drivers/register", {
      method: "POST",
      body: { ...validPayload, province: "Southern Province", district: "Colombo District" },
    });
    assert.equal(mismatchedDistrict.status, 400);

    const mismatchedDsDivision = await jsonFetch(baseUrl, "/api/drivers/register", {
      method: "POST",
      body: { ...validPayload, dsDivision: "Negombo" },
    });
    assert.equal(mismatchedDsDivision.status, 400);

    const mismatchedTown = await jsonFetch(baseUrl, "/api/drivers/register", {
      method: "POST",
      body: { ...validPayload, town: "Bambalapitiya" },
    });
    assert.equal(mismatchedTown.status, 400);

    // Invalid photo payload (non-image script/SVG rejected)
    const badPhoto = await jsonFetch(baseUrl, "/api/drivers/register", {
      method: "POST",
      body: { ...validPayload, driverPhoto: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=" },
    });
    assert.equal(badPhoto.status, 400);

    // Valid registration creates pending offline unblocked driver with sequential ATG-000xxx appId
    const created = await jsonFetch(baseUrl, "/api/drivers/register", {
      method: "POST",
      body: validPayload,
    });
    assert.equal(created.status, 201);
    assert.equal(created.data.ok, true);
    assert.match(created.data.applicationId, /^ATG-\d{6}$/);
    assert.equal(created.data.status, "pending");
    assert.equal(created.data.driver.approvalStatus, "pending");
    assert.equal(created.data.driver.availabilityStatus, "offline");
    assert.equal(created.data.driver.blocked, false);
    assert.equal(created.data.driver.hasPin, false);
    assert.equal(created.data.driver.province, "Southern Province");
    assert.equal(created.data.driver.district, "Galle District");
    assert.equal(created.data.driver.dsDivision, "Galle Four Gravets");
    assert.equal(created.data.driver.town, "China Garden");

    // Duplicate NIC, phone, or vehicle registration rejected (409)
    const dupNic = await jsonFetch(baseUrl, "/api/drivers/register", {
      method: "POST",
      body: { ...validPayload, phone: "0771239989", vehicleReg: "SP CAB-9013" },
    });
    assert.equal(dupNic.status, 409);

    const dupPhone = await jsonFetch(baseUrl, "/api/drivers/register", {
      method: "POST",
      body: { ...validPayload, nic: "199412348766", phone: "077 123 9988", vehicleReg: "SP CAB-9013" },
    });
    assert.equal(dupPhone.status, 409);

    const dupReg = await jsonFetch(baseUrl, "/api/drivers/register", {
      method: "POST",
      body: { ...validPayload, nic: "199412348766", phone: "0771239989", vehicleReg: "spcab9012" },
    });
    assert.equal(dupReg.status, 409);

    // Cleanup this test row so test 16 starts cleanly or uses distinct data
    db.prepare("DELETE FROM drivers WHERE app_id = ?").run(created.data.applicationId);
  });

  it("16. New registered driver stays invisible while pending, appears in Admin list, approves Offline, and uses 6-digit PIN setup before login", async () => {
    const regRes = await jsonFetch(baseUrl, "/api/drivers/register", {
      method: "POST",
      body: {
        fullName: "Tharindu Perera",
        nic: "921456789V",
        phone: "0714455667",
        whatsapp: "0714455667",
        vehicleReg: "CP KDU-5544",
        vehicleType: "three_wheel",
        vehicleModel: "Bajaj RE",
        vehicleColour: "Blue",
        province: "Central Province",
        district: "Kandy District",
        dsDivision: "Kandy Four Gravets & Gangawata Korale",
        town: "Ampitiya North",
        nearbyAreas: true,
        agreeTerms: true,
      },
    });
    assert.equal(regRes.status, 201);
    const newAppId = regRes.data.applicationId;
    const newDriverId = regRes.data.driver.id;

    // Pending driver cannot log in and cannot publish GPS
    const pendingLogin = await jsonFetch(baseUrl, "/api/auth/driver/login", {
      method: "POST",
      body: { idNumber: "921456789V", pin: "246810" },
    });
    assert.equal(pendingLogin.status, 403);
    assert.equal(pendingLogin.data.code, "DRIVER_PENDING");

    // Pending driver is NOT visible on customer nearby map
    const nearbyBefore = await jsonFetch(baseUrl, "/api/drivers/nearby?lat=7.2906&lng=80.6337&radius=5000");
    assert.equal(nearbyBefore.status, 200);
    assert.equal(nearbyBefore.data.drivers.some((d) => d.id === newDriverId), false);

    // Admin sees new pending application at the top of GET /api/admin/drivers
    const adminList = await jsonFetch(baseUrl, "/api/admin/drivers", { token: adminToken });
    assert.equal(adminList.status, 200);
    const found = adminList.data.drivers.find((d) => d.id === newDriverId && d.appId === newAppId);
    assert.ok(found);
    assert.equal(found.approvalStatus, "pending");
    assert.equal(found.availabilityStatus, "offline");
    assert.equal(found.area, "Ampitiya North, Kandy");
    assert.equal(found.province, "Central Province");
    assert.equal(found.district, "Kandy District");
    assert.equal(found.dsDivision, "Kandy Four Gravets & Gangawata Korale");
    assert.equal(found.town, "Ampitiya North");

    // Admin approves -> remains OFFLINE and still requires 6-digit PIN setup before login
    const approved = await jsonFetch(baseUrl, `/api/admin/drivers/${newDriverId}/approve`, {
      method: "POST",
      token: adminToken,
    });
    assert.equal(approved.status, 200);
    assert.equal(approved.data.driver.approvalStatus, "approved");
    assert.equal(approved.data.driver.availabilityStatus, "offline");
    assert.equal(approved.data.driver.hasPin, false);

    const loginNeedsPin = await jsonFetch(baseUrl, "/api/auth/driver/login", {
      method: "POST",
      body: { idNumber: newAppId, pin: "246810" },
    });
    assert.equal(loginNeedsPin.status, 403);
    assert.equal(loginNeedsPin.data.code, "PIN_SETUP_REQUIRED");

    // Driver obtains setup challenge via Admin reset-pin (returns OTP once), sets PIN, and logs in
    const challengeRes = await jsonFetch(baseUrl, `/api/admin/drivers/${newDriverId}/reset-pin`, {
      method: "POST",
      token: adminToken,
    });
    assert.equal(challengeRes.status, 200);
    const setupRes = await jsonFetch(baseUrl, "/api/auth/driver/pin/setup", {
      method: "POST",
      body: {
        idNumber: "921456789V",
        verificationCode: challengeRes.data.resetChallenge.verificationCode,
        pin: "391827",
        confirmPin: "391827",
      },
    });
    assert.equal(setupRes.status, 200);

    const realLogin = await jsonFetch(baseUrl, "/api/auth/driver/login", {
      method: "POST",
      body: { idNumber: newAppId, pin: "391827" },
    });
    assert.equal(realLogin.status, 200);
    assert.ok(realLogin.data.token);
    assert.equal(realLogin.data.driver.availabilityStatus, "offline");
  });

  it("17. Admin Permanent Delete enforces Admin-only auth + rejected-only rule, cascades child rows, and preserves all non-rejected drivers", async () => {
    // Create a new test application via real registration endpoint
    const regRes = await jsonFetch(baseUrl, "/api/drivers/register", {
      method: "POST",
      body: {
        fullName: "Rejected Delete Candidate",
        nic: "199677889900",
        phone: "0775544332",
        whatsapp: "0775544332",
        vehicleReg: "WP DEL-9090",
        vehicleType: "three_wheel",
        vehicleModel: "Bajaj RE",
        vehicleColour: "Black",
        province: "Western Province",
        district: "Gampaha District",
        dsDivision: "Negombo",
        town: "Dalupotha",
        nearbyAreas: true,
        agreeTerms: true,
      },
    });
    assert.equal(regRes.status, 201);
    const targetId = regRes.data.driver.id;

    // Seed related request/location rows to verify clean cascading deletion
    const ts = Date.now();
    db.prepare(
      "INSERT INTO driver_locations (driver_id, latitude, longitude, accuracy, recorded_at) VALUES (?, 7.2008, 79.8737, 10, ?)"
    ).run(targetId, ts);
    db.prepare(
      "INSERT INTO driver_requests (id, driver_id, customer_latitude, customer_longitude, status, created_at, updated_at) VALUES (?, ?, 7.2008, 79.8737, 'pending', ?, ?)"
    ).run(`req_${crypto.randomUUID().slice(0, 8)}`, targetId, ts, ts);

    // 1. Unauthenticated user -> 401
    const unauthDel = await jsonFetch(baseUrl, `/api/admin/drivers/${targetId}/permanent`, {
      method: "DELETE",
    });
    assert.equal(unauthDel.status, 401);

    // 2. Driver token -> 403 Forbidden
    const driverDel = await jsonFetch(baseUrl, `/api/admin/drivers/${targetId}/permanent`, {
      method: "DELETE",
      token: nimalToken,
    });
    assert.equal(driverDel.status, 403);

    // 3. Pending / Approved / Blocked applications MUST NOT be deletable (409)
    const pendingSelfDel = await jsonFetch(baseUrl, `/api/admin/drivers/${targetId}/permanent`, {
      method: "DELETE",
      token: adminToken,
    });
    assert.equal(pendingSelfDel.status, 409);

    const kavindaDel = await jsonFetch(baseUrl, "/api/admin/drivers/kavinda/permanent", {
      method: "DELETE",
      token: adminToken,
    });
    assert.equal(kavindaDel.status, 409);

    const approvedDel = await jsonFetch(baseUrl, "/api/admin/drivers/nimal/permanent", {
      method: "DELETE",
      token: adminToken,
    });
    assert.equal(approvedDel.status, 409);

    const blockedDel = await jsonFetch(baseUrl, "/api/admin/drivers/saman/permanent", {
      method: "DELETE",
      token: adminToken,
    });
    assert.equal(blockedDel.status, 409);

    // 4. Reject target application -> now permanent delete succeeds (200)
    const rejRes = await jsonFetch(baseUrl, `/api/admin/drivers/${targetId}/reject`, {
      method: "POST",
      token: adminToken,
    });
    assert.equal(rejRes.status, 200);
    assert.equal(rejRes.data.driver.approvalStatus, "rejected");

    const delOk = await jsonFetch(baseUrl, `/api/admin/drivers/${targetId}/permanent`, {
      method: "DELETE",
      token: adminToken,
    });
    assert.equal(delOk.status, 200);
    assert.equal(delOk.data.ok, true);
    assert.equal(delOk.data.deletedId, targetId);
    assert.equal(delOk.data.passwordHash, undefined);
    assert.equal(delOk.data.pinHash, undefined);

    // 5. Permanently removed from DB & Admin API; subsequent DELETE -> 404
    const dbRowAfter = db.prepare("SELECT id FROM drivers WHERE id = ?").get(targetId);
    assert.equal(dbRowAfter, undefined);
    const locAfter = db.prepare("SELECT COUNT(*) AS c FROM driver_locations WHERE driver_id = ?").get(targetId).c;
    const reqAfter = db.prepare("SELECT COUNT(*) AS c FROM driver_requests WHERE driver_id = ?").get(targetId).c;
    assert.equal(locAfter, 0);
    assert.equal(reqAfter, 0);

    const adminListAfter = await jsonFetch(baseUrl, "/api/admin/drivers", { token: adminToken });
    assert.equal(adminListAfter.data.drivers.some((d) => d.id === targetId), false);

    const secondDel = await jsonFetch(baseUrl, `/api/admin/drivers/${targetId}/permanent`, {
      method: "DELETE",
      token: adminToken,
    });
    assert.equal(secondDel.status, 404);

    // 6. All existing seed drivers remain intact
    for (const seedId of ["nimal", "sunil", "kasun", "amal", "kavinda", "saman"]) {
      assert.ok(adminListAfter.data.drivers.some((d) => d.id === seedId));
    }
  });

  it("18. Demo driver seeding only runs when ATOZ_SEED_DEMO === '1' and admin auth still works when drivers = 0", () => {
    const savedSeed = process.env.ATOZ_SEED_DEMO;
    try {
      delete process.env.ATOZ_SEED_DEMO;
      const emptyDb = openDatabase(":memory:");
      const zeroCount = emptyDb.prepare("SELECT COUNT(*) AS count FROM drivers").get().count;
      const adminCount = emptyDb.prepare("SELECT COUNT(*) AS count FROM admins").get().count;
      assert.equal(zeroCount, 0);
      assert.equal(adminCount, 1);
      emptyDb.close();

      process.env.ATOZ_SEED_DEMO = "0";
      const offDb = openDatabase(":memory:");
      assert.equal(offDb.prepare("SELECT COUNT(*) AS count FROM drivers").get().count, 0);
      offDb.close();

      process.env.ATOZ_SEED_DEMO = "1";
      const seededDb = openDatabase(":memory:");
      assert.equal(seededDb.prepare("SELECT COUNT(*) AS count FROM drivers").get().count, 6);
      seededDb.close();
    } finally {
      if (savedSeed === undefined) {
        delete process.env.ATOZ_SEED_DEMO;
      } else {
        process.env.ATOZ_SEED_DEMO = savedSeed;
      }
    }
  });

  it("19. Admin Permanent Delete for Approved Drivers enforces Admin auth, allows unblocked & blocked approved drivers, rejects pending/rejected, cleans child rows, and keeps admin account", async () => {
    const createCandidate = async ({ fullName, nic, phone, vehicleReg }) => {
      const res = await jsonFetch(baseUrl, "/api/drivers/register", {
        method: "POST",
        body: {
          fullName,
          nic,
          phone,
          whatsapp: phone,
          vehicleReg,
          vehicleType: "three_wheel",
          vehicleModel: "Bajaj RE",
          vehicleColour: "Green",
          province: "Western Province",
          district: "Colombo District",
          dsDivision: "Thimbirigasyaya",
          town: "Bambalapitiya",
          nearbyAreas: true,
          agreeTerms: true,
        },
      });
      assert.equal(res.status, 201);
      return res.data.driver.id;
    };

    const pendingId = await createCandidate({
      fullName: "Pending Cannot Delete",
      nic: "199501010101",
      phone: "0771001001",
      vehicleReg: "WP AAP-1001",
    });
    const rejectedId = await createCandidate({
      fullName: "Rejected Not Via Approved Endpoint",
      nic: "199502020202",
      phone: "0771001002",
      vehicleReg: "WP AAP-1002",
    });
    const approvedId = await createCandidate({
      fullName: "Approved Delete Target",
      nic: "199503030303",
      phone: "0771001003",
      vehicleReg: "WP AAP-1003",
    });
    const blockedApprovedId = await createCandidate({
      fullName: "Blocked Approved Delete Target",
      nic: "199504040404",
      phone: "0771001004",
      vehicleReg: "WP AAP-1004",
    });

    assert.equal(
      (await jsonFetch(baseUrl, `/api/admin/drivers/${rejectedId}/reject`, { method: "POST", token: adminToken })).status,
      200
    );
    assert.equal(
      (await jsonFetch(baseUrl, `/api/admin/drivers/${approvedId}/approve`, { method: "POST", token: adminToken })).status,
      200
    );
    assert.equal(
      (await jsonFetch(baseUrl, `/api/admin/drivers/${blockedApprovedId}/approve`, { method: "POST", token: adminToken })).status,
      200
    );
    assert.equal(
      (
        await jsonFetch(baseUrl, `/api/admin/drivers/${blockedApprovedId}/block`, {
          method: "POST",
          token: adminToken,
          body: { reason: "Overdue fee" },
        })
      ).status,
      200
    );

    // Seed child rows on approvedId to verify transaction cascade cleanup
    const ts = Date.now();
    db.prepare(
      "INSERT INTO driver_locations (driver_id, latitude, longitude, accuracy, recorded_at) VALUES (?, 6.9271, 79.8612, 10, ?)"
    ).run(approvedId, ts);
    db.prepare(
      "INSERT INTO driver_requests (id, driver_id, customer_latitude, customer_longitude, status, created_at, updated_at) VALUES (?, ?, 6.9271, 79.8612, 'pending', ?, ?)"
    ).run(`req_${crypto.randomUUID().slice(0, 8)}`, approvedId, ts, ts);
    db.prepare(
      "INSERT INTO driver_pin_challenges (id, driver_id, code_hash, purpose, attempts, expires_at, created_at) VALUES (?, ?, 'hash', 'setup', 0, ?, ?)"
    ).run(`chg_${crypto.randomUUID().slice(0, 8)}`, approvedId, ts + 60000, ts);

    // g. Unauthorized / Driver token -> 401 / 403
    assert.equal(
      (await jsonFetch(baseUrl, `/api/admin/drivers/${approvedId}/permanent-approved`, { method: "DELETE" })).status,
      401
    );
    assert.equal(
      (
        await jsonFetch(baseUrl, `/api/admin/drivers/${approvedId}/permanent-approved`, {
          method: "DELETE",
          token: nimalToken,
        })
      ).status,
      403
    );

    // b & c. Pending and Rejected drivers MUST be rejected (409) and kept intact
    assert.equal(
      (
        await jsonFetch(baseUrl, `/api/admin/drivers/${pendingId}/permanent-approved`, {
          method: "DELETE",
          token: adminToken,
        })
      ).status,
      409
    );
    assert.equal(
      (
        await jsonFetch(baseUrl, `/api/admin/drivers/${rejectedId}/permanent-approved`, {
          method: "DELETE",
          token: adminToken,
        })
      ).status,
      409
    );
    assert.ok(db.prepare("SELECT id FROM drivers WHERE id = ?").get(pendingId));
    assert.ok(db.prepare("SELECT id FROM drivers WHERE id = ?").get(rejectedId));

    // a & e. Approved driver can be permanently deleted + child rows cleaned safely
    const delApproved = await jsonFetch(baseUrl, `/api/admin/drivers/${approvedId}/permanent-approved`, {
      method: "DELETE",
      token: adminToken,
    });
    assert.equal(delApproved.status, 200);
    assert.equal(delApproved.data.ok, true);
    assert.equal(delApproved.data.deletedId, approvedId);
    assert.equal(db.prepare("SELECT id FROM drivers WHERE id = ?").get(approvedId), undefined);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM driver_locations WHERE driver_id = ?").get(approvedId).c, 0);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM driver_requests WHERE driver_id = ?").get(approvedId).c, 0);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM driver_pin_challenges WHERE driver_id = ?").get(approvedId).c, 0);

    // Subsequent delete returns 404
    assert.equal(
      (
        await jsonFetch(baseUrl, `/api/admin/drivers/${approvedId}/permanent-approved`, {
          method: "DELETE",
          token: adminToken,
        })
      ).status,
      404
    );

    // d. Blocked approved driver can also be permanently deleted
    const delBlocked = await jsonFetch(baseUrl, `/api/admin/drivers/${blockedApprovedId}/permanent-approved`, {
      method: "DELETE",
      token: adminToken,
    });
    assert.equal(delBlocked.status, 200);
    assert.equal(db.prepare("SELECT id FROM drivers WHERE id = ?").get(blockedApprovedId), undefined);

    // Existing rejected delete endpoint still works exclusively for rejected
    const delRejViaOld = await jsonFetch(baseUrl, `/api/admin/drivers/${rejectedId}/permanent`, {
      method: "DELETE",
      token: adminToken,
    });
    assert.equal(delRejViaOld.status, 200);

    // f. Admin account & unrelated seed drivers remain intact
    const adminsAfter = db.prepare("SELECT email FROM admins").all();
    assert.equal(adminsAfter.length, 1);
    assert.equal(adminsAfter[0].email, testAdminEmail);
    const adminListAfter = await jsonFetch(baseUrl, "/api/admin/drivers", { token: adminToken });
    for (const seedId of ["nimal", "sunil", "kasun", "amal", "kavinda", "saman"]) {
      assert.ok(adminListAfter.data.drivers.some((d) => d.id === seedId));
    }
  });

  it("20. First-time approved Driver PIN setup works securely without SMS webhook, verifies ownership details, issues JWT login, and refuses replay/unauthorized status", async () => {
    const reg = await jsonFetch(baseUrl, "/api/drivers/register", {
      method: "POST",
      body: {
        fullName: "First Pin Driver",
        nic: "199344556677",
        phone: "0778899001",
        whatsapp: "0778899001",
        vehicleReg: "WP FST-2026",
        vehicleType: "three_wheel",
        vehicleModel: "Bajaj RE",
        vehicleColour: "Green",
        province: "Western Province",
        district: "Colombo District",
        dsDivision: "Thimbirigasyaya",
        town: "Bambalapitiya",
        nearbyAreas: true,
        agreeTerms: true,
      },
    });
    assert.equal(reg.status, 201);
    const driverId = reg.data.driver.id;
    const appId = reg.data.applicationId;

    // Pending driver rejected even with matching details
    const pendingAttempt = await jsonFetch(baseUrl, "/api/auth/driver/pin/setup", {
      method: "POST",
      body: {
        idNumber: appId,
        verificationMethod: "registered_details",
        registeredPhone: "0778899001",
        nic: "199344556677",
        vehicleReg: "WP FST-2026",
        pin: "246810",
        confirmPin: "246810",
      },
    });
    assert.equal(pendingAttempt.status, 403);
    assert.equal(pendingAttempt.data.code, "DRIVER_PENDING");

    // Approve driver (pin_hash remains NULL)
    const approveRes = await jsonFetch(baseUrl, `/api/admin/drivers/${driverId}/approve`, {
      method: "POST",
      token: adminToken,
    });
    assert.equal(approveRes.status, 200);

    // Login attempt without PIN signals PIN_SETUP_REQUIRED with selfVerifyAllowed = true (no SMS webhook)
    const needSetup = await jsonFetch(baseUrl, "/api/auth/driver/login", {
      method: "POST",
      body: { idNumber: appId, pin: "246810" },
    });
    assert.equal(needSetup.status, 403);
    assert.equal(needSetup.data.code, "PIN_SETUP_REQUIRED");
    assert.equal(needSetup.data.selfVerifyAllowed, true);

    // Arbitrary person knowing ONLY Driver ID or ONLY NIC is rejected (400 / 401)
    const onlyId = await jsonFetch(baseUrl, "/api/auth/driver/pin/setup", {
      method: "POST",
      body: {
        idNumber: appId,
        verificationMethod: "registered_details",
        pin: "246810",
        confirmPin: "246810",
      },
    });
    assert.equal(onlyId.status, 400);

    const wrongVehicle = await jsonFetch(baseUrl, "/api/auth/driver/pin/setup", {
      method: "POST",
      body: {
        idNumber: "199344556677",
        verificationMethod: "registered_details",
        registeredPhone: "0778899001",
        nic: "199344556677",
        vehicleReg: "WP WRONG-99",
        pin: "246810",
        confirmPin: "246810",
      },
    });
    assert.equal(wrongVehicle.status, 401);

    // Invalid PIN format rejected
    const badPin = await jsonFetch(baseUrl, "/api/auth/driver/pin/setup", {
      method: "POST",
      body: {
        idNumber: appId,
        verificationMethod: "registered_details",
        registeredPhone: "077 889 9001",
        nic: "199344556677",
        vehicleReg: "wp fst2026",
        pin: "12ab56",
        confirmPin: "12ab56",
      },
    });
    assert.equal(badPin.status, 400);

    // Valid ownership verification succeeds, hashes PIN securely, logs driver in directly (JWT returned)
    const setupOk = await jsonFetch(baseUrl, "/api/auth/driver/pin/setup", {
      method: "POST",
      body: {
        idNumber: appId,
        verificationMethod: "registered_details",
        registeredPhone: "077 889 9001",
        nic: "199344556677",
        vehicleReg: "wp fst 2026",
        pin: "246810",
        confirmPin: "246810",
      },
    });
    assert.equal(setupOk.status, 200);
    assert.ok(setupOk.data.token);
    assert.equal(setupOk.data.driver.availabilityStatus, "offline");
    assert.equal(setupOk.data.driver.hasPin, true);
    assert.equal(setupOk.data.driver.pinHash, undefined);

    const dbPinRow = db.prepare("SELECT pin_hash FROM drivers WHERE id = ?").get(driverId);
    assert.ok(dbPinRow.pin_hash && dbPinRow.pin_hash.includes(":"));
    assert.notEqual(dbPinRow.pin_hash, "246810");

    // Token works immediately on Driver Dashboard APIs
    const meRes = await jsonFetch(baseUrl, "/api/drivers/me", { token: setupOk.data.token });
    assert.equal(meRes.status, 200);
    assert.equal(meRes.data.driver.id, driverId);

    // Subsequent login with the new 6-digit PIN works normally
    const normalLogin = await jsonFetch(baseUrl, "/api/auth/driver/login", {
      method: "POST",
      body: { idNumber: "199344556677", pin: "246810" },
    });
    assert.equal(normalLogin.status, 200);
    assert.ok(normalLogin.data.token);

    // Once PIN is set, registered_details CANNOT reset the PIN (must use OTP / Admin reset)
    const replayResetAttempt = await jsonFetch(baseUrl, "/api/auth/driver/pin/setup", {
      method: "POST",
      body: {
        idNumber: appId,
        verificationMethod: "registered_details",
        registeredPhone: "0778899001",
        nic: "199344556677",
        vehicleReg: "WP FST-2026",
        pin: "135790",
        confirmPin: "135790",
      },
    });
    assert.equal(replayResetAttempt.status, 400);

    // Blocked driver cannot use PIN setup or login
    await jsonFetch(baseUrl, `/api/admin/drivers/${driverId}/block`, {
      method: "POST",
      token: adminToken,
      body: { reason: "Blocked check" },
    });
    const blockedLogin = await jsonFetch(baseUrl, "/api/auth/driver/login", {
      method: "POST",
      body: { idNumber: appId, pin: "246810" },
    });
    assert.equal(blockedLogin.status, 403);
    assert.equal(blockedLogin.data.code, "DRIVER_BLOCKED");

    // Cleanup test driver
    db.prepare("DELETE FROM drivers WHERE id = ?").run(driverId);
  });

  it("21. Structured location hierarchy preserves NULL on existing drivers and allows explicit Admin assignment only", async () => {
    // Existing seeded driver keeps NULL structured fields without auto-guessing from area
    const adminDriversBefore = await jsonFetch(baseUrl, "/api/admin/drivers", { token: adminToken });
    assert.equal(adminDriversBefore.status, 200);
    const nimal = adminDriversBefore.data.drivers.find((d) => d.id === "nimal");
    assert.ok(nimal);
    assert.equal(nimal.area, "Colombo 07");
    assert.equal(nimal.province, null);
    assert.equal(nimal.district, null);
    assert.equal(nimal.dsDivision, null);
    assert.equal(nimal.town, null);

    // Existing NULL structured location driver can still log in and publish GPS normally
    const loginRes = await jsonFetch(baseUrl, "/api/auth/driver/login", {
      method: "POST",
      body: { idNumber: "198812345678", pin: nimalPin },
    });
    assert.equal(loginRes.status, 200);
    const driverToken = loginRes.data.token;
    assert.equal(loginRes.data.driver.province, null);

    // Unauthenticated & Driver-role requests to Admin location assignment are rejected (401 / 403)
    const unauthAssign = await jsonFetch(baseUrl, "/api/admin/drivers/nimal/location", {
      method: "POST",
      body: {
        province: "Western Province",
        district: "Colombo District",
        dsDivision: "Thimbirigasyaya",
        town: "Bambalapitiya",
      },
    });
    assert.equal(unauthAssign.status, 401);

    const driverAssign = await jsonFetch(baseUrl, "/api/admin/drivers/nimal/location", {
      method: "POST",
      token: driverToken,
      body: {
        province: "Western Province",
        district: "Colombo District",
        dsDivision: "Thimbirigasyaya",
        town: "Bambalapitiya",
      },
    });
    assert.equal(driverAssign.status, 403);

    // Invalid hierarchy is rejected (400)
    const invalidLoc = await jsonFetch(baseUrl, "/api/admin/drivers/nimal/location", {
      method: "POST",
      token: adminToken,
      body: {
        province: "Western Province",
        district: "Colombo District",
        dsDivision: "Negombo",
        town: "Dalupotha",
      },
    });
    assert.equal(invalidLoc.status, 400);

    // Valid Admin assignment updates ONLY the 4 structured fields, preserving area and status
    const validAssign = await jsonFetch(baseUrl, "/api/admin/drivers/nimal/location", {
      method: "POST",
      token: adminToken,
      body: {
        province: "Western Province",
        district: "Colombo District",
        dsDivision: "Thimbirigasyaya",
        town: "Bambalapitiya",
      },
    });
    assert.equal(validAssign.status, 200);
    assert.equal(validAssign.data.ok, true);
    assert.equal(validAssign.data.driver.province, "Western Province");
    assert.equal(validAssign.data.driver.district, "Colombo District");
    assert.equal(validAssign.data.driver.dsDivision, "Thimbirigasyaya");
    assert.equal(validAssign.data.driver.town, "Bambalapitiya");
    assert.equal(validAssign.data.driver.area, "Colombo 07");
    assert.equal(validAssign.data.driver.approvalStatus, nimal.approvalStatus);
    assert.equal(validAssign.data.driver.blocked, nimal.blocked);

    // Restore NULL on nimal for cleanliness
    db.prepare(
      "UPDATE drivers SET province = NULL, district = NULL, ds_division = NULL, town = NULL WHERE id = 'nimal'"
    ).run();
  });

  it("22. First-time PIN setup & Forgot PIN edge cases: expiry, attempt exhaustion, ID-switch lockout, purpose separation, rejected/pending/blocked, and admin_reset preservation", async () => {
    const http = require("node:http");
    const isoDb = openDatabase(":memory:");
    isoDb.prepare("UPDATE admins SET password_hash = ? WHERE lower(email) = ?").run(
      hashPassword(testAdminPassword),
      testAdminEmail
    );
    const sent = [];
    const isoApp = createApp({
      db: isoDb,
      config: {
        ...testConfig,
        DRIVER_ID_MAX_ATTEMPTS: 5,
        PIN_CHALLENGE_TTL_MS: 5000,
        PIN_CHALLENGE_MAX_ATTEMPTS: 3,
      },
      sendOtp: async (payload) => {
        sent.push(payload);
      },
    });
    const isoServer = http.createServer(isoApp);
    await new Promise((resolve) => isoServer.listen(0, "127.0.0.1", resolve));
    const isoUrl = `http://127.0.0.1:${isoServer.address().port}`;

    const isoAdminLogin = await jsonFetch(isoUrl, "/api/auth/admin/login", {
      method: "POST",
      body: { email: testAdminEmail, password: testAdminPassword },
    });
    assert.equal(isoAdminLogin.status, 200);
    const isoAdminToken = isoAdminLogin.data.token;

    // 1. Rejected driver rejected on login, challenge, and pin setup
    await jsonFetch(isoUrl, "/api/admin/drivers/kasun/reject", {
      method: "POST",
      token: isoAdminToken,
    });
    const rejLogin = await jsonFetch(isoUrl, "/api/auth/driver/login", {
      method: "POST",
      body: { idNumber: "ATG-000112", pin: "123456" },
    });
    assert.equal(rejLogin.status, 403);
    assert.equal(rejLogin.data.code, "DRIVER_REJECTED");

    const rejChal = await jsonFetch(isoUrl, "/api/auth/driver/pin/challenge", {
      method: "POST",
      body: { idNumber: "ATG-000112" },
    });
    assert.equal(rejChal.status, 403);
    assert.equal(rejChal.data.code, "DRIVER_REJECTED");

    const rejSetup = await jsonFetch(isoUrl, "/api/auth/driver/pin/setup", {
      method: "POST",
      body: { idNumber: "ATG-000112", verificationCode: "123456", pin: "654321", confirmPin: "654321" },
    });
    assert.equal(rejSetup.status, 403);
    assert.equal(rejSetup.data.code, "DRIVER_REJECTED");

    // 2. Invalid Driver ID/NIC rejected on login, challenge, and pin setup
    assert.equal(
      (
        await jsonFetch(isoUrl, "/api/auth/driver/login", {
          method: "POST",
          body: { idNumber: "UNKNOWN-ID", pin: "123456" },
        })
      ).status,
      401
    );
    assert.equal(
      (
        await jsonFetch(isoUrl, "/api/auth/driver/pin/challenge", {
          method: "POST",
          body: { idNumber: "UNKNOWN-ID" },
        })
      ).status,
      401
    );
    assert.equal(
      (
        await jsonFetch(isoUrl, "/api/auth/driver/pin/setup", {
          method: "POST",
          body: { idNumber: "UNKNOWN-ID", verificationCode: "123456", pin: "654321", confirmPin: "654321" },
        })
      ).status,
      401
    );

    // 3. Purpose separation: driver without PIN cannot call Forgot PIN (purpose=reset)
    const resetBeforeSetup = await jsonFetch(isoUrl, "/api/auth/driver/pin/challenge", {
      method: "POST",
      body: { idNumber: "ATG-000124", purpose: "reset" },
    });
    assert.equal(resetBeforeSetup.status, 400);

    // 4. Expired challenge is rejected even with valid code
    const setupChal1 = await jsonFetch(isoUrl, "/api/auth/driver/pin/challenge", {
      method: "POST",
      body: { idNumber: "ATG-000124", purpose: "setup" },
    });
    assert.equal(setupChal1.status, 200);
    const expiredCode = sent[0].code;
    isoDb
      .prepare("UPDATE driver_pin_challenges SET expires_at = ? WHERE driver_id = 'nimal' AND used_at IS NULL")
      .run(Date.now() - 1000);
    const expiredAttempt = await jsonFetch(isoUrl, "/api/auth/driver/pin/setup", {
      method: "POST",
      body: {
        idNumber: "ATG-000124",
        verificationCode: expiredCode,
        pin: "445566",
        confirmPin: "445566",
        purpose: "setup",
      },
    });
    assert.equal(expiredAttempt.status, 401);

    // 5. Challenge attempt exhaustion + identifier switching lockout (App ID <-> NIC shares lockout)
    const setupChal2 = await jsonFetch(isoUrl, "/api/auth/driver/pin/challenge", {
      method: "POST",
      body: { idNumber: "ATG-000124", purpose: "setup" },
    });
    assert.equal(setupChal2.status, 200);
    const freshCode = sent[1].code;
    // 3 bad guesses exhaust challenge (max attempts = 3 in this isolated server)
    for (let i = 0; i < 3; i += 1) {
      const bad = await jsonFetch(isoUrl, "/api/auth/driver/pin/setup", {
        method: "POST",
        body: {
          idNumber: i % 2 === 0 ? "ATG-000124" : "198812345678",
          verificationCode: "000001",
          pin: "445566",
          confirmPin: "445566",
          purpose: "setup",
        },
      });
      assert.equal(bad.status, 401);
    }
    // Even knowing the real code after 3 bad attempts is now rejected (exhausted)
    const afterExhaust = await jsonFetch(isoUrl, "/api/auth/driver/pin/setup", {
      method: "POST",
      body: {
        idNumber: "ATG-000124",
        verificationCode: freshCode,
        pin: "445566",
        confirmPin: "445566",
        purpose: "setup",
      },
    });
    assert.equal(afterExhaust.status, 401);

    // Switching to NIC on the 5th cumulative failure triggers 429 lockout
    const lockedByIdSwitch = await jsonFetch(isoUrl, "/api/auth/driver/pin/setup", {
      method: "POST",
      body: {
        idNumber: "198812345678",
        verificationCode: freshCode,
        pin: "445566",
        confirmPin: "445566",
        purpose: "setup",
      },
    });
    assert.equal(lockedByIdSwitch.status, 429);

    // 6. Complete setup & Forgot PIN end-to-end on Sunil (ATG-000119)
    const sunilChal = await jsonFetch(isoUrl, "/api/auth/driver/pin/challenge", {
      method: "POST",
      body: { idNumber: "ATG-000119", purpose: "setup" },
    });
    assert.equal(sunilChal.status, 200);
    const sunilSetup = await jsonFetch(isoUrl, "/api/auth/driver/pin/setup", {
      method: "POST",
      body: {
        idNumber: "ATG-000119",
        verificationCode: sent[2].code,
        pin: "112233",
        confirmPin: "112233",
        purpose: "setup",
      },
    });
    assert.equal(sunilSetup.status, 200);

    // Now Sunil has a PIN -> purpose='setup' MUST be rejected (400)
    const dupSetupChal = await jsonFetch(isoUrl, "/api/auth/driver/pin/challenge", {
      method: "POST",
      body: { idNumber: "ATG-000119", purpose: "setup" },
    });
    assert.equal(dupSetupChal.status, 400);

    // Sunil uses Forgot PIN (purpose='reset') -> receives reset OTP -> resets PIN to 998877
    const forgotChal = await jsonFetch(isoUrl, "/api/auth/driver/pin/challenge", {
      method: "POST",
      body: { idNumber: "ATG-000119", purpose: "reset" },
    });
    assert.equal(forgotChal.status, 200);
    const resetPinRes = await jsonFetch(isoUrl, "/api/auth/driver/pin/setup", {
      method: "POST",
      body: {
        idNumber: "ATG-000119",
        verificationCode: sent[3].code,
        pin: "998877",
        confirmPin: "998877",
        purpose: "reset",
      },
    });
    assert.equal(resetPinRes.status, 200);
    assert.ok(resetPinRes.data.token);

    // Old PIN rejected, new PIN logs in
    assert.equal(
      (
        await jsonFetch(isoUrl, "/api/auth/driver/login", {
          method: "POST",
          body: { idNumber: "ATG-000119", pin: "112233" },
        })
      ).status,
      401
    );
    assert.equal(
      (
        await jsonFetch(isoUrl, "/api/auth/driver/login", {
          method: "POST",
          body: { idNumber: "ATG-000119", pin: "998877" },
        })
      ).status,
      200
    );

    await new Promise((resolve) => isoServer.close(resolve));
    isoDb.close();

    // 7. Without SMS webhook, requesting /pin/challenge must NOT clobber an active Admin reset-pin code
    const noSmsDb = openDatabase(":memory:");
    noSmsDb.prepare("UPDATE admins SET password_hash = ? WHERE lower(email) = ?").run(
      hashPassword(testAdminPassword),
      testAdminEmail
    );
    const noSmsServer = http.createServer(createApp({ db: noSmsDb, config: testConfig }));
    await new Promise((resolve) => noSmsServer.listen(0, "127.0.0.1", resolve));
    const noSmsUrl = `http://127.0.0.1:${noSmsServer.address().port}`;
    const noSmsAdmin = await jsonFetch(noSmsUrl, "/api/auth/admin/login", {
      method: "POST",
      body: { email: testAdminEmail, password: testAdminPassword },
    });
    const adminCodeRes = await jsonFetch(noSmsUrl, "/api/admin/drivers/nimal/reset-pin", {
      method: "POST",
      token: noSmsAdmin.data.token,
    });
    assert.equal(adminCodeRes.status, 200);
    const adminCode = adminCodeRes.data.resetChallenge.verificationCode;

    // Driver clicks Request Code -> returns selfVerifyAllowed:false AND keeps adminCode active
    const chalNoSms = await jsonFetch(noSmsUrl, "/api/auth/driver/pin/challenge", {
      method: "POST",
      body: { idNumber: "ATG-000124", purpose: "setup" },
    });
    assert.equal(chalNoSms.status, 200);
    assert.equal(chalNoSms.data.selfVerifyAllowed, false);

    // Admin code still works for PIN setup
    const setupWithAdminCode = await jsonFetch(noSmsUrl, "/api/auth/driver/pin/setup", {
      method: "POST",
      body: {
        idNumber: "ATG-000124",
        verificationCode: adminCode,
        pin: "776655",
        confirmPin: "776655",
        purpose: "setup",
      },
    });
    assert.equal(setupWithAdminCode.status, 200);
    assert.ok(setupWithAdminCode.data.token);

    await new Promise((resolve) => noSmsServer.close(resolve));
    noSmsDb.close();
  });

  it("23. Phase 0 repository & rate-limiter abstractions default to SQLite/memory and fail clearly on unsupported drivers", async () => {
    assert.equal(resolveDbDriver(undefined), "sqlite");
    assert.equal(resolveDbDriver(""), "sqlite");
    assert.equal(resolveDbDriver("  SQLite "), "sqlite");
    assert.equal(assertSupportedDbDriver(undefined), "sqlite");
    assert.equal(assertSupportedDbDriver("sqlite"), "sqlite");

    assert.equal(assertSupportedDbDriver("postgres"), "postgres");
    assert.throws(
      () => assertSupportedDbDriver("mysql"),
      /Unsupported ATOZ_DB_DRIVER="mysql"/
    );
    assert.throws(
      () => createStore({ db, config: { DB_DRIVER: "mysql" } }),
      /Unsupported ATOZ_DB_DRIVER="mysql"/
    );
    assert.throws(
      () => createStore({ db, config: { DB_DRIVER: "postgres" } }),
      /requires a pgPool instance/
    );
    assert.throws(
      () => createRateLimiter({ config: { RATE_LIMIT_STORE: "redis" } }),
      /Unsupported ATOZ_RATE_LIMIT_STORE="redis"/
    );

    const prevDriverEnv = process.env.ATOZ_DB_DRIVER;
    try {
      process.env.ATOZ_DB_DRIVER = "mysql";
      assert.throws(() => openDatabase(":memory:"), /Unsupported ATOZ_DB_DRIVER="mysql"/);
    } finally {
      if (prevDriverEnv === undefined) delete process.env.ATOZ_DB_DRIVER;
      else process.env.ATOZ_DB_DRIVER = prevDriverEnv;
    }

    const memStore = createStore({ db, config: { DB_DRIVER: "sqlite" } });
    assert.equal(memStore.driverName, "sqlite");
    const memLimiter = createRateLimiter({ config: testConfig });
    assert.equal(memLimiter.driverName, "memory");

    // Injected store & rateLimiter work cleanly with createApp
    const customApp = createApp({
      db,
      config: testConfig,
      store: memStore,
      rateLimiter: memLimiter,
    });
    const http = require("node:http");
    const customSrv = http.createServer(customApp);
    await new Promise((resolve) => customSrv.listen(0, "127.0.0.1", resolve));
    const customUrl = `http://127.0.0.1:${customSrv.address().port}`;
    const health = await jsonFetch(customUrl, "/api/health");
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);
    await new Promise((resolve) => customSrv.close(resolve));
  });

  it("24. Multi-vehicle registration validates canonical vehicle types, rejects invalid ones, and keeps legacy 'Tuk' rows compatible", async () => {
    const baseReg = {
      fullName: "Vehicle Validation Driver",
      nic: "199511122233",
      phone: "0771002001",
      whatsapp: "0771002001",
      vehicleReg: "WP VEH-0001",
      vehicleModel: "Test Vehicle",
      vehicleColour: "White",
      province: "Western Province",
      district: "Colombo District",
      dsDivision: "Thimbirigasyaya",
      town: "Bambalapitiya",
      nearbyAreas: true,
      agreeTerms: true,
    };

    for (const invalidType of ["", "helicopter", "Tuk / Three-Wheeler", "suv"]) {
      const bad = await jsonFetch(baseUrl, "/api/drivers/register", {
        method: "POST",
        body: { ...baseReg, vehicleType: invalidType },
      });
      assert.equal(bad.status, 400, `Expected 400 for vehicleType="${invalidType}"`);
    }

    const specs = [
      { type: "three_wheel", nic: "199500000001", phone: "0773100001", reg: "WP MV-1001", label: "Three Wheel / Tuk" },
      { type: "bike", nic: "199500000002", phone: "0773100002", reg: "WP MV-1002", label: "Bike / Motorcycle" },
      { type: "car", nic: "199500000003", phone: "0773100003", reg: "WP MV-1003", label: "Car" },
      { type: "van", nic: "199500000004", phone: "0773100004", reg: "WP MV-1004", label: "Van" },
      { type: "lorry", nic: "199500000005", phone: "0773100005", reg: "WP MV-1005", label: "Transport Lorry" },
    ];

    const createdIds = [];
    try {
      for (const spec of specs) {
        const res = await jsonFetch(baseUrl, "/api/drivers/register", {
          method: "POST",
          body: {
            ...baseReg,
            fullName: `Driver ${spec.type}`,
            nic: spec.nic,
            phone: spec.phone,
            whatsapp: spec.phone,
            vehicleReg: spec.reg,
            vehicleType: spec.type,
          },
        });
        assert.equal(res.status, 201);
        assert.equal(res.data.driver.vehicleType, spec.type);
        assert.equal(res.data.driver.vehicle_type, spec.type);
        assert.ok(res.data.driver.serviceName);
        createdIds.push(res.data.driver.id);
      }

      // Legacy seed row 'nimal' (stored as 'Tuk') remains backward-compatible as three_wheel
      const adminList = await jsonFetch(baseUrl, "/api/admin/drivers", {
        token: adminToken,
      });
      assert.equal(adminList.status, 200);
      const nimal = adminList.data.drivers.find((d) => d.id === "nimal");
      assert.ok(nimal);
      assert.equal(nimal.vehicleType, "three_wheel");
      assert.equal(nimal.vehicle_type, "three_wheel");
    } finally {
      for (const id of createdIds) {
        db.prepare("DELETE FROM drivers WHERE id = ?").run(id);
      }
    }
  });

  it("25. Nearby drivers API filters accurately by vehicleType (three_wheel, bike, car, van, lorry), handles legacy 'Tuk', rejects invalid filter (400), and enforces eligibility", async () => {
    const specs = [
      { type: "bike", nic: "199600000011", phone: "0774100011", reg: "WP NF-2001", pin: "112233", lat: 6.9150, lng: 79.8615 },
      { type: "car", nic: "199600000012", phone: "0774100012", reg: "WP NF-2002", pin: "223344", lat: 6.9152, lng: 79.8618 },
      { type: "van", nic: "199600000013", phone: "0774100013", reg: "WP NF-2003", pin: "334455", lat: 6.9155, lng: 79.8620 },
      { type: "lorry", nic: "199600000014", phone: "0774100014", reg: "WP NF-2004", pin: "445566", lat: 6.9158, lng: 79.8622 },
      { type: "car", nic: "199600000015", phone: "0774100015", reg: "WP NF-2005", pin: "556677", lat: 6.9160, lng: 79.8625, blockAfter: true },
    ];

    const createdIds = [];
    try {
      // Ensure nimal (legacy 'Tuk' row) is approved, unblocked, available with fresh GPS
      await jsonFetch(baseUrl, "/api/admin/drivers/nimal/unblock", { method: "POST", token: adminToken });
      await jsonFetch(baseUrl, "/api/drivers/availability", {
        method: "POST",
        token: nimalToken,
        body: { available: true },
      });
      await jsonFetch(baseUrl, "/api/drivers/location", {
        method: "POST",
        token: nimalToken,
        body: { latitude: 6.9174, longitude: 79.8612, accuracy: 10 },
      });

      const tokensById = {};
      for (const spec of specs) {
        const regRes = await jsonFetch(baseUrl, "/api/drivers/register", {
          method: "POST",
          body: {
            fullName: `Nearby ${spec.type} ${spec.reg}`,
            nic: spec.nic,
            phone: spec.phone,
            whatsapp: spec.phone,
            vehicleReg: spec.reg,
            vehicle_type: spec.type,
            vehicleModel: `Model ${spec.type}`,
            vehicleColour: "Silver",
            province: "Western Province",
            district: "Colombo District",
            dsDivision: "Thimbirigasyaya",
            town: "Bambalapitiya",
            nearbyAreas: true,
            agreeTerms: true,
          },
        });
        assert.equal(regRes.status, 201);
        const id = regRes.data.driver.id;
        createdIds.push(id);

        const appRes = await jsonFetch(baseUrl, `/api/admin/drivers/${id}/approve`, {
          method: "POST",
          token: adminToken,
        });
        assert.equal(appRes.status, 200);

        const setupRes = await jsonFetch(baseUrl, "/api/auth/driver/pin/setup", {
          method: "POST",
          body: {
            idNumber: spec.nic,
            registeredPhone: spec.phone,
            nic: spec.nic,
            vehicleReg: spec.reg,
            pin: spec.pin,
            confirmPin: spec.pin,
            purpose: "setup",
          },
        });
        assert.equal(setupRes.status, 200);
        const token = setupRes.data.token;
        tokensById[id] = token;

        await jsonFetch(baseUrl, "/api/drivers/availability", {
          method: "POST",
          token,
          body: { available: true },
        });
        await jsonFetch(baseUrl, "/api/drivers/location", {
          method: "POST",
          token,
          body: { latitude: spec.lat, longitude: spec.lng, accuracy: 12 },
        });

        if (spec.blockAfter) {
          await jsonFetch(baseUrl, `/api/admin/drivers/${id}/block`, {
            method: "POST",
            token: adminToken,
            body: { reason: "Blocked vehicle check" },
          });
        }
      }

      // 1. Unfiltered nearby query returns nimal + bike + eligible car + van + lorry (not blocked car)
      const allRes = await jsonFetch(baseUrl, "/api/drivers/nearby?lat=6.9147&lng=79.8612&radius=5000");
      assert.equal(allRes.status, 200);
      assert.equal(allRes.data.drivers.some((d) => d.id === "nimal"), true);
      for (let i = 0; i < 4; i++) {
        assert.equal(allRes.data.drivers.some((d) => d.id === createdIds[i]), true);
      }
      assert.equal(allRes.data.drivers.some((d) => d.id === createdIds[4]), false);

      // 2. Filter by three_wheel matches nimal (legacy 'Tuk') and excludes bike/car/van/lorry
      const tukRes = await jsonFetch(
        baseUrl,
        "/api/drivers/nearby?lat=6.9147&lng=79.8612&radius=5000&vehicleType=three_wheel"
      );
      assert.equal(tukRes.status, 200);
      const nimalNearby = tukRes.data.drivers.find((d) => d.id === "nimal");
      assert.ok(nimalNearby);
      assert.equal(nimalNearby.vehicleType, "three_wheel");
      assert.equal(nimalNearby.vehicle_type, "three_wheel");
      assert.equal(nimalNearby.vehicle, "three_wheel");
      assert.equal(
        tukRes.data.drivers.every((d) => d.vehicleType === "three_wheel"),
        true
      );

      // 3. Filter each new vehicle type individually
      const filterTargets = [
        { type: "bike", expectedId: createdIds[0] },
        { type: "car", expectedId: createdIds[1], excludedId: createdIds[4] },
        { type: "van", expectedId: createdIds[2] },
        { type: "lorry", expectedId: createdIds[3] },
      ];
      for (const target of filterTargets) {
        const res = await jsonFetch(
          baseUrl,
          `/api/drivers/nearby?lat=6.9147&lng=79.8612&radius=5000&vehicleType=${target.type}`
        );
        assert.equal(res.status, 200);
        assert.equal(res.data.drivers.length, 1, `Expected 1 driver for vehicleType=${target.type}`);
        assert.equal(res.data.drivers[0].id, target.expectedId);
        assert.equal(res.data.drivers[0].vehicleType, target.type);
        if (target.excludedId) {
          assert.equal(res.data.drivers.some((d) => d.id === target.excludedId), false);
        }
      }

      // 4. Invalid vehicleType query parameter rejected cleanly
      const badFilter = await jsonFetch(
        baseUrl,
        "/api/drivers/nearby?lat=6.9147&lng=79.8612&radius=5000&vehicleType=spaceship"
      );
      assert.equal(badFilter.status, 400);
    } finally {
      for (const id of createdIds) {
        db.prepare("DELETE FROM driver_requests WHERE driver_id = ?").run(id);
        db.prepare("DELETE FROM driver_pin_challenges WHERE driver_id = ?").run(id);
        db.prepare("DELETE FROM driver_locations WHERE driver_id = ?").run(id);
        db.prepare("DELETE FROM drivers WHERE id = ?").run(id);
      }
    }
  });

  it("26. Customer filters support Province/District/DS Division/Town, Status (all/online/offline), Vehicle Type, combined queries without fake offline GPS, and hide blocked/rejected/pending/stale drivers", async () => {
    const specs = [
      // Colombo online Car (eligible)
      {
        key: "colomboOnlineCar",
        fullName: "Nimal Car",
        nic: "199700000101",
        phone: "0775100101",
        reg: "WP CB-1001",
        type: "car",
        province: "Western Province",
        district: "Colombo District",
        dsDivision: "Thimbirigasyaya",
        town: "Bambalapitiya",
        approve: true,
        online: true,
        lat: 6.8935,
        lng: 79.8552,
      },
      // Colombo offline Van (eligible offline — NO fake GPS)
      {
        key: "colomboOfflineVan",
        fullName: "Amal Colombo Van",
        nic: "199700000102",
        phone: "0775100102",
        reg: "WP CB-1002",
        type: "van",
        province: "Western Province",
        district: "Colombo District",
        dsDivision: "Kesbewa",
        town: "Bokundara",
        approve: true,
        online: false,
      },
      // Kandy offline Van (Example 2: Location = Kandy, Status = Offline, Vehicle = Van)
      {
        key: "kandyOfflineVan",
        fullName: "Kamal Kandy Van",
        nic: "199700000103",
        phone: "0775100103",
        reg: "CP KY-2001",
        type: "van",
        province: "Central Province",
        district: "Kandy District",
        dsDivision: "Kandy Four Gravets & Gangawata Korale",
        town: "Ampitiya North",
        approve: true,
        online: false,
      },
      // Galle online Three Wheel + Galle offline Three Wheel (Example 3: Status = All, Vehicle = Three Wheel)
      {
        key: "galleOnlineTuk",
        fullName: "Ruwan Galle Tuk",
        nic: "199700000104",
        phone: "0775100104",
        reg: "SP GL-3001",
        type: "three_wheel",
        province: "Southern Province",
        district: "Galle District",
        dsDivision: "Galle Four Gravets",
        town: "China Garden",
        approve: true,
        online: true,
        lat: 6.0535,
        lng: 80.221,
      },
      {
        key: "galleOfflineTuk",
        fullName: "Channa Galle Tuk",
        nic: "199700000105",
        phone: "0775100105",
        reg: "SP GL-3002",
        type: "three_wheel",
        province: "Southern Province",
        district: "Galle District",
        dsDivision: "Galle Four Gravets",
        town: "China Garden",
        approve: true,
        online: false,
      },
      // Colombo online Car with STALE GPS -> must be hidden from online results
      {
        key: "colomboStaleCar",
        fullName: "Stale GPS Car",
        nic: "199700000106",
        phone: "0775100106",
        reg: "WP CB-1006",
        type: "car",
        province: "Western Province",
        district: "Colombo District",
        dsDivision: "Thimbirigasyaya",
        town: "Bambalapitiya",
        approve: true,
        online: true,
        lat: 6.894,
        lng: 79.856,
        staleGps: true,
      },
      // Blocked Car -> hidden from online, offline, and all
      {
        key: "colomboBlockedCar",
        fullName: "Blocked Car",
        nic: "199700000107",
        phone: "0775100107",
        reg: "WP CB-1007",
        type: "car",
        province: "Western Province",
        district: "Colombo District",
        dsDivision: "Thimbirigasyaya",
        town: "Bambalapitiya",
        approve: true,
        online: false,
        block: true,
      },
      // Rejected Van in Kandy -> hidden from online, offline, and all
      {
        key: "kandyRejectedVan",
        fullName: "Rejected Kandy Van",
        nic: "199700000108",
        phone: "0775100108",
        reg: "CP KY-2008",
        type: "van",
        province: "Central Province",
        district: "Kandy District",
        dsDivision: "Kandy Four Gravets & Gangawata Korale",
        town: "Ampitiya North",
        reject: true,
      },
      // Pending Bike in Colombo -> hidden from online, offline, and all
      {
        key: "colomboPendingBike",
        fullName: "Pending Bike",
        nic: "199700000109",
        phone: "0775100109",
        reg: "WP CB-1009",
        type: "bike",
        province: "Western Province",
        district: "Colombo District",
        dsDivision: "Thimbirigasyaya",
        town: "Bambalapitiya",
      },
    ];

    const idsByKey = {};
    const allIds = [];
    try {
      for (const spec of specs) {
        const reg = await jsonFetch(baseUrl, "/api/drivers/register", {
          method: "POST",
          body: {
            fullName: spec.fullName,
            nic: spec.nic,
            phone: spec.phone,
            whatsapp: spec.phone,
            vehicleReg: spec.reg,
            vehicleType: spec.type,
            vehicleModel: `Model ${spec.type}`,
            vehicleColour: "White",
            province: spec.province,
            district: spec.district,
            dsDivision: spec.dsDivision,
            town: spec.town,
            nearbyAreas: true,
            agreeTerms: true,
          },
        });
        assert.equal(reg.status, 201);
        const id = reg.data.driver.id;
        idsByKey[spec.key] = id;
        allIds.push(id);

        if (spec.reject) {
          await jsonFetch(baseUrl, `/api/admin/drivers/${id}/reject`, {
            method: "POST",
            token: adminToken,
          });
          continue;
        }
        if (!spec.approve) continue;

        await jsonFetch(baseUrl, `/api/admin/drivers/${id}/approve`, {
          method: "POST",
          token: adminToken,
        });

        const setup = await jsonFetch(baseUrl, "/api/auth/driver/pin/setup", {
          method: "POST",
          body: {
            idNumber: spec.nic,
            registeredPhone: spec.phone,
            nic: spec.nic,
            vehicleReg: spec.reg,
            pin: "135790",
            confirmPin: "135790",
            purpose: "setup",
          },
        });
        assert.equal(setup.status, 200);
        const token = setup.data.token;

        if (spec.online) {
          await jsonFetch(baseUrl, "/api/drivers/availability", {
            method: "POST",
            token,
            body: { available: true },
          });
          await jsonFetch(baseUrl, "/api/drivers/location", {
            method: "POST",
            token,
            body: { latitude: spec.lat, longitude: spec.lng, accuracy: 10 },
          });
          if (spec.staleGps) {
            const staleAt = Date.now() - (testConfig.LOCATION_MAX_AGE_SECONDS + 30) * 1000;
            db.prepare("UPDATE drivers SET latest_location_at = ? WHERE id = ?").run(staleAt, id);
          }
        }
        if (spec.block) {
          await jsonFetch(baseUrl, `/api/admin/drivers/${id}/block`, {
            method: "POST",
            token: adminToken,
            body: { reason: "Suspended" },
          });
        }
      }

      // Invalid status filter rejected (400)
      const badStatus = await jsonFetch(
        baseUrl,
        "/api/drivers/nearby?lat=6.9147&lng=79.8612&radius=5000&status=bogus"
      );
      assert.equal(badStatus.status, 400);

      // Example 1: Location = Colombo District, Status = Online, Vehicle = Car (with customer GPS + location filter)
      const ex1 = await jsonFetch(
        baseUrl,
        "/api/drivers/nearby?lat=6.8930&lng=79.8550&radius=5000&status=online&vehicleType=car&province=Western%20Province&district=Colombo%20District&dsDivision=Thimbirigasyaya&town=Bambalapitiya"
      );
      assert.equal(ex1.status, 200);
      assert.equal(ex1.data.onlineDrivers.some((d) => d.id === idsByKey.colomboOnlineCar), true);
      assert.equal(ex1.data.onlineDrivers.some((d) => d.id === idsByKey.colomboStaleCar), false);
      assert.equal(ex1.data.onlineDrivers.some((d) => d.id === idsByKey.colomboBlockedCar), false);
      assert.equal(ex1.data.offlineDrivers.length, 0);
      const carDto = ex1.data.onlineDrivers.find((d) => d.id === idsByKey.colomboOnlineCar);
      assert.equal(carDto.isOnline, true);
      assert.equal(carDto.phone, "0775100101");
      assert.equal(carDto.pinHash, undefined);
      assert.equal(carDto.nic, undefined);
      assert.equal(carDto.passwordHash, undefined);

      // Example 2: Location = Kandy District, Status = Offline, Vehicle = Van (no customer GPS required!)
      const ex2 = await jsonFetch(
        baseUrl,
        "/api/drivers/nearby?status=offline&vehicleType=van&province=Central%20Province&district=Kandy%20District"
      );
      assert.equal(ex2.status, 200);
      assert.equal(ex2.data.onlineDrivers.length, 0);
      assert.equal(ex2.data.offlineDrivers.length, 1);
      const kandyVan = ex2.data.offlineDrivers[0];
      assert.equal(kandyVan.id, idsByKey.kandyOfflineVan);
      assert.equal(kandyVan.isOnline, false);
      assert.equal(kandyVan.status, "offline");
      assert.equal(kandyVan.latitude, null);
      assert.equal(kandyVan.longitude, null);
      assert.equal(kandyVan.distanceMeters, null);
      assert.equal(kandyVan.phone, "0775100103");
      assert.ok(kandyVan.registeredArea);
      assert.equal(kandyVan.nic, undefined);
      assert.equal(kandyVan.pinHash, undefined);

      // Example 3: Location = Galle District, Status = All, Vehicle = Three Wheel -> returns BOTH online + offline Galle tuks
      const ex3 = await jsonFetch(
        baseUrl,
        "/api/drivers/nearby?status=all&vehicleType=three_wheel&province=Southern%20Province&district=Galle%20District"
      );
      assert.equal(ex3.status, 200);
      assert.equal(ex3.data.onlineDrivers.some((d) => d.id === idsByKey.galleOnlineTuk), true);
      assert.equal(ex3.data.offlineDrivers.some((d) => d.id === idsByKey.galleOfflineTuk), true);
      assert.equal(
        ex3.data.offlineDrivers.every((d) => d.latitude === null && d.longitude === null && d.isOnline === false),
        true
      );

      // Example 4: Location = Colombo District, Status = All, Vehicle = All -> includes eligible online + offline Colombo drivers across vehicle types; excludes blocked/rejected/pending/stale
      const ex4 = await jsonFetch(
        baseUrl,
        "/api/drivers/nearby?status=all&province=Western%20Province&district=Colombo%20District"
      );
      assert.equal(ex4.status, 200);
      assert.equal(ex4.data.onlineDrivers.some((d) => d.id === idsByKey.colomboOnlineCar), true);
      assert.equal(ex4.data.offlineDrivers.some((d) => d.id === idsByKey.colomboOfflineVan), true);
      const allReturnedIds = new Set(ex4.data.drivers.map((d) => d.id));
      assert.equal(allReturnedIds.has(idsByKey.colomboStaleCar), false);
      assert.equal(allReturnedIds.has(idsByKey.colomboBlockedCar), false);
      assert.equal(allReturnedIds.has(idsByKey.colomboPendingBike), false);
      assert.equal(allReturnedIds.has(idsByKey.kandyRejectedVan), false);

      // Narrower DS Division + Town filters: Kesbewa/Bokundara includes colomboOfflineVan and excludes colomboOnlineCar
      const kesbewa = await jsonFetch(
        baseUrl,
        "/api/drivers/nearby?status=all&province=Western%20Province&district=Colombo%20District&dsDivision=Kesbewa&town=Bokundara"
      );
      assert.equal(kesbewa.status, 200);
      assert.equal(kesbewa.data.drivers.some((d) => d.id === idsByKey.colomboOfflineVan), true);
      assert.equal(kesbewa.data.drivers.some((d) => d.id === idsByKey.colomboOnlineCar), false);
    } finally {
      for (const id of allIds) {
        db.prepare("DELETE FROM driver_requests WHERE driver_id = ?").run(id);
        db.prepare("DELETE FROM driver_pin_challenges WHERE driver_id = ?").run(id);
        db.prepare("DELETE FROM driver_locations WHERE driver_id = ?").run(id);
        db.prepare("DELETE FROM drivers WHERE id = ?").run(id);
      }
    }
  });
});
