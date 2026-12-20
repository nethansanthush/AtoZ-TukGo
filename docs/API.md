# AtoZ TukGo — Backend & Live GPS API Documentation

## Overview

The AtoZ TukGo backend connects driver device GPS updates to a SQLite database and serves live, distance-sorted nearby drivers to the Customer Sri Lanka Map while strictly enforcing server-side eligibility rules.

**Core Visibility Rule:**

```
APPROVED + NOT BLOCKED + AVAILABLE (or COMING) + FRESH GPS = CUSTOMER VISIBLE
```

Customer ↔ driver communication remains **direct phone call only** (`tel:<phone>`). No private personal, payment, or administrative fields are ever returned to customers.

---

## Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `4173` | HTTP server port |
| `HOST` | `127.0.0.1` | Bind host |
| `ATOZ_DB_PATH` | `data/atoz-tukgo.sqlite` | SQLite database file path |
| `LOCATION_MAX_AGE_SECONDS` | `60` | Maximum GPS age before a driver is considered stale and hidden |
| `DEFAULT_RADIUS_METERS` | `5000` | Default customer search radius |
| `ATOZ_TOKEN_SECRET` | dev hash | HMAC-SHA256 signing secret for Bearer tokens |

---

## Authentication

Protected routes require an `Authorization: Bearer <token>` header obtained from login endpoints.
The server **never** trusts `driverId`, `approvalStatus`, `blocked`, or `paymentStatus` from the client.

### `POST /api/auth/driver/login`
Authenticates an existing registered driver using their Driver ID/NIC Number and 6-digit numeric PIN. Enforces dual failed-attempt rate limiting by client IP (proxy-aware when `ATOZ_TRUST_PROXY=1` or on Render) and per Driver Identifier (`429 Too Many Requests`).

- **Request Body**:
  ```json
  { "idNumber": "198812345678", "pin": "048291" }
  ```
- **200 Response** (Approved + Unblocked + Valid PIN; resets status to `offline`): `{ "token": "<jwt>", "driver": { ... } }`
- **400 / 401 / 403 / 429 Errors**:
  - `400`: Missing ID/NIC or invalid 6-digit PIN format (`PIN must be exactly 6 digits (0-9).`)
  - `401`: Invalid Driver ID/NIC or PIN (generic message)
  - `403`: Pending, Rejected, Blocked, or `PIN_SETUP_REQUIRED` (`"Please set your 6-digit Driver PIN to continue."` with masked phone `******8821`)
  - `429`: Too many failed attempts

### `POST /api/auth/driver/pin/challenge` & `POST /api/auth/driver/pin/setup`
Supports secure initial PIN setup and **Forgot PIN?** reset using ownership verification (SMS OTP webhook/provider when configured, or Admin-issued single-use verification code). Never returns the verification code, PIN, or `pin_hash` in responses.

- **`POST /api/auth/driver/pin/challenge`**: `{ "idNumber": "ATG-000124", "purpose": "setup" }` → `200 { "ok": true, "maskedPhone": "******8821", ... }` (`403` if pending/rejected/blocked).
- **`POST /api/auth/driver/pin/setup`**: `{ "idNumber": "ATG-000124", "verificationCode": "123456", "pin": "048291", "confirmPin": "048291" }` → stores salted `scrypt` `pin_hash`.

### `POST /api/auth/admin/login`
Authenticates an administrator using hashed credentials stored in the `admins` table.

- **Request Body**: `{ "email": "<admin-email>", "password": "<admin-password>" }`
- **200 Response**: `{ "token": "<jwt>", "role": "admin", "email": "<admin-email>" }`
- **400 / 401 Error**: Missing fields or invalid email/password.

---

## Driver Endpoints (Driver Bearer Token Required)

### `GET /api/drivers/me`
Returns the authenticated driver's full own profile, approval/blocked/payment status, and latest GPS metadata.

### `POST /api/drivers/availability`
Toggles driver availability (`GO AVAILABLE` / `GO OFFLINE`).

- **Auth**: Driver Bearer token (`401` if missing/invalid, `403` if wrong role)
- **Request Body**:
  ```json
  { "available": true }
  ```
- **Server Rules**:
  - Rejects (`403 Forbidden`) if `approval_status !== 'approved'` or `blocked === 1` when `available: true`.
  - When `available: false`, sets `availability_status = 'offline'` and clears active `latest_location_at` so the driver disappears from the customer map immediately.
- **200 Response**: `{ "ok": true, "driver": { ... } }`
- **Error Responses**: `400 Bad Request` (non-boolean `available`), `401 Unauthorized`, `403 Forbidden`, `404 Not Found`.

### `POST /api/drivers/location`
Publishes the driver's real device GPS coordinates.

- **Auth**: Driver Bearer token
- **Request Body**:
  ```json
  {
    "latitude": 6.9271,
    "longitude": 79.8612,
    "accuracy": 10
  }
  ```
- **Validation & Server Rules**:
  - `latitude` must be a finite number in `[-90, 90]`, `longitude` in `[-180, 180]`, optional `accuracy >= 0` (`400 Bad Request`).
  - Driver must be `approved`, `blocked = 0`, and `availability_status IN ('available', 'coming')` (`403 Forbidden` otherwise).
  - Updates `drivers.latest_*` and appends to `driver_locations`.
- **200 Response**:
  ```json
  {
    "ok": true,
    "driverId": "nimal",
    "latitude": 6.9271,
    "longitude": 79.8612,
    "accuracy": 10,
    "timestamp": "2026-12-18T07:15:00.000Z"
  }
  ```

---

## Customer Nearby Endpoint (Public)

### `GET /api/drivers/nearby?lat=6.9271&lng=79.8612&radius=5000`
Returns nearby drivers with fresh GPS coordinates within `radius` meters, sorted closest-first using Haversine distance.

- **Query Parameters**:
  - `lat` (required, `[-90, 90]`)
  - `lng` (required, `[-180, 180]`)
  - `radius` (optional, meters, `1..50000`, default `5000`)
- **Visibility Filters Applied Server-Side**:
  - `approval_status = 'approved'`
  - `blocked = 0`
  - `availability_status IN ('available', 'coming')`
  - `latest_location_at >= now - LOCATION_MAX_AGE_SECONDS * 1000`
  - `distanceMeters <= radius`
- **200 Response**:
  ```json
  {
    "drivers": [
      {
        "id": "nimal",
        "name": "Nimal",
        "fullName": "Nimal Perera",
        "serviceName": "Nimal Tuk Service",
        "vehicle": "Tuk",
        "model": "Bajaj RE 4S",
        "colour": "Green & Black",
        "regNo": "WP ABC-1234",
        "area": "Colombo 07",
        "rating": 4.8,
        "phone": "077 412 8821",
        "photoUrl": "assets/driver-nimal.jpg",
        "status": "available",
        "latitude": 6.9275,
        "longitude": 79.8608,
        "accuracy": 10,
        "distanceMeters": 62,
        "locationAgeSeconds": 4
      }
    ],
    "meta": {
      "customerLatitude": 6.9271,
      "customerLongitude": 79.8612,
      "radiusMeters": 5000,
      "locationMaxAgeSeconds": 60,
      "count": 1
    }
  }
  ```
- **Privacy Guarantee**: Never exposes `nic`, `password_hash`, `payment_status`, `due_date`, `block_reason`, or admin data.

---

## Driver Request / Coming To You Endpoints

### `POST /api/driver-requests`
Creates a request record for an available driver (`status: "pending"`).

### `POST /api/driver-requests/:requestId/accept`
- **Auth**: Driver Bearer token (must own request and be approved + unblocked).
- Transitions request `status` to `"COMING_TO_CUSTOMER"` and driver `availability_status` to `"coming"`.

### `POST /api/driver-requests/:requestId/complete`
- **Auth**: Driver Bearer token.
- Marks request `"completed"` and returns driver `availability_status` to `"available"`.

---

## Admin Endpoints (Admin Bearer Token Required)

- `GET /api/admin/drivers` — Lists all drivers with eligibility, payment, and live GPS freshness flags.
- `POST /api/admin/drivers/:id/approve` — Sets `approval_status = 'approved'` and keeps `availability_status = 'offline'`.
- `POST /api/admin/drivers/:id/reject` — Sets `approval_status = 'rejected'` and `availability_status = 'offline'`.
- `POST /api/admin/drivers/:id/block` — Sets `blocked = 1`, forces `availability_status = 'offline'`, and clears active `latest_location_at`.
- `POST /api/admin/drivers/:id/unblock` — Clears `blocked = 0` and strictly sets `availability_status = 'offline'` (driver must manually press `GO AVAILABLE`).
- `POST /api/admin/drivers/:id/payment` — Updates `payment_status` (`paid` | `due` | `overdue`) and `due_date`.
- `POST /api/admin/drivers/:id/reset-pin` — Invalidates the driver's existing PIN (`pin_hash = NULL`) and, if approved and unblocked, generates a single-use 6-digit setup/reset verification code (Admin never sees or chooses the driver's new PIN).
