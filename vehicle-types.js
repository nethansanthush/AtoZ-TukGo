/* ==========================================================================
   AtoZ TukGo — Canonical Vehicle Types Registry & Backward-Compatible Helpers
   Shared by backend (require) and frontend (window.AtoZVehicleTypes).
   ========================================================================== */

(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.AtoZVehicleTypes = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const VEHICLE_TYPES = Object.freeze([
    Object.freeze({
      value: "three_wheel",
      icon: "🛺",
      i18nKey: "vehicle.three_wheel",
      defaultLabel: "Three Wheel / Tuk",
      serviceSuffix: "Tuk Service",
    }),
    Object.freeze({
      value: "bike",
      icon: "🏍️",
      i18nKey: "vehicle.bike",
      defaultLabel: "Bike / Motorcycle",
      serviceSuffix: "Bike Service",
    }),
    Object.freeze({
      value: "car",
      icon: "🚗",
      i18nKey: "vehicle.car",
      defaultLabel: "Car",
      serviceSuffix: "Car Service",
    }),
    Object.freeze({
      value: "van",
      icon: "🚐",
      i18nKey: "vehicle.van",
      defaultLabel: "Van",
      serviceSuffix: "Van Service",
    }),
    Object.freeze({
      value: "lorry",
      icon: "🚚",
      i18nKey: "vehicle.lorry",
      defaultLabel: "Transport Lorry",
      serviceSuffix: "Lorry Service",
    }),
  ]);

  const BY_VALUE = new Map(VEHICLE_TYPES.map((item) => [item.value, item]));

  const LEGACY_THREE_WHEEL_VALUES = new Set([
    "",
    "tuk",
    "tuk / three-wheeler",
    "three-wheeler",
    "three wheeler",
    "three wheel",
    "three wheel / tuk",
    "three_wheel",
  ]);

  function isValidVehicleType(raw) {
    return typeof raw === "string" && BY_VALUE.has(raw.trim());
  }

  function parseStrictVehicleType(raw) {
    if (typeof raw !== "string") return null;
    const trimmed = raw.trim();
    return BY_VALUE.has(trimmed) ? trimmed : null;
  }

  function parseNearbyVehicleFilter(raw) {
    if (raw === null || raw === undefined) return "";
    if (typeof raw !== "string") return null;
    const trimmed = raw.trim();
    if (!trimmed || trimmed === "all") return "";
    return BY_VALUE.has(trimmed) ? trimmed : null;
  }

  function normalizeStoredVehicleType(raw) {
    if (raw === null || raw === undefined) return "three_wheel";
    const str = String(raw).trim();
    if (BY_VALUE.has(str)) return str;
    const lower = str.toLowerCase();
    if (BY_VALUE.has(lower)) return lower;
    if (LEGACY_THREE_WHEEL_VALUES.has(lower)) return "three_wheel";
    return "three_wheel";
  }

  function getVehicleMeta(raw) {
    const normalized = normalizeStoredVehicleType(raw);
    return BY_VALUE.get(normalized) || VEHICLE_TYPES[0];
  }

  function getVehicleIcon(raw) {
    return getVehicleMeta(raw).icon;
  }

  function getVehicleLabel(raw, tFn) {
    const meta = getVehicleMeta(raw);
    if (typeof tFn === "function") {
      const translated = tFn(meta.i18nKey);
      if (translated && translated !== meta.i18nKey) {
        return translated;
      }
    }
    return meta.defaultLabel;
  }

  function formatVehicleDisplay(raw, tFn) {
    const meta = getVehicleMeta(raw);
    return `${meta.icon} ${getVehicleLabel(meta.value, tFn)}`;
  }

  return {
    VEHICLE_TYPES,
    isValidVehicleType,
    parseStrictVehicleType,
    parseNearbyVehicleFilter,
    normalizeStoredVehicleType,
    getVehicleMeta,
    getVehicleIcon,
    getVehicleLabel,
    formatVehicleDisplay,
  };
});
