"use strict";

const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const baseConfig = require("../server/config");
const { hashPassword } = require("../server/auth");
const { openDatabase } = require("../server/db");
const { createApp, createHttpServer } = require("../server/app");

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
});
