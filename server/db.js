"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { hashPassword } = require("./auth");
const { assertSupportedDbDriver } = require("./repos");

const SCHEMA_PATH = path.join(__dirname, "schema.sql");

function ensureColumn(db, tableName, columnName, columnDef) {
  const cols = db.prepare(`PRAGMA table_info(${tableName})`).all();
  const exists = cols.some((c) => c.name === columnName);
  if (!exists) {
    db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnDef}`);
  }
}

function getSeedDrivers(now) {
  const defaultPasswordHash = hashPassword("TukGo2026!");
  return [
    {
      id: "nimal",
      app_id: "ATG-000124",
      first_name: "Nimal",
      name: "Nimal Perera",
      service_name: "Nimal Tuk Service",
      phone: "077 412 8821",
      whatsapp: "077 412 8821",
      nic: "198812345678",
      password_hash: defaultPasswordHash,
      pin_hash: null,
      pin_updated_at: null,
      vehicle_type: "Tuk",
      reg_no: "WP ABC-1234",
      model: "Bajaj RE 4S",
      colour: "Green & Black",
      area: "Colombo 07",
      rating: 4.8,
      photo_url: "assets/driver-nimal.jpg",
      approval_status: "approved",
      availability_status: "offline",
      blocked: 0,
      block_reason: "",
      blocked_date: "",
      payment_status: "paid",
      due_date: "25 December 2026",
      latest_latitude: null,
      latest_longitude: null,
      latest_accuracy: null,
      latest_location_at: null,
      created_at: now,
      updated_at: now,
    },
    {
      id: "sunil",
      app_id: "ATG-000119",
      first_name: "Sunil",
      name: "Sunil Fernando",
      service_name: "Sunil Tuk Service",
      phone: "071 835 2204",
      whatsapp: "071 835 2204",
      nic: "199104512389",
      password_hash: defaultPasswordHash,
      pin_hash: null,
      pin_updated_at: null,
      vehicle_type: "Tuk",
      reg_no: "WP XYZ-5678",
      model: "Piaggio Ape",
      colour: "Green & Yellow",
      area: "Colombo 03",
      rating: 4.7,
      photo_url: "assets/driver-nimal.jpg",
      approval_status: "approved",
      availability_status: "offline",
      blocked: 0,
      block_reason: "",
      blocked_date: "",
      payment_status: "overdue",
      due_date: "10 December 2026",
      latest_latitude: null,
      latest_longitude: null,
      latest_accuracy: null,
      latest_location_at: null,
      created_at: now,
      updated_at: now,
    },
    {
      id: "kasun",
      app_id: "ATG-000112",
      first_name: "Kasun",
      name: "Kasun Silva",
      service_name: "Kasun Tuk Service",
      phone: "076 290 4419",
      whatsapp: "076 290 4419",
      nic: "199308745120",
      password_hash: defaultPasswordHash,
      pin_hash: null,
      pin_updated_at: null,
      vehicle_type: "Tuk",
      reg_no: "WP BQK-7710",
      model: "Bajaj RE 4S",
      colour: "Blue & Black",
      area: "Colombo 05",
      rating: 4.9,
      photo_url: "assets/driver-nimal.jpg",
      approval_status: "approved",
      availability_status: "offline",
      blocked: 0,
      block_reason: "",
      blocked_date: "",
      payment_status: "due",
      due_date: "22 December 2026",
      latest_latitude: null,
      latest_longitude: null,
      latest_accuracy: null,
      latest_location_at: null,
      created_at: now,
      updated_at: now,
    },
    {
      id: "amal",
      app_id: "ATG-000108",
      first_name: "Amal",
      name: "Amal Jayawardena",
      service_name: "Amal Tuk Service",
      phone: "075 618 3302",
      whatsapp: "075 618 3302",
      nic: "198611234509",
      password_hash: defaultPasswordHash,
      pin_hash: null,
      pin_updated_at: null,
      vehicle_type: "Tuk",
      reg_no: "WP CAE-4420",
      model: "TVS King",
      colour: "Red & Black",
      area: "Colombo 08",
      rating: 4.6,
      photo_url: "assets/driver-nimal.jpg",
      approval_status: "approved",
      availability_status: "offline",
      blocked: 0,
      block_reason: "",
      blocked_date: "",
      payment_status: "paid",
      due_date: "25 December 2026",
      latest_latitude: null,
      latest_longitude: null,
      latest_accuracy: null,
      latest_location_at: null,
      created_at: now,
      updated_at: now,
    },
    {
      id: "kavinda",
      app_id: "ATG-000125",
      first_name: "Kavinda",
      name: "Kavinda Perera",
      service_name: "Kavinda Tuk Service",
      phone: "077 908 1123",
      whatsapp: "077 908 1123",
      nic: "199502348712",
      password_hash: defaultPasswordHash,
      pin_hash: null,
      pin_updated_at: null,
      vehicle_type: "Tuk",
      reg_no: "WP CBE-8812",
      model: "Bajaj RE 4S",
      colour: "Yellow & Black",
      area: "Colombo 06",
      rating: 4.8,
      photo_url: "assets/driver-nimal.jpg",
      approval_status: "pending",
      availability_status: "offline",
      blocked: 0,
      block_reason: "",
      blocked_date: "",
      payment_status: "paid",
      due_date: "25 December 2026",
      latest_latitude: null,
      latest_longitude: null,
      latest_accuracy: null,
      latest_location_at: null,
      created_at: now,
      updated_at: now,
    },
    {
      id: "saman",
      app_id: "ATG-000094",
      first_name: "Saman",
      name: "Saman Kumara",
      service_name: "Saman Tuk Service",
      phone: "071 344 7765",
      whatsapp: "071 344 7765",
      nic: "198501239845",
      password_hash: defaultPasswordHash,
      pin_hash: null,
      pin_updated_at: null,
      vehicle_type: "Tuk",
      reg_no: "WP AAZ-3104",
      model: "Piaggio Ape",
      colour: "Black",
      area: "Colombo 10",
      rating: 4.5,
      photo_url: "assets/driver-nimal.jpg",
      approval_status: "approved",
      availability_status: "offline",
      blocked: 1,
      block_reason: "Payment overdue",
      blocked_date: "16 December 2026",
      payment_status: "overdue",
      due_date: "05 December 2026",
      latest_latitude: null,
      latest_longitude: null,
      latest_accuracy: null,
      latest_location_at: null,
      created_at: now,
      updated_at: now,
    },
  ];
}

function seedIfEmpty(db) {
  const row = db.prepare("SELECT COUNT(*) AS count FROM drivers").get();
  if (row && row.count > 0) return;

  const insert = db.prepare(`
    INSERT INTO drivers (
      id, app_id, first_name, name, service_name, phone, whatsapp, nic, password_hash,
      pin_hash, pin_updated_at,
      vehicle_type, reg_no, model, colour, area, rating, photo_url,
      approval_status, availability_status, blocked, block_reason, blocked_date,
      payment_status, due_date, latest_latitude, latest_longitude, latest_accuracy,
      latest_location_at, created_at, updated_at
    ) VALUES (
      @id, @app_id, @first_name, @name, @service_name, @phone, @whatsapp, @nic, @password_hash,
      @pin_hash, @pin_updated_at,
      @vehicle_type, @reg_no, @model, @colour, @area, @rating, @photo_url,
      @approval_status, @availability_status, @blocked, @block_reason, @blocked_date,
      @payment_status, @due_date, @latest_latitude, @latest_longitude, @latest_accuracy,
      @latest_location_at, @created_at, @updated_at
    )
  `);

  const now = Date.now();
  for (const driver of getSeedDrivers(now)) {
    insert.run(driver);
  }
}

// Salted scrypt hash for configured admin account (no plain-text password stored)
const ADMIN_EMAIL = "nilan1616@gmail.com";
const ADMIN_PASSWORD_HASH =
  "7f53cfa737e7050ad6d447e2b094b99d:29d08bea6b9cdf4278e6698d4aefd468ad57a544bde6fb6c1ba48736de063834cf676a828548ccd3fa0c5d93b02015f0137d2b767e268f8967f983331f9fe369";

function ensureAdminAccount(db) {
  const now = Date.now();
  db.prepare(`
    INSERT INTO admins (id, email, password_hash, created_at, updated_at)
    VALUES ('admin-primary', ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      email = excluded.email,
      password_hash = excluded.password_hash,
      updated_at = excluded.updated_at
  `).run(ADMIN_EMAIL, ADMIN_PASSWORD_HASH, now, now);
}

function openDatabase(dbPath) {
  assertSupportedDbDriver(process.env.ATOZ_DB_DRIVER);
  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  const schemaSql = fs.readFileSync(SCHEMA_PATH, "utf8");
  db.exec(schemaSql);

  // Additive migration safety if an existing SQLite DB existed without GPS, PIN, or structured location columns
  ensureColumn(db, "drivers", "vehicle_type", "TEXT NOT NULL DEFAULT 'three_wheel'");
  ensureColumn(db, "drivers", "latest_latitude", "REAL");
  ensureColumn(db, "drivers", "latest_longitude", "REAL");
  ensureColumn(db, "drivers", "latest_accuracy", "REAL");
  ensureColumn(db, "drivers", "latest_location_at", "INTEGER");
  ensureColumn(db, "drivers", "pin_hash", "TEXT");
  ensureColumn(db, "drivers", "pin_updated_at", "INTEGER");
  ensureColumn(db, "drivers", "province", "TEXT");
  ensureColumn(db, "drivers", "district", "TEXT");
  ensureColumn(db, "drivers", "ds_division", "TEXT");
  ensureColumn(db, "drivers", "town", "TEXT");

  ensureAdminAccount(db);
  if (process.env.ATOZ_SEED_DEMO === "1") {
    seedIfEmpty(db);
  }
  return db;
}

module.exports = {
  openDatabase,
  ADMIN_EMAIL,
  ADMIN_PASSWORD_HASH,
};
