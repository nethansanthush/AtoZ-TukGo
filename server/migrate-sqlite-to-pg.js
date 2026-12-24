"use strict";

/**
 * AtoZ TukGo — Safe SQLite -> PostgreSQL Migration & Verification Utility (Phase 1)
 *
 * SAFETY GUARANTEES:
 * - Never opens SQLite in write mode (uses readOnly: true).
 * - Requires explicit --sqlite <path> (or ATOZ_MIGRATE_SQLITE) AND
 *   --database-url <url> (or ATOZ_MIGRATE_DATABASE_URL / DATABASE_URL).
 * - Write/migration mode REQUIRES explicit --confirm before connecting to PostgreSQL.
 * - --verify-only NEVER writes to PostgreSQL and does NOT require --confirm.
 * - Never overwrites or deletes existing PostgreSQL data automatically.
 * - Detects conflicting existing rows and verifies all 5 tables row-by-row & field-by-field.
 * - Never prints password hashes, PIN hashes, or OTP hashes in mismatch/console output.
 */

const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { normalizeIdOrNic, normalizePhone } = require("./auth");
const {
  PG_SCHEMA_PATH,
  normalizeVehicleReg,
  buildPgPoolOptions,
  createPostgresPool,
} = require("./repos/postgres");

const TABLE_COLUMN_SPECS = {
  admins: [
    { field: "id", type: "string" },
    { field: "email", type: "string" },
    { field: "password_hash", type: "string" },
    { field: "created_at", type: "bigint" },
    { field: "updated_at", type: "bigint" },
  ],
  drivers: [
    { field: "id", type: "string" },
    { field: "app_id", type: "string" },
    { field: "app_id_norm", type: "string" },
    { field: "first_name", type: "string" },
    { field: "name", type: "string" },
    { field: "service_name", type: "string" },
    { field: "phone", type: "string" },
    { field: "phone_norm", type: "string" },
    { field: "whatsapp", type: "nullable_string" },
    { field: "nic", type: "nullable_string" },
    { field: "nic_norm", type: "nullable_string" },
    { field: "password_hash", type: "string" },
    { field: "pin_hash", type: "nullable_string" },
    { field: "pin_updated_at", type: "nullable_bigint" },
    { field: "vehicle_type", type: "string" },
    { field: "reg_no", type: "string" },
    { field: "reg_no_norm", type: "string" },
    { field: "model", type: "string" },
    { field: "colour", type: "string" },
    { field: "area", type: "string" },
    { field: "province", type: "nullable_string" },
    { field: "district", type: "nullable_string" },
    { field: "ds_division", type: "nullable_string" },
    { field: "town", type: "nullable_string" },
    { field: "rating", type: "float" },
    { field: "photo_url", type: "string" },
    { field: "approval_status", type: "string" },
    { field: "availability_status", type: "string" },
    { field: "blocked", type: "bool" },
    { field: "block_reason", type: "string" },
    { field: "blocked_date", type: "string" },
    { field: "payment_status", type: "string" },
    { field: "due_date", type: "string" },
    { field: "latest_latitude", type: "nullable_float" },
    { field: "latest_longitude", type: "nullable_float" },
    { field: "latest_accuracy", type: "nullable_float" },
    { field: "latest_location_at", type: "nullable_bigint" },
    { field: "created_at", type: "bigint" },
    { field: "updated_at", type: "bigint" },
  ],
  driver_requests: [
    { field: "id", type: "string" },
    { field: "driver_id", type: "string" },
    { field: "customer_latitude", type: "nullable_float" },
    { field: "customer_longitude", type: "nullable_float" },
    { field: "status", type: "string" },
    { field: "created_at", type: "bigint" },
    { field: "updated_at", type: "bigint" },
  ],
  driver_pin_challenges: [
    { field: "id", type: "string" },
    { field: "driver_id", type: "string" },
    { field: "code_hash", type: "string" },
    { field: "purpose", type: "string" },
    { field: "attempts", type: "int" },
    { field: "expires_at", type: "bigint" },
    { field: "used_at", type: "nullable_bigint" },
    { field: "created_at", type: "bigint" },
  ],
  driver_locations: [
    { field: "id", type: "bigint" },
    { field: "driver_id", type: "string" },
    { field: "latitude", type: "float" },
    { field: "longitude", type: "float" },
    { field: "accuracy", type: "nullable_float" },
    { field: "recorded_at", type: "bigint" },
  ],
};

function fieldValuesEqual(expectedVal, actualVal, type) {
  const eNull = expectedVal === null || expectedVal === undefined;
  const aNull = actualVal === null || actualVal === undefined;

  switch (type) {
    case "string":
      if (eNull || aNull) return false;
      return String(expectedVal) === String(actualVal);
    case "nullable_string":
      if (eNull && aNull) return true;
      if (eNull || aNull) return false;
      return String(expectedVal) === String(actualVal);
    case "bigint":
      if (eNull || aNull) return false;
      try {
        return BigInt(String(expectedVal)) === BigInt(String(actualVal));
      } catch {
        return false;
      }
    case "nullable_bigint":
      if (eNull && aNull) return true;
      if (eNull || aNull) return false;
      try {
        return BigInt(String(expectedVal)) === BigInt(String(actualVal));
      } catch {
        return false;
      }
    case "int":
      if (eNull || aNull) return false;
      return Number(expectedVal) === Number(actualVal);
    case "float":
      if (eNull || aNull) return false;
      return Math.abs(Number(expectedVal) - Number(actualVal)) < 1e-9;
    case "nullable_float":
      if (eNull && aNull) return true;
      if (eNull || aNull) return false;
      return Math.abs(Number(expectedVal) - Number(actualVal)) < 1e-9;
    case "bool":
      if (eNull || aNull) return false;
      return Boolean(expectedVal) === Boolean(actualVal);
    default:
      return expectedVal === actualVal;
  }
}

function toExpectedPgAdminRow(a) {
  return {
    id: a.id,
    email: a.email,
    password_hash: a.password_hash,
    created_at: a.created_at,
    updated_at: a.updated_at,
  };
}

function toExpectedPgDriverRow(d) {
  return {
    id: d.id,
    app_id: d.app_id,
    app_id_norm: normalizeIdOrNic(d.app_id),
    first_name: d.first_name,
    name: d.name,
    service_name: d.service_name,
    phone: d.phone,
    phone_norm: normalizePhone(d.phone),
    whatsapp: d.whatsapp ?? null,
    nic: d.nic ?? null,
    nic_norm: d.nic ? normalizeIdOrNic(d.nic) : null,
    password_hash: d.password_hash,
    pin_hash: d.pin_hash ?? null,
    pin_updated_at: d.pin_updated_at ?? null,
    vehicle_type: d.vehicle_type,
    reg_no: d.reg_no,
    reg_no_norm: normalizeVehicleReg(d.reg_no),
    model: d.model,
    colour: d.colour,
    area: d.area,
    province: d.province ?? null,
    district: d.district ?? null,
    ds_division: d.ds_division ?? null,
    town: d.town ?? null,
    rating: d.rating,
    photo_url: d.photo_url,
    approval_status: d.approval_status,
    availability_status: d.availability_status,
    blocked: Boolean(d.blocked),
    block_reason: d.block_reason || "",
    blocked_date: d.blocked_date || "",
    payment_status: d.payment_status,
    due_date: d.due_date || "",
    latest_latitude: d.latest_latitude ?? null,
    latest_longitude: d.latest_longitude ?? null,
    latest_accuracy: d.latest_accuracy ?? null,
    latest_location_at: d.latest_location_at ?? null,
    created_at: d.created_at,
    updated_at: d.updated_at,
  };
}

function toExpectedPgRequestRow(r) {
  return {
    id: r.id,
    driver_id: r.driver_id,
    customer_latitude: r.customer_latitude ?? null,
    customer_longitude: r.customer_longitude ?? null,
    status: r.status,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

function toExpectedPgChallengeRow(c) {
  return {
    id: c.id,
    driver_id: c.driver_id,
    code_hash: c.code_hash,
    purpose: c.purpose,
    attempts: c.attempts,
    expires_at: c.expires_at,
    used_at: c.used_at ?? null,
    created_at: c.created_at,
  };
}

function toExpectedPgLocationRow(l) {
  return {
    id: l.id,
    driver_id: l.driver_id,
    latitude: l.latitude,
    longitude: l.longitude,
    accuracy: l.accuracy ?? null,
    recorded_at: l.recorded_at,
  };
}

function compareRowFields(table, expectedRow, actualRow, mismatchReason = "field_mismatch") {
  const specs = TABLE_COLUMN_SPECS[table];
  const diffs = [];
  for (const { field, type } of specs) {
    if (!fieldValuesEqual(expectedRow[field], actualRow[field], type)) {
      diffs.push({
        table,
        id: String(expectedRow.id),
        field,
        reason: mismatchReason,
      });
    }
  }
  return diffs;
}

function parseCliArgs(argv = process.argv.slice(2), env = process.env) {
  let sqlitePath = env.ATOZ_MIGRATE_SQLITE || "";
  let databaseUrl = env.ATOZ_MIGRATE_DATABASE_URL || env.DATABASE_URL || "";
  let pgSsl = env.PG_SSL || "";
  let verifyOnly = false;
  let includeLocations = true;
  let confirm = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--sqlite" && argv[i + 1]) {
      sqlitePath = argv[++i];
    } else if (arg === "--database-url" && argv[i + 1]) {
      databaseUrl = argv[++i];
    } else if (arg === "--pg-ssl" && argv[i + 1]) {
      pgSsl = argv[++i];
    } else if (arg === "--verify-only") {
      verifyOnly = true;
    } else if (arg === "--skip-locations") {
      includeLocations = false;
    } else if (arg === "--confirm") {
      confirm = true;
    }
  }

  return {
    sqlitePath: String(sqlitePath || "").trim(),
    databaseUrl: String(databaseUrl || "").trim(),
    pgSsl: String(pgSsl || "").trim(),
    verifyOnly,
    includeLocations,
    confirm,
  };
}

function readSqliteSnapshot(sqliteDb) {
  const admins = sqliteDb.prepare("SELECT * FROM admins ORDER BY id").all();
  const drivers = sqliteDb.prepare("SELECT * FROM drivers ORDER BY created_at ASC, id ASC").all();
  const driverRequests = sqliteDb
    .prepare("SELECT * FROM driver_requests ORDER BY created_at ASC, id ASC")
    .all();
  const driverPinChallenges = sqliteDb
    .prepare("SELECT * FROM driver_pin_challenges ORDER BY created_at ASC, id ASC")
    .all();
  const driverLocations = sqliteDb
    .prepare("SELECT * FROM driver_locations ORDER BY id ASC")
    .all();

  let maxAppNum = 125;
  for (const d of drivers) {
    const m = /^ATG-(\d+)$/i.exec(String(d.app_id || "").trim());
    if (m) {
      const n = Number.parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxAppNum) maxAppNum = n;
    }
  }

  return {
    admins,
    drivers,
    driverRequests,
    driverPinChallenges,
    driverLocations,
    maxAppNum,
  };
}

async function inspectConflictOnExistingRow(client, table, expectedRow, conflicts) {
  const cols = TABLE_COLUMN_SPECS[table].map((c) => c.field).join(", ");
  const existingRes = await client.query(`SELECT ${cols} FROM ${table} WHERE id = $1 LIMIT 1`, [
    expectedRow.id,
  ]);
  const existingRow = existingRes.rows[0] || null;
  if (!existingRow) {
    conflicts.push({
      table,
      id: String(expectedRow.id),
      field: "*",
      reason: "conflict_unique_constraint",
    });
    return false;
  }
  const diffs = compareRowFields(
    table,
    expectedRow,
    existingRow,
    "conflict_existing_row_differs"
  );
  if (diffs.length > 0) {
    conflicts.push(...diffs);
    return false;
  }
  return true;
}

async function copySnapshotToPostgres(client, snapshot, { includeLocations = true } = {}) {
  const schemaSql = fs.readFileSync(PG_SCHEMA_PATH, "utf8");
  await client.query(schemaSql);

  const inserted = {
    admins: 0,
    drivers: 0,
    driver_requests: 0,
    driver_pin_challenges: 0,
    driver_locations: 0,
  };
  const alreadyMigrated = {
    admins: 0,
    drivers: 0,
    driver_requests: 0,
    driver_pin_challenges: 0,
    driver_locations: 0,
  };
  const conflicts = [];

  for (const rawAdmin of snapshot.admins) {
    const a = toExpectedPgAdminRow(rawAdmin);
    const res = await client.query(
      `INSERT INTO admins (id, email, password_hash, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (id) DO NOTHING`,
      [a.id, a.email, a.password_hash, a.created_at, a.updated_at]
    );
    if ((res.rowCount || 0) > 0) {
      inserted.admins += 1;
    } else if (await inspectConflictOnExistingRow(client, "admins", a, conflicts)) {
      alreadyMigrated.admins += 1;
    }
  }

  for (const rawDriver of snapshot.drivers) {
    const d = toExpectedPgDriverRow(rawDriver);
    const res = await client.query(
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
        $10, $11, $12, $13, $14,
        $15, $16, $17, $18, $19, $20,
        $21, $22, $23, $24, $25, $26,
        $27, $28, $29, $30, $31,
        $32, $33, $34, $35, $36,
        $37, $38, $39
      ) ON CONFLICT (id) DO NOTHING`,
      [
        d.id,
        d.app_id,
        d.app_id_norm,
        d.first_name,
        d.name,
        d.service_name,
        d.phone,
        d.phone_norm,
        d.whatsapp,
        d.nic,
        d.nic_norm,
        d.password_hash,
        d.pin_hash,
        d.pin_updated_at,
        d.vehicle_type,
        d.reg_no,
        d.reg_no_norm,
        d.model,
        d.colour,
        d.area,
        d.province,
        d.district,
        d.ds_division,
        d.town,
        d.rating,
        d.photo_url,
        d.approval_status,
        d.availability_status,
        d.blocked,
        d.block_reason,
        d.blocked_date,
        d.payment_status,
        d.due_date,
        d.latest_latitude,
        d.latest_longitude,
        d.latest_accuracy,
        d.latest_location_at,
        d.created_at,
        d.updated_at,
      ]
    );
    if ((res.rowCount || 0) > 0) {
      inserted.drivers += 1;
    } else if (await inspectConflictOnExistingRow(client, "drivers", d, conflicts)) {
      alreadyMigrated.drivers += 1;
    }
  }

  for (const rawReq of snapshot.driverRequests) {
    const r = toExpectedPgRequestRow(rawReq);
    const res = await client.query(
      `INSERT INTO driver_requests (id, driver_id, customer_latitude, customer_longitude, status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (id) DO NOTHING`,
      [
        r.id,
        r.driver_id,
        r.customer_latitude,
        r.customer_longitude,
        r.status,
        r.created_at,
        r.updated_at,
      ]
    );
    if ((res.rowCount || 0) > 0) {
      inserted.driver_requests += 1;
    } else if (await inspectConflictOnExistingRow(client, "driver_requests", r, conflicts)) {
      alreadyMigrated.driver_requests += 1;
    }
  }

  for (const rawChal of snapshot.driverPinChallenges) {
    const c = toExpectedPgChallengeRow(rawChal);
    const res = await client.query(
      `INSERT INTO driver_pin_challenges (id, driver_id, code_hash, purpose, attempts, expires_at, used_at, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (id) DO NOTHING`,
      [c.id, c.driver_id, c.code_hash, c.purpose, c.attempts, c.expires_at, c.used_at, c.created_at]
    );
    if ((res.rowCount || 0) > 0) {
      inserted.driver_pin_challenges += 1;
    } else if (await inspectConflictOnExistingRow(client, "driver_pin_challenges", c, conflicts)) {
      alreadyMigrated.driver_pin_challenges += 1;
    }
  }

  if (includeLocations) {
    for (const rawLoc of snapshot.driverLocations) {
      const l = toExpectedPgLocationRow(rawLoc);
      const res = await client.query(
        `INSERT INTO driver_locations (id, driver_id, latitude, longitude, accuracy, recorded_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (id) DO NOTHING`,
        [l.id, l.driver_id, l.latitude, l.longitude, l.accuracy, l.recorded_at]
      );
      if ((res.rowCount || 0) > 0) {
        inserted.driver_locations += 1;
      } else if (await inspectConflictOnExistingRow(client, "driver_locations", l, conflicts)) {
        alreadyMigrated.driver_locations += 1;
      }
    }
    await client.query(
      "SELECT setval(pg_get_serial_sequence('driver_locations', 'id'), GREATEST(1, COALESCE((SELECT MAX(id) FROM driver_locations), 1)), true)"
    );
  }

  // Position driver_app_id_seq so nextval('driver_app_id_seq') generates MAX + 1
  await client.query("SELECT setval('driver_app_id_seq', $1, true)", [snapshot.maxAppNum]);

  return {
    ...inserted,
    alreadyMigrated,
    conflicts,
    nextAppSeq: snapshot.maxAppNum + 1,
  };
}

async function verifyTableRows({ client, table, expectedRows, mismatches, counts }) {
  const cols = TABLE_COLUMN_SPECS[table].map((c) => c.field).join(", ");
  const pgRows = (await client.query(`SELECT ${cols} FROM ${table} ORDER BY id`)).rows || [];

  counts.postgres[table] = pgRows.length;

  const pgById = new Map();
  for (const row of pgRows) {
    pgById.set(String(row.id), row);
  }

  const expectedById = new Map();
  for (const exp of expectedRows) {
    const key = String(exp.id);
    expectedById.set(key, exp);
    const pgRow = pgById.get(key);
    if (!pgRow) {
      mismatches.push({
        table,
        id: key,
        field: "*",
        reason: "missing_in_postgres",
      });
      continue;
    }
    const diffs = compareRowFields(table, exp, pgRow, "field_mismatch");
    if (diffs.length > 0) {
      mismatches.push(...diffs);
    }
  }

  for (const pgRow of pgRows) {
    const key = String(pgRow.id);
    if (!expectedById.has(key)) {
      mismatches.push({
        table,
        id: key,
        field: "*",
        reason: "extra_in_postgres",
      });
    }
  }

  if (counts.postgres[table] !== counts.sqlite[table]) {
    mismatches.push({
      table,
      id: "*",
      field: "*",
      reason: `exact_count_mismatch (postgres=${counts.postgres[table]} vs sqlite=${counts.sqlite[table]})`,
    });
  }
}

async function verifySqliteVsPostgres(client, snapshot, { includeLocations = true } = {}) {
  const counts = {
    sqlite: {
      admins: snapshot.admins.length,
      drivers: snapshot.drivers.length,
      driver_requests: snapshot.driverRequests.length,
      driver_pin_challenges: snapshot.driverPinChallenges.length,
      driver_locations: snapshot.driverLocations.length,
    },
    postgres: {},
  };

  const mismatches = [];

  await verifyTableRows({
    client,
    table: "admins",
    expectedRows: snapshot.admins.map(toExpectedPgAdminRow),
    mismatches,
    counts,
  });

  await verifyTableRows({
    client,
    table: "drivers",
    expectedRows: snapshot.drivers.map(toExpectedPgDriverRow),
    mismatches,
    counts,
  });

  await verifyTableRows({
    client,
    table: "driver_requests",
    expectedRows: snapshot.driverRequests.map(toExpectedPgRequestRow),
    mismatches,
    counts,
  });

  await verifyTableRows({
    client,
    table: "driver_pin_challenges",
    expectedRows: snapshot.driverPinChallenges.map(toExpectedPgChallengeRow),
    mismatches,
    counts,
  });

  if (includeLocations) {
    await verifyTableRows({
      client,
      table: "driver_locations",
      expectedRows: snapshot.driverLocations.map(toExpectedPgLocationRow),
      mismatches,
      counts,
    });
  }

  return {
    ok: mismatches.length === 0,
    counts,
    mismatches,
  };
}

function isRemotePgHost(rawUrl) {
  try {
    const h = String(new URL(rawUrl).hostname || "").trim().toLowerCase();
    return Boolean(h && h !== "localhost" && h !== "127.0.0.1" && h !== "::1" && h !== "[::1]");
  } catch {
    return false;
  }
}

function isSslOrResetError(err) {
  const msg = String((err && err.message) || "").toLowerCase();
  const code = String((err && err.code) || "").toUpperCase();
  return (
    code === "ECONNRESET" ||
    msg.includes("econnreset") ||
    msg.includes("connection terminated unexpectedly") ||
    msg.includes("no pg_hba.conf entry") ||
    msg.includes("ssl")
  );
}

async function connectWithSafePool({ createPool, databaseUrl, pgSsl }) {
  const initialOpts = {
    DATABASE_URL: databaseUrl,
    PG_POOL_MAX: 1,
    PG_SSL: pgSsl,
  };
  let pool = createPool(initialOpts);
  if (pool && typeof pool.on === "function") {
    pool.on("error", () => {});
  }

  try {
    const client = await pool.connect();
    return { pool, client };
  } catch (err) {
    if (pool && typeof pool.end === "function") {
      await pool.end().catch(() => {});
    }
    const resolvedSsl = buildPgPoolOptions(initialOpts).ssl;
    if (!pgSsl && resolvedSsl === false && isRemotePgHost(databaseUrl) && isSslOrResetError(err)) {
      const retryPool = createPool({
        DATABASE_URL: databaseUrl,
        PG_POOL_MAX: 1,
        PG_SSL: "no-verify",
      });
      if (retryPool && typeof retryPool.on === "function") {
        retryPool.on("error", () => {});
      }
      try {
        const retryClient = await retryPool.connect();
        return { pool: retryPool, client: retryClient };
      } catch (retryErr) {
        if (retryPool && typeof retryPool.end === "function") {
          await retryPool.end().catch(() => {});
        }
        throw retryErr;
      }
    }
    throw err;
  }
}

async function runCli(
  argv = process.argv.slice(2),
  env = process.env,
  { createPool = createPostgresPool } = {}
) {
  const opts = parseCliArgs(argv, env);
  if (!opts.sqlitePath) {
    throw new Error("Missing explicit SQLite path. Pass --sqlite <path> or set ATOZ_MIGRATE_SQLITE.");
  }
  if (!opts.databaseUrl) {
    throw new Error(
      "Missing explicit PostgreSQL URL. Pass --database-url <url> or set ATOZ_MIGRATE_DATABASE_URL / DATABASE_URL."
    );
  }
  if (!opts.verifyOnly && !opts.confirm) {
    throw new Error(
      "Write mode requires explicit --confirm flag. Pass --confirm to migrate data, or use --verify-only."
    );
  }

  const absSqlite = path.resolve(opts.sqlitePath);
  if (!fs.existsSync(absSqlite)) {
    throw new Error(`SQLite source database not found: ${absSqlite}`);
  }

  // Strictly read-only on source SQLite so production/source data can never be altered
  const sqliteDb = new DatabaseSync(absSqlite, { readOnly: true });
  let snapshot;
  try {
    snapshot = readSqliteSnapshot(sqliteDb);
  } finally {
    sqliteDb.close();
  }

  const { pool, client } = await connectWithSafePool({
    createPool,
    databaseUrl: opts.databaseUrl,
    pgSsl: opts.pgSsl,
  });
  try {
    let migration = null;
    if (!opts.verifyOnly) {
      await client.query("BEGIN");
      migration = await copySnapshotToPostgres(client, snapshot, {
        includeLocations: opts.includeLocations,
      });
    }

    const report = await verifySqliteVsPostgres(client, snapshot, {
      includeLocations: opts.includeLocations,
    });

    const conflicts = migration ? migration.conflicts : [];
    const ok = report.ok && conflicts.length === 0;

    if (!opts.verifyOnly) {
      if (ok) {
        await client.query("COMMIT");
      } else {
        await client.query("ROLLBACK");
      }
    }

    const out = {
      mode: opts.verifyOnly ? "verify-only" : "migrate-and-verify",
      sqliteSource: absSqlite,
      inserted: migration
        ? {
            admins: migration.admins,
            drivers: migration.drivers,
            driver_requests: migration.driver_requests,
            driver_pin_challenges: migration.driver_pin_challenges,
            driver_locations: migration.driver_locations,
          }
        : null,
      alreadyMigrated: migration ? migration.alreadyMigrated : null,
      conflicts,
      nextAppSeq: snapshot.maxAppNum + 1,
      ...report,
      ok,
    };
    console.log(JSON.stringify(out, null, 2));
    if (!ok) {
      process.exitCode = 1;
    }
    return out;
  } catch (err) {
    if (!opts.verifyOnly) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // ignore
      }
    }
    throw err;
  } finally {
    if (client) {
      client.release();
    }
    await pool.end();
  }
}

if (require.main === module) {
  runCli().catch((err) => {
    console.error("SQLite -> PostgreSQL migration/verification failed:", err.message);
    process.exit(1);
  });
}

module.exports = {
  TABLE_COLUMN_SPECS,
  fieldValuesEqual,
  toExpectedPgAdminRow,
  toExpectedPgDriverRow,
  toExpectedPgRequestRow,
  toExpectedPgChallengeRow,
  toExpectedPgLocationRow,
  compareRowFields,
  parseCliArgs,
  readSqliteSnapshot,
  copySnapshotToPostgres,
  verifySqliteVsPostgres,
  buildPgPoolOptions,
  runCli,
};
