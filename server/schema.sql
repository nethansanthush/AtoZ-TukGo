-- AtoZ TukGo Relational Schema (SQLite)
-- Safe additive schema: never drops or overwrites existing driver rows.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS admins (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS drivers (
  id TEXT PRIMARY KEY,
  app_id TEXT UNIQUE NOT NULL,
  first_name TEXT NOT NULL,
  name TEXT NOT NULL,
  service_name TEXT NOT NULL,
  phone TEXT UNIQUE NOT NULL,
  whatsapp TEXT,
  nic TEXT,
  password_hash TEXT NOT NULL,
  pin_hash TEXT,
  pin_updated_at INTEGER,
  vehicle_type TEXT NOT NULL DEFAULT 'three_wheel',
  reg_no TEXT NOT NULL,
  model TEXT NOT NULL,
  colour TEXT NOT NULL,
  area TEXT NOT NULL,
  province TEXT,
  district TEXT,
  ds_division TEXT,
  town TEXT,
  rating REAL NOT NULL DEFAULT 4.8,
  photo_url TEXT NOT NULL,
  approval_status TEXT NOT NULL CHECK(approval_status IN ('pending', 'approved', 'rejected')),
  availability_status TEXT NOT NULL CHECK(availability_status IN ('offline', 'available', 'coming')),
  blocked INTEGER NOT NULL DEFAULT 0,
  block_reason TEXT NOT NULL DEFAULT '',
  blocked_date TEXT NOT NULL DEFAULT '',
  payment_status TEXT NOT NULL DEFAULT 'paid' CHECK(payment_status IN ('paid', 'due', 'overdue')),
  due_date TEXT NOT NULL DEFAULT '',
  latest_latitude REAL,
  latest_longitude REAL,
  latest_accuracy REAL,
  latest_location_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS driver_locations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  driver_id TEXT NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
  latitude REAL NOT NULL,
  longitude REAL NOT NULL,
  accuracy REAL,
  recorded_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_driver_locations_driver_time
  ON driver_locations(driver_id, recorded_at DESC);

CREATE TABLE IF NOT EXISTS driver_requests (
  id TEXT PRIMARY KEY,
  driver_id TEXT NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
  customer_latitude REAL,
  customer_longitude REAL,
  status TEXT NOT NULL CHECK(status IN ('pending', 'COMING_TO_CUSTOMER', 'completed', 'cancelled')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_drivers_visibility
  ON drivers(approval_status, blocked, availability_status, latest_location_at);

CREATE INDEX IF NOT EXISTS idx_drivers_vehicle_type
  ON drivers(vehicle_type);

CREATE TABLE IF NOT EXISTS driver_pin_challenges (
  id TEXT PRIMARY KEY,
  driver_id TEXT NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT 'setup' CHECK(purpose IN ('setup', 'reset', 'admin_reset')),
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL,
  used_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pin_challenges_driver_time
  ON driver_pin_challenges(driver_id, created_at DESC);
