-- AtoZ TukGo Relational Schema (PostgreSQL — Phase 1 Preparation)
-- Preserves 100% compatibility with SQLite domain semantics and API DTOs.

CREATE SEQUENCE IF NOT EXISTS driver_app_id_seq START WITH 126;

CREATE TABLE IF NOT EXISTS admins (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_admins_email_lower
  ON admins (LOWER(email));

CREATE TABLE IF NOT EXISTS drivers (
  id TEXT PRIMARY KEY,
  app_id TEXT UNIQUE NOT NULL,
  app_id_norm TEXT UNIQUE NOT NULL,
  first_name TEXT NOT NULL,
  name TEXT NOT NULL,
  service_name TEXT NOT NULL,
  phone TEXT UNIQUE NOT NULL,
  phone_norm TEXT UNIQUE NOT NULL,
  whatsapp TEXT,
  nic TEXT,
  nic_norm TEXT,
  password_hash TEXT NOT NULL,
  pin_hash TEXT,
  pin_updated_at BIGINT,
  vehicle_type TEXT NOT NULL DEFAULT 'three_wheel',
  reg_no TEXT NOT NULL,
  reg_no_norm TEXT NOT NULL,
  model TEXT NOT NULL,
  colour TEXT NOT NULL,
  area TEXT NOT NULL,
  province TEXT,
  district TEXT,
  ds_division TEXT,
  town TEXT,
  rating DOUBLE PRECISION NOT NULL DEFAULT 4.8,
  photo_url TEXT NOT NULL,
  approval_status TEXT NOT NULL CHECK(approval_status IN ('pending', 'approved', 'rejected')),
  availability_status TEXT NOT NULL CHECK(availability_status IN ('offline', 'available', 'coming')),
  blocked BOOLEAN NOT NULL DEFAULT FALSE,
  block_reason TEXT NOT NULL DEFAULT '',
  blocked_date TEXT NOT NULL DEFAULT '',
  payment_status TEXT NOT NULL DEFAULT 'paid' CHECK(payment_status IN ('paid', 'due', 'overdue')),
  due_date TEXT NOT NULL DEFAULT '',
  latest_latitude DOUBLE PRECISION,
  latest_longitude DOUBLE PRECISION,
  latest_accuracy DOUBLE PRECISION,
  latest_location_at BIGINT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_drivers_nic_norm
  ON drivers (nic_norm);

CREATE INDEX IF NOT EXISTS idx_drivers_reg_no_norm
  ON drivers (reg_no_norm);

CREATE INDEX IF NOT EXISTS idx_drivers_approval_status
  ON drivers (approval_status);

CREATE INDEX IF NOT EXISTS idx_drivers_blocked
  ON drivers (blocked);

CREATE INDEX IF NOT EXISTS idx_drivers_availability_status
  ON drivers (availability_status);

CREATE INDEX IF NOT EXISTS idx_drivers_visibility
  ON drivers (approval_status, blocked, availability_status, latest_location_at);

CREATE INDEX IF NOT EXISTS idx_drivers_vehicle_type
  ON drivers (vehicle_type);

CREATE INDEX IF NOT EXISTS idx_drivers_created_at_desc
  ON drivers (created_at DESC);

CREATE TABLE IF NOT EXISTS driver_locations (
  id BIGSERIAL PRIMARY KEY,
  driver_id TEXT NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  accuracy DOUBLE PRECISION,
  recorded_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_driver_locations_driver_time
  ON driver_locations (driver_id, recorded_at DESC);

CREATE TABLE IF NOT EXISTS driver_requests (
  id TEXT PRIMARY KEY,
  driver_id TEXT NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
  customer_latitude DOUBLE PRECISION,
  customer_longitude DOUBLE PRECISION,
  status TEXT NOT NULL CHECK(status IN ('pending', 'COMING_TO_CUSTOMER', 'completed', 'cancelled')),
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_driver_requests_driver_time
  ON driver_requests (driver_id, created_at DESC);

CREATE TABLE IF NOT EXISTS driver_pin_challenges (
  id TEXT PRIMARY KEY,
  driver_id TEXT NOT NULL REFERENCES drivers(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT 'setup' CHECK(purpose IN ('setup', 'reset', 'admin_reset')),
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at BIGINT NOT NULL,
  used_at BIGINT,
  created_at BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pin_challenges_driver_time
  ON driver_pin_challenges (driver_id, created_at DESC);
