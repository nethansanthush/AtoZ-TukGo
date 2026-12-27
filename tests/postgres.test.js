"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");

const baseConfig = require("../server/config");
const { openDatabase } = require("../server/db");
const { createApp } = require("../server/app");
const { createSqliteStore } = require("../server/repos/sqlite");
const { createStore } = require("../server/repos");
const {
  PG_SCHEMA_PATH,
  normalizeDriverRow,
  normalizeAdminRow,
  normalizeChallengeRow,
  normalizeRequestRow,
  formatAppId,
  buildPgPoolOptions,
  createPostgresStore,
} = require("../server/repos/postgres");
const {
  TABLE_COLUMN_SPECS,
  parseCliArgs,
  readSqliteSnapshot,
  copySnapshotToPostgres,
  verifySqliteVsPostgres,
  toExpectedPgAdminRow,
  toExpectedPgDriverRow,
  toExpectedPgRequestRow,
  toExpectedPgChallengeRow,
  toExpectedPgLocationRow,
  runCli,
} = require("../server/migrate-sqlite-to-pg");

function createMockPgPool(handler) {
  const calls = [];
  const queryFn = async (sql, params = []) => {
    const cleanSql = String(sql).trim();
    calls.push({ sql: cleanSql, params });
    return handler(cleanSql, params, calls);
  };

  const pool = {
    calls,
    query: queryFn,
    async connect() {
      return {
        query: queryFn,
        release() {},
      };
    },
    async end() {},
  };
  return pool;
}

function buildStatefulMockPgClient(initial = {}) {
  const state = {
    admins: [...(initial.admins || [])],
    drivers: [...(initial.drivers || [])],
    driver_requests: [...(initial.driver_requests || [])],
    driver_pin_challenges: [...(initial.driver_pin_challenges || [])],
    driver_locations: [...(initial.driver_locations || [])],
    appIdSeq: initial.appIdSeq ?? 126,
    locSeq: initial.locSeq ?? 1,
  };
  let txSnapshot = null;
  const queries = [];

  function cloneState() {
    return JSON.parse(JSON.stringify(state));
  }

  function restoreState(snap) {
    state.admins = snap.admins;
    state.drivers = snap.drivers;
    state.driver_requests = snap.driver_requests;
    state.driver_pin_challenges = snap.driver_pin_challenges;
    state.driver_locations = snap.driver_locations;
    state.appIdSeq = snap.appIdSeq;
    state.locSeq = snap.locSeq;
  }

  const client = {
    state,
    queries,
    async query(sql, params = []) {
      const s = String(sql).trim();
      queries.push({ sql: s, params });

      if (s === "BEGIN") {
        txSnapshot = cloneState();
        return { rows: [], rowCount: 0 };
      }
      if (s === "COMMIT") {
        txSnapshot = null;
        return { rows: [], rowCount: 0 };
      }
      if (s === "ROLLBACK") {
        if (txSnapshot) restoreState(txSnapshot);
        txSnapshot = null;
        return { rows: [], rowCount: 0 };
      }
      if (s.includes("CREATE TABLE") || s.includes("CREATE SEQUENCE")) {
        return { rows: [], rowCount: 0 };
      }

      if (s.startsWith("INSERT INTO admins")) {
        const [id, email, password_hash, created_at, updated_at] = params;
        if (state.admins.some((a) => String(a.id) === String(id))) {
          return { rows: [], rowCount: 0 };
        }
        state.admins.push({ id, email, password_hash, created_at: String(created_at), updated_at: String(updated_at) });
        return { rows: [], rowCount: 1 };
      }

      if (s.startsWith("INSERT INTO drivers")) {
        const [
          id, app_id, app_id_norm, first_name, name, service_name, phone, phone_norm, whatsapp,
          nic, nic_norm, password_hash, pin_hash, pin_updated_at,
          vehicle_type, reg_no, reg_no_norm, model, colour, area,
          province, district, ds_division, town, rating, photo_url,
          approval_status, availability_status, blocked, block_reason, blocked_date,
          payment_status, due_date, latest_latitude, latest_longitude, latest_accuracy,
          latest_location_at, created_at, updated_at,
        ] = params;
        if (state.drivers.some((d) => String(d.id) === String(id))) {
          return { rows: [], rowCount: 0 };
        }
        state.drivers.push({
          id, app_id, app_id_norm, first_name, name, service_name, phone, phone_norm, whatsapp,
          nic, nic_norm, password_hash, pin_hash,
          pin_updated_at: pin_updated_at == null ? null : String(pin_updated_at),
          vehicle_type, reg_no, reg_no_norm, model, colour, area,
          province, district, ds_division, town, rating, photo_url,
          approval_status, availability_status, blocked: Boolean(blocked),
          block_reason, blocked_date, payment_status, due_date,
          latest_latitude, latest_longitude, latest_accuracy,
          latest_location_at: latest_location_at == null ? null : String(latest_location_at),
          created_at: String(created_at), updated_at: String(updated_at),
        });
        return { rows: [], rowCount: 1 };
      }

      if (s.startsWith("INSERT INTO driver_requests")) {
        const [id, driver_id, customer_latitude, customer_longitude, status, created_at, updated_at] = params;
        if (state.driver_requests.some((r) => String(r.id) === String(id))) {
          return { rows: [], rowCount: 0 };
        }
        state.driver_requests.push({
          id, driver_id, customer_latitude, customer_longitude, status,
          created_at: String(created_at), updated_at: String(updated_at),
        });
        return { rows: [], rowCount: 1 };
      }

      if (s.startsWith("INSERT INTO driver_pin_challenges")) {
        const [id, driver_id, code_hash, purpose, attempts, expires_at, used_at, created_at] = params;
        if (state.driver_pin_challenges.some((c) => String(c.id) === String(id))) {
          return { rows: [], rowCount: 0 };
        }
        state.driver_pin_challenges.push({
          id, driver_id, code_hash, purpose, attempts,
          expires_at: String(expires_at),
          used_at: used_at == null ? null : String(used_at),
          created_at: String(created_at),
        });
        return { rows: [], rowCount: 1 };
      }

      if (s.startsWith("INSERT INTO driver_locations")) {
        const [id, driver_id, latitude, longitude, accuracy, recorded_at] = params;
        if (state.driver_locations.some((l) => String(l.id) === String(id))) {
          return { rows: [], rowCount: 0 };
        }
        state.driver_locations.push({
          id: String(id),
          driver_id,
          latitude,
          longitude,
          accuracy,
          recorded_at: String(recorded_at),
        });
        return { rows: [], rowCount: 1 };
      }

      if (s.includes("setval('driver_app_id_seq'")) {
        state.appIdSeq = Number(params[0]) + 1;
        return { rows: [{ setval: String(params[0]) }], rowCount: 1 };
      }

      if (s.includes("setval(pg_get_serial_sequence('driver_locations'")) {
        const maxId = state.driver_locations.reduce((m, l) => Math.max(m, Number(l.id)), 1);
        state.locSeq = maxId + 1;
        return { rows: [{ setval: String(maxId) }], rowCount: 1 };
      }

      const singleMatch = s.match(
        /^SELECT .+ FROM (admins|drivers|driver_requests|driver_pin_challenges|driver_locations) WHERE id = \$1 LIMIT 1$/
      );
      if (singleMatch) {
        const tbl = singleMatch[1];
        const row = state[tbl].find((r) => String(r.id) === String(params[0]));
        return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
      }

      const allMatch = s.match(
        /^SELECT .+ FROM (admins|drivers|driver_requests|driver_pin_challenges|driver_locations) ORDER BY id$/
      );
      if (allMatch) {
        const tbl = allMatch[1];
        return { rows: [...state[tbl]], rowCount: state[tbl].length };
      }

      return { rows: [], rowCount: 0 };
    },
    release() {},
  };

  return client;
}

describe("AtoZ TukGo Phase 1 PostgreSQL Preparation Unit & Contract Tests", () => {
  it("1. Defaults remain SQLite and config supports ATOZ_DB_DRIVER, DATABASE_URL, PG_POOL_MAX, PG_SSL", () => {
    assert.equal(baseConfig.DB_DRIVER, "sqlite");
    assert.equal(typeof baseConfig.PG_POOL_MAX, "number");

    assert.throws(
      () => buildPgPoolOptions({ DATABASE_URL: "" }),
      /DATABASE_URL is required/
    );

    const localOpts = buildPgPoolOptions({
      DATABASE_URL: "postgres://user:pass@localhost:5432/tukgo",
      PG_POOL_MAX: 35,
      PG_SSL: "",
    });
    assert.equal(localOpts.connectionString, "postgres://user:pass@localhost:5432/tukgo");
    assert.equal(localOpts.max, 35);
    assert.equal(localOpts.ssl, false);

    const sslStrictOpts = buildPgPoolOptions({
      DATABASE_URL: "postgres://user:pass@db.example:5432/tukgo",
      PG_SSL: "require",
    });
    assert.deepEqual(sslStrictOpts.ssl, { rejectUnauthorized: true });

    const sslRelaxedOpts = buildPgPoolOptions({
      DATABASE_URL: "postgres://user:pass@db.example:5432/tukgo",
      PG_SSL: "no-verify",
    });
    assert.deepEqual(sslRelaxedOpts.ssl, { rejectUnauthorized: false });
  });

  it("2. server/schema.pg.sql defines all 5 tables, PostgreSQL types, sequence, and required indexes", () => {
    const sql = fs.readFileSync(PG_SCHEMA_PATH, "utf8");
    for (const obj of [
      "CREATE SEQUENCE IF NOT EXISTS driver_app_id_seq",
      "CREATE TABLE IF NOT EXISTS admins",
      "CREATE TABLE IF NOT EXISTS drivers",
      "CREATE TABLE IF NOT EXISTS driver_locations",
      "CREATE TABLE IF NOT EXISTS driver_requests",
      "CREATE TABLE IF NOT EXISTS driver_pin_challenges",
      "BIGINT",
      "BOOLEAN",
      "DOUBLE PRECISION",
      "BIGSERIAL",
      "idx_drivers_nic_norm",
      "idx_drivers_reg_no_norm",
      "idx_drivers_approval_status",
      "idx_drivers_blocked",
      "idx_drivers_availability_status",
      "idx_drivers_visibility",
      "phone_norm TEXT UNIQUE NOT NULL",
      "app_id_norm TEXT UNIQUE NOT NULL",
    ]) {
      assert.ok(sql.includes(obj), `Expected schema.pg.sql to include "${obj}"`);
    }
  });

  it("3. PostgreSQL repository matches the exact async method interface of SQLite repository", () => {
    const memDb = openDatabase(":memory:");
    const sqliteStore = createSqliteStore({ db: memDb });
    const mockPool = createMockPgPool(async () => ({ rows: [], rowCount: 0 }));
    const pgStore = createStore({
      pgPool: mockPool,
      config: { DB_DRIVER: "postgres" },
    });

    assert.equal(pgStore.driverName, "postgres");
    const sqliteKeys = Object.keys(sqliteStore).filter((k) => typeof sqliteStore[k] === "function").sort();
    const pgKeys = Object.keys(pgStore).filter((k) => typeof pgStore[k] === "function").sort();
    assert.deepEqual(pgKeys, sqliteKeys);

    assert.throws(
      () => createStore({ config: { DB_DRIVER: "postgres" } }),
      /requires a pgPool instance/
    );

    memDb.close();
  });

  it("4. Row normalizers preserve numeric timestamps and SQLite-compatible blocked 0/1 parity", () => {
    const drv = normalizeDriverRow({
      id: "drv_1",
      blocked: false,
      rating: "4.9",
      pin_updated_at: "1760000000000",
      latest_latitude: "6.9271",
      latest_longitude: "79.8612",
      latest_accuracy: "12",
      latest_location_at: "1760000005000",
      created_at: "1750000000000",
      updated_at: "1760000005000",
    });
    assert.strictEqual(drv.blocked, 0);
    assert.strictEqual(drv.rating, 4.9);
    assert.strictEqual(drv.latest_location_at, 1760000005000);
    assert.strictEqual(normalizeDriverRow({ id: "drv_2", blocked: true }).blocked, 1);

    assert.strictEqual(
      normalizeAdminRow({ id: "a", created_at: "100", updated_at: "200" }).created_at,
      100
    );
    assert.strictEqual(
      normalizeChallengeRow({ id: "c", attempts: "2", expires_at: "500", used_at: null }).expires_at,
      500
    );
    assert.strictEqual(
      normalizeRequestRow({ id: "r", customer_latitude: "6.9", created_at: "123" }).customer_latitude,
      6.9
    );
    assert.equal(formatAppId(126), "ATG-000126");
  });

  it("5. PostgreSQL adapter contract: indexed ID/NIC lookup, sequence ATG ID, GPS/nearby, and atomic delete transaction", async () => {
    let failOnDriverDelete = false;
    let driverApprovalState = "approved";
    let driverExistsInDb = true;
    const sampleRow = {
      id: "drv_pg1",
      app_id: "ATG-000126",
      first_name: "Kamal",
      name: "Kamal Silva",
      service_name: "Kamal Tuk Service",
      phone: "0771112233",
      whatsapp: "0771112233",
      nic: "199212345678",
      password_hash: "s:h",
      pin_hash: null,
      pin_updated_at: null,
      vehicle_type: "Tuk / Three-Wheeler",
      reg_no: "WP KG-1234",
      model: "Bajaj RE",
      colour: "Green",
      area: "Bambalapitiya, Colombo",
      province: "Western Province",
      district: "Colombo District",
      ds_division: "Thimbirigasyaya",
      town: "Bambalapitiya",
      rating: 4.8,
      photo_url: "assets/driver-nimal.jpg",
      approval_status: "approved",
      availability_status: "available",
      blocked: false,
      block_reason: "",
      blocked_date: "",
      payment_status: "paid",
      due_date: "25 December 2026",
      latest_latitude: 6.891,
      latest_longitude: 79.856,
      latest_accuracy: 10,
      latest_location_at: String(Date.now()),
      created_at: "1760000000000",
      updated_at: "1760000000000",
    };

    const mockPool = createMockPgPool(async (sql, params) => {
      if (sql.includes("nextval('driver_app_id_seq')")) {
        return { rows: [{ next_val: "126" }], rowCount: 1 };
      }
      if (sql.startsWith("INSERT INTO drivers")) {
        return { rows: [{ ...sampleRow, approval_status: "pending", availability_status: "offline" }], rowCount: 1 };
      }
      if (sql.includes("WHERE nic_norm = $1 OR app_id_norm = $1")) {
        return params[0] === "199212345678" ? { rows: [sampleRow], rowCount: 1 } : { rows: [], rowCount: 0 };
      }
      if (sql.includes("WHERE approval_status = 'approved'") && sql.includes("latest_location_at >= $1")) {
        return { rows: [sampleRow], rowCount: 1 };
      }
      if (sql.includes("WHERE approval_status = 'approved'") && sql.includes("availability_status = 'offline'")) {
        return { rows: [{ ...sampleRow, availability_status: "offline", latest_latitude: null, latest_longitude: null, latest_location_at: null }], rowCount: 1 };
      }
      if (sql.startsWith("SELECT id, approval_status FROM drivers WHERE id = $1 FOR UPDATE")) {
        if (!driverExistsInDb) return { rows: [], rowCount: 0 };
        return { rows: [{ id: params[0], approval_status: driverApprovalState }], rowCount: 1 };
      }
      if (failOnDriverDelete && sql.startsWith("DELETE FROM drivers")) {
        throw new Error("Simulated PG constraint error");
      }
      return { rows: [], rowCount: 1 };
    });

    const pgStore = createPostgresStore({ pool: mockPool });

    const found = await pgStore.findUniqueDriverByIdOrNic("1992 1234 5678");
    assert.equal(found.ambiguous, false);
    assert.equal(found.driver.id, "drv_pg1");
    assert.strictEqual(found.driver.blocked, 0);

    const freshRows = await pgStore.findFreshEligibleDrivers(Date.now() - 60000);
    assert.equal(freshRows.length, 1);
    assert.equal(freshRows[0].province, "Western Province");

    const offlineRows = await pgStore.findApprovedOfflineDrivers();
    assert.equal(offlineRows.length, 1);
    assert.equal(offlineRows[0].availability_status, "offline");
    assert.strictEqual(offlineRows[0].blocked, 0);

    const reg = await pgStore.createPendingDriver({
      driverId: "drv_pg1",
      firstName: "Kamal",
      fullName: "Kamal Silva",
      serviceName: "Kamal Tuk Service",
      phone: "0771112233",
      whatsapp: "0771112233",
      nic: "199212345678",
      passwordHash: "s:h",
      vehicleType: "Tuk / Three-Wheeler",
      regNo: "WP KG-1234",
      vehicleModel: "Bajaj RE",
      vehicleColour: "Green",
      areaDisplay: "Bambalapitiya, Colombo",
      province: "Western Province",
      district: "Colombo District",
      dsDivision: "Thimbirigasyaya",
      town: "Bambalapitiya",
      photoUrl: "assets/driver-nimal.jpg",
      now: Date.now(),
    });
    assert.equal(reg.app_id, "ATG-000126");

    // Atomic delete: missing driver fails 404, rolls back, deletes zero child rows
    driverExistsInDb = false;
    mockPool.calls.length = 0;
    await assert.rejects(
      () => pgStore.permanentlyDeleteDriver("drv_missing", "approved"),
      (err) => err && err.statusCode === 404 && /Driver not found/.test(err.message)
    );
    assert.ok(mockPool.calls.some((c) => c.sql === "ROLLBACK"));
    assert.equal(
      mockPool.calls.filter((c) => c.sql.startsWith("DELETE FROM")).length,
      0,
      "Missing driver must never delete child rows"
    );

    // Atomic delete: mismatched status fails 409, rolls back, deletes zero child rows
    driverExistsInDb = true;
    driverApprovalState = "pending";
    mockPool.calls.length = 0;
    await assert.rejects(
      () => pgStore.permanentlyDeleteDriver("drv_pg1", "approved"),
      (err) => err && err.statusCode === 409 && /Only approved drivers/.test(err.message)
    );
    assert.ok(mockPool.calls.some((c) => c.sql === "ROLLBACK"));
    assert.equal(
      mockPool.calls.filter((c) => c.sql.startsWith("DELETE FROM")).length,
      0,
      "Status mismatch must never delete child rows"
    );

    // Atomic delete: parent error rolls back
    driverApprovalState = "approved";
    failOnDriverDelete = true;
    mockPool.calls.length = 0;
    await assert.rejects(
      () => pgStore.permanentlyDeleteDriver("drv_pg1", "approved"),
      /Simulated PG constraint error/
    );
    assert.ok(mockPool.calls.some((c) => c.sql === "ROLLBACK"));

    // Atomic delete: matching status checks SELECT FOR UPDATE first, then deletes children & driver in order
    failOnDriverDelete = false;
    mockPool.calls.length = 0;
    await pgStore.permanentlyDeleteDriver("drv_pg1", "approved");
    const txSql = mockPool.calls.map((c) => c.sql);
    const selectIdx = txSql.findIndex((s) => s.includes("SELECT id, approval_status FROM drivers WHERE id = $1 FOR UPDATE"));
    const chalIdx = txSql.findIndex((s) => s.startsWith("DELETE FROM driver_pin_challenges"));
    const reqIdx = txSql.findIndex((s) => s.startsWith("DELETE FROM driver_requests"));
    const locIdx = txSql.findIndex((s) => s.startsWith("DELETE FROM driver_locations"));
    const drvIdx = txSql.findIndex((s) => s.startsWith("DELETE FROM drivers"));
    assert.ok(selectIdx !== -1 && selectIdx < chalIdx && chalIdx < reqIdx && reqIdx < locIdx && locIdx < drvIdx);
    assert.ok(txSql.includes("COMMIT"));

    // End-to-end HTTP nearby check via createApp({ pgPool, config: DB_DRIVER=postgres })
    const app = createApp({
      pgPool: mockPool,
      config: { ...baseConfig, DB_DRIVER: "postgres", TOKEN_SECRET: "unit-secret" },
    });
    const srv = http.createServer(app);
    await new Promise((r) => srv.listen(0, "127.0.0.1", r));
    const nearbyRes = await fetch(
      `http://127.0.0.1:${srv.address().port}/api/drivers/nearby?lat=6.891&lng=79.856&radius=5000`
    ).then((r) => r.json());
    assert.equal(nearbyRes.drivers.length, 1);
    assert.equal(nearbyRes.drivers[0].id, "drv_pg1");
    assert.equal(nearbyRes.drivers[0].distanceMeters, 0);
    await new Promise((r) => srv.close(r));
  });

  it("6. Migration CLI enforces explicit args, requires --confirm only for write mode, and allows --verify-only without --confirm", async () => {
    const parsed = parseCliArgs(
      ["--sqlite", "C:\\tmp\\src.sqlite", "--database-url", "postgres://localhost/db", "--verify-only", "--skip-locations"],
      {}
    );
    assert.equal(parsed.verifyOnly, true);
    assert.equal(parsed.includeLocations, false);
    assert.equal(parsed.confirm, false);

    await assert.rejects(() => runCli([], {}), /Missing explicit SQLite path/);
    await assert.rejects(
      () => runCli(["--sqlite", "a.sqlite"], {}),
      /Missing explicit PostgreSQL URL/
    );

    // Write mode without --confirm fails BEFORE attempting PG connection or opening SQLite
    let poolCalled = false;
    await assert.rejects(
      () =>
        runCli(
          ["--sqlite", "nonexistent.sqlite", "--database-url", "postgres://localhost/db"],
          {},
          {
            createPool() {
              poolCalled = true;
              throw new Error("Should not connect");
            },
          }
        ),
      /Write mode requires explicit --confirm flag/
    );
    assert.equal(poolCalled, false);

    // Verify-only does NOT require --confirm and executes zero writes
    const tmpSqlite = path.join(os.tmpdir(), `atoz-phase1-verify-${Date.now()}.sqlite`);
    const prevSeed = process.env.ATOZ_SEED_DEMO;
    process.env.ATOZ_SEED_DEMO = "1";
    const tmpDb = openDatabase(tmpSqlite);
    if (prevSeed === undefined) delete process.env.ATOZ_SEED_DEMO;
    else process.env.ATOZ_SEED_DEMO = prevSeed;

    // Seed a PIN challenge using a real seeded driver ID
    const firstSeededDriver = tmpDb.prepare("SELECT id FROM drivers LIMIT 1").get();
    const now = Date.now();
    tmpDb
      .prepare(
        `INSERT INTO driver_pin_challenges (id, driver_id, code_hash, purpose, attempts, expires_at, used_at, created_at)
         VALUES ('chl_1', ?, 'secret-otp-salt:secret-otp-hash', 'setup', 1, ?, NULL, ?)`
      )
      .run(firstSeededDriver.id, now + 60000, now);
    const snapshot = readSqliteSnapshot(tmpDb);
    tmpDb.close();

    const pgClient = buildStatefulMockPgClient({
      admins: snapshot.admins.map((a) => ({
        ...toExpectedPgAdminRow(a),
        created_at: String(a.created_at),
        updated_at: String(a.updated_at),
      })),
      drivers: snapshot.drivers.map((d) => ({
        ...toExpectedPgDriverRow(d),
        pin_updated_at: d.pin_updated_at == null ? null : String(d.pin_updated_at),
        latest_location_at: d.latest_location_at == null ? null : String(d.latest_location_at),
        created_at: String(d.created_at),
        updated_at: String(d.updated_at),
      })),
      driver_requests: snapshot.driverRequests.map((r) => ({
        ...toExpectedPgRequestRow(r),
        created_at: String(r.created_at),
        updated_at: String(r.updated_at),
      })),
      driver_pin_challenges: snapshot.driverPinChallenges.map((c) => ({
        ...toExpectedPgChallengeRow(c),
        expires_at: String(c.expires_at),
        used_at: c.used_at == null ? null : String(c.used_at),
        created_at: String(c.created_at),
      })),
      driver_locations: snapshot.driverLocations.map((l) => ({
        ...toExpectedPgLocationRow(l),
        id: String(l.id),
        recorded_at: String(l.recorded_at),
      })),
    });

    try {
      const verifyReport = await runCli(
        ["--sqlite", tmpSqlite, "--database-url", "postgres://localhost/db", "--verify-only"],
        {},
        {
          createPool: () => ({
            async connect() {
              return pgClient;
            },
            async end() {},
          }),
        }
      );
      assert.equal(verifyReport.mode, "verify-only");
      assert.equal(verifyReport.ok, true);
      assert.equal(verifyReport.mismatches.length, 0);
      assert.equal(
        pgClient.queries.some((q) => /^(INSERT|UPDATE|DELETE|BEGIN|COMMIT)/i.test(q.sql)),
        false,
        "--verify-only must never write or mutate"
      );

      // Write mode WITH --confirm succeeds and commits on clean target
      const freshPg = buildStatefulMockPgClient();
      const writeReport = await runCli(
        ["--sqlite", tmpSqlite, "--database-url", "postgres://localhost/db", "--confirm"],
        {},
        {
          createPool: () => ({
            async connect() {
              return freshPg;
            },
            async end() {},
          }),
        }
      );
      assert.equal(writeReport.mode, "migrate-and-verify");
      assert.equal(writeReport.ok, true);
      assert.equal(writeReport.nextAppSeq, 126);
      assert.ok(freshPg.queries.some((q) => q.sql === "COMMIT"));

      // Write mode WITH --confirm rolls back when existing PG row conflicts
      const conflictPg = buildStatefulMockPgClient({
        admins: [{ ...pgClient.state.admins[0], email: "other@example.com" }],
      });
      const conflictReport = await runCli(
        ["--sqlite", tmpSqlite, "--database-url", "postgres://localhost/db", "--confirm"],
        {},
        {
          createPool: () => ({
            async connect() {
              return conflictPg;
            },
            async end() {},
          }),
        }
      );
      process.exitCode = 0;
      assert.equal(conflictReport.ok, false);
      assert.ok(conflictReport.conflicts.some((c) => c.table === "admins" && c.field === "email"));
      assert.ok(conflictPg.queries.some((q) => q.sql === "ROLLBACK"));
      assert.equal(conflictPg.queries.some((q) => q.sql === "COMMIT"), false);
      assert.equal(conflictPg.state.admins[0].email, "other@example.com");
    } finally {
      process.exitCode = 0;
      try {
        fs.unlinkSync(tmpSqlite);
      } catch {
        // ignore cleanup
      }
    }
  });

  it("7. Migration is idempotent on identical rows, rejects conflicts without overwriting, checks all 5 tables row-by-row, and sets MAX+1 sequence", async () => {
    const prevSeed = process.env.ATOZ_SEED_DEMO;
    process.env.ATOZ_SEED_DEMO = "1";
    const memDb = openDatabase(":memory:");
    if (prevSeed === undefined) delete process.env.ATOZ_SEED_DEMO;
    else process.env.ATOZ_SEED_DEMO = prevSeed;

    const now = Date.now();
    // Insert a higher ATG ID (ATG-000512) and a challenge row
    memDb
      .prepare(
        `INSERT INTO drivers (
          id, app_id, first_name, name, service_name, phone, whatsapp, nic, password_hash,
          pin_hash, pin_updated_at, vehicle_type, reg_no, model, colour, area,
          province, district, ds_division, town, rating, photo_url,
          approval_status, availability_status, blocked, block_reason, blocked_date,
          payment_status, due_date, latest_latitude, latest_longitude, latest_accuracy,
          latest_location_at, created_at, updated_at
        ) VALUES (
          'drv_seq512', 'ATG-000512', 'Ruwan', 'Ruwan Perera', 'Ruwan Tuk', '0779998877', '0779998877',
          '199012345678', 'salt_pw:hash_pw_secret_value', 'salt_pin:hash_pin_secret_value', ?,
          'Tuk', 'WP XX-9999', 'Bajaj', 'Red', 'Kandy', 'Central Province', 'Kandy District', 'Kandy Four Gravets', 'Kandy',
          4.8, 'assets/driver-nimal.jpg', 'approved', 'offline', 0, '', '', 'paid', '25 December 2026',
          NULL, NULL, NULL, NULL, ?, ?
        )`
      )
      .run(now, now, now);
    memDb
      .prepare(
        `INSERT INTO driver_pin_challenges (id, driver_id, code_hash, purpose, attempts, expires_at, used_at, created_at)
         VALUES ('chl_otp1', 'drv_seq512', 'otp_salt:otp_hash_secret_value', 'setup', 2, ?, NULL, ?)`
      )
      .run(now + 60000, now);
    memDb
      .prepare(
        `INSERT INTO driver_requests (id, driver_id, customer_latitude, customer_longitude, status, created_at, updated_at)
         VALUES ('req_pg_test', 'drv_seq512', 7.2906, 80.6337, 'pending', ?, ?)`
      )
      .run(now, now);
    memDb
      .prepare(
        `INSERT INTO driver_locations (driver_id, latitude, longitude, accuracy, recorded_at)
         VALUES ('drv_seq512', 7.2906, 80.6337, 8, ?)`
      )
      .run(now);

    const snapshot = readSqliteSnapshot(memDb);
    assert.equal(snapshot.drivers.length, 7);
    assert.equal(snapshot.maxAppNum, 512);
    assert.equal(TABLE_COLUMN_SPECS.drivers.length, 39);

    const pgClient = buildStatefulMockPgClient();

    // A. Initial migration -> populates all 5 tables and sets driver_app_id_seq next value to 513 (MAX + 1)
    const firstRun = await copySnapshotToPostgres(pgClient, snapshot, { includeLocations: true });
    assert.equal(firstRun.drivers, 7);
    assert.equal(firstRun.admins, 1);
    assert.equal(firstRun.driver_requests, snapshot.driverRequests.length);
    assert.equal(firstRun.driver_pin_challenges, 1);
    assert.equal(firstRun.driver_locations, snapshot.driverLocations.length);
    assert.equal(firstRun.conflicts.length, 0);
    assert.equal(firstRun.nextAppSeq, 513);
    assert.equal(pgClient.state.appIdSeq, 513);

    const okVerify = await verifySqliteVsPostgres(pgClient, snapshot, { includeLocations: true });
    assert.equal(okVerify.ok, true);
    assert.deepEqual(okVerify.counts.postgres, okVerify.counts.sqlite);

    // B. Safe re-run on identical existing PG rows -> accepted as alreadyMigrated, zero conflicts
    const rerun = await copySnapshotToPostgres(pgClient, snapshot, { includeLocations: true });
    assert.equal(rerun.drivers, 0);
    assert.equal(rerun.alreadyMigrated.drivers, 7);
    assert.equal(rerun.alreadyMigrated.admins, 1);
    assert.equal(rerun.alreadyMigrated.driver_locations, snapshot.driverLocations.length);
    assert.equal(rerun.conflicts.length, 0);

    // C. Extra row in PG (SQLite has 5 locations, PG has 6) -> exact count & extra_in_postgres fail verification
    pgClient.state.driver_locations.push({
      id: "999",
      driver_id: "drv_seq512",
      latitude: 6.9,
      longitude: 79.8,
      accuracy: 5,
      recorded_at: String(now),
    });
    const extraLocReport = await verifySqliteVsPostgres(pgClient, snapshot, { includeLocations: true });
    assert.equal(extraLocReport.ok, false);
    assert.ok(extraLocReport.mismatches.some((m) => m.table === "driver_locations" && m.id === "999" && m.reason === "extra_in_postgres"));
    assert.ok(extraLocReport.mismatches.some((m) => m.table === "driver_locations" && m.reason.includes("exact_count_mismatch")));
    pgClient.state.driver_locations.pop();

    // D. Missing row in PG -> missing_in_postgres detected
    const removedReq = pgClient.state.driver_requests.pop();
    const missingReport = await verifySqliteVsPostgres(pgClient, snapshot, { includeLocations: true });
    assert.equal(missingReport.ok, false);
    assert.ok(
      missingReport.mismatches.some(
        (m) => m.table === "driver_requests" && m.id === removedReq.id && m.reason === "missing_in_postgres"
      )
    );
    pgClient.state.driver_requests.push(removedReq);

    // E. Field mismatch including secret hashes (password_hash / pin_hash / code_hash) & conflict detection without overwrite
    const targetDriver = pgClient.state.drivers.find((d) => d.id === "drv_seq512");
    const originalPinHash = targetDriver.pin_hash;
    targetDriver.pin_hash = "tampered_pg_pin_hash_do_not_leak";
    targetDriver.town = "Peradeniya";
    pgClient.state.admins[0].password_hash = "tampered_pg_admin_hash_do_not_leak";
    pgClient.state.driver_pin_challenges[0].code_hash = "tampered_pg_otp_hash_do_not_leak";
    pgClient.state.driver_locations[0].latitude = 7.123456;

    const conflictCopy = await copySnapshotToPostgres(pgClient, snapshot, { includeLocations: true });
    assert.ok(conflictCopy.conflicts.some((c) => c.table === "drivers" && c.id === "drv_seq512" && c.field === "pin_hash"));
    assert.ok(conflictCopy.conflicts.some((c) => c.table === "drivers" && c.id === "drv_seq512" && c.field === "town"));
    assert.ok(conflictCopy.conflicts.some((c) => c.table === "admins" && c.field === "password_hash"));
    assert.ok(conflictCopy.conflicts.some((c) => c.table === "driver_pin_challenges" && c.field === "code_hash"));
    assert.ok(conflictCopy.conflicts.some((c) => c.table === "driver_locations" && c.field === "latitude"));
    // Existing PG rows were NOT overwritten
    assert.equal(targetDriver.pin_hash, "tampered_pg_pin_hash_do_not_leak");
    assert.equal(targetDriver.town, "Peradeniya");

    const mismatchReport = await verifySqliteVsPostgres(pgClient, snapshot, { includeLocations: true });
    assert.equal(mismatchReport.ok, false);
    const serialized = JSON.stringify(mismatchReport) + JSON.stringify(conflictCopy.conflicts);
    assert.equal(serialized.includes(originalPinHash), false, "Secret pin_hash must never be printed");
    assert.equal(serialized.includes("hash_pw_secret_value"), false, "Secret password_hash must never be printed");
    assert.equal(serialized.includes("otp_hash_secret_value"), false, "Secret code_hash must never be printed");
    assert.equal(serialized.includes("tampered_pg_"), false, "Tampered hash values must never be printed");

    memDb.close();
  });

  it("8. Pool SSL & lifecycle fix prevents ECONNRESET on Render/remote PostgreSQL URLs", async () => {
    const ConnectionParameters = require("pg/lib/connection-parameters");

    // A. Render external URL without PG_SSL automatically enables SSL no-verify and matches working Pool defaults (no premature timeout)
    const renderOpts = buildPgPoolOptions({
      DATABASE_URL: "postgres://u:p@dpg-abc123-a.oregon-postgres.render.com/atoz_tukgo_postgres",
      PG_POOL_MAX: 1,
      PG_SSL: "",
    });
    assert.deepEqual(renderOpts, {
      connectionString: "postgres://u:p@dpg-abc123-a.oregon-postgres.render.com/atoz_tukgo_postgres",
      max: 1,
      ssl: { rejectUnauthorized: false },
    });
    assert.equal(renderOpts.connectionTimeoutMillis, undefined);
    assert.equal(renderOpts.keepAlive, undefined);
    assert.deepEqual(new ConnectionParameters(renderOpts).ssl, { rejectUnauthorized: false });

    // B. ?sslmode=require is respected without pg-connection-string wiping rejectUnauthorized: false back to {}
    const sslModeOpts = buildPgPoolOptions({
      DATABASE_URL: "postgres://u:p@db.example.com/atoz_tukgo_postgres?sslmode=require",
      PG_SSL: "",
    });
    assert.deepEqual(sslModeOpts.ssl, { rejectUnauthorized: false });
    assert.deepEqual(new ConnectionParameters(sslModeOpts).ssl, { rejectUnauthorized: false });

    // C. Explicit sslmode=disable or PG_SSL=disable disables SSL
    assert.equal(
      buildPgPoolOptions({ DATABASE_URL: "postgres://u:p@dpg-1.render.com/db?sslmode=disable", PG_SSL: "" }).ssl,
      false
    );
    assert.equal(
      buildPgPoolOptions({ DATABASE_URL: "postgres://u:p@dpg-1.render.com/db", PG_SSL: "disable" }).ssl,
      false
    );

    // D. runCli uses max=1, attaches error listener, and retries once with no-verify if unknown remote host resets plaintext TCP (ECONNRESET)
    const tmpSqlite = path.join(os.tmpdir(), `atoz-phase1-econnreset-${Date.now()}.sqlite`);
    const tmpDb = openDatabase(tmpSqlite);
    const snapshot = readSqliteSnapshot(tmpDb);
    tmpDb.close();

    const poolConfigs = [];
    const poolEnded = [];
    let errorListenerAttached = false;
    const okClient = buildStatefulMockPgClient({
      admins: snapshot.admins.map((a) => ({
        ...toExpectedPgAdminRow(a),
        created_at: String(a.created_at),
        updated_at: String(a.updated_at),
      })),
    });

    try {
      const report = await runCli(
        ["--sqlite", tmpSqlite, "--database-url", "postgres://u:p@custom-pg.example.internal/db", "--verify-only"],
        {},
        {
          createPool(cfg) {
            poolConfigs.push(cfg);
            const idx = poolConfigs.length;
            return {
              on(evt) {
                if (evt === "error") errorListenerAttached = true;
              },
              async connect() {
                if (idx === 1) {
                  const err = new Error("read ECONNRESET");
                  err.code = "ECONNRESET";
                  throw err;
                }
                return okClient;
              },
              async end() {
                poolEnded.push(idx);
              },
            };
          },
        }
      );

      assert.equal(report.ok, true);
      assert.equal(errorListenerAttached, true);
      assert.equal(poolConfigs.length, 2);
      assert.equal(poolConfigs[0].PG_POOL_MAX, 1);
      assert.equal(poolConfigs[0].PG_SSL, "");
      assert.equal(poolConfigs[1].PG_POOL_MAX, 1);
      assert.equal(poolConfigs[1].PG_SSL, "no-verify");
      assert.deepEqual(poolEnded, [1, 2]);
    } finally {
      try {
        fs.unlinkSync(tmpSqlite);
      } catch {
        // ignore cleanup
      }
    }
  });
});
