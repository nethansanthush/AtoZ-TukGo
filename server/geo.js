"use strict";

const EARTH_RADIUS_METERS = 6371000;

function toRadians(deg) {
  return (deg * Math.PI) / 180;
}

/**
 * Validate GPS latitude, longitude, and optional accuracy.
 * Returns { valid: true, latitude, longitude, accuracy } or { valid: false, error }.
 */
function validateCoordinates(latRaw, lngRaw, accRaw = undefined) {
  if (typeof latRaw !== "number" || !Number.isFinite(latRaw)) {
    return { valid: false, error: "Invalid latitude: must be a finite number." };
  }
  if (typeof lngRaw !== "number" || !Number.isFinite(lngRaw)) {
    return { valid: false, error: "Invalid longitude: must be a finite number." };
  }
  if (latRaw < -90 || latRaw > 90) {
    return { valid: false, error: "Invalid latitude: must be between -90 and 90." };
  }
  if (lngRaw < -180 || lngRaw > 180) {
    return { valid: false, error: "Invalid longitude: must be between -180 and 180." };
  }

  let accuracy = null;
  if (accRaw !== undefined && accRaw !== null) {
    if (typeof accRaw !== "number" || !Number.isFinite(accRaw) || accRaw < 0) {
      return { valid: false, error: "Invalid accuracy: must be a non-negative number." };
    }
    accuracy = accRaw;
  }

  return {
    valid: true,
    latitude: latRaw,
    longitude: lngRaw,
    accuracy,
  };
}

/**
 * Real Haversine great-circle distance in integer meters.
 */
function haversineMeters(lat1, lng1, lat2, lng2) {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_METERS * c);
}

module.exports = {
  validateCoordinates,
  haversineMeters,
};
