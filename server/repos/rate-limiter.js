"use strict";

/**
 * In-memory rate limiter preserving exact sliding-window and exponential backoff
 * behavior used on Driver Login and PIN verification endpoints.
 * Future Phase 2+ Redis adapter will implement this same async-compatible interface.
 */
function createInMemoryRateLimiter({
  loginWindowMs = 60000,
  loginMaxAttempts = 15,
  idLockoutMs = 15 * 60 * 1000,
  idMaxAttempts = 5,
} = {}) {
  const driverIpFailures = new Map();
  const driverIdFailures = new Map();

  return {
    driverName: "memory",

    async isIpRateLimited(ip, now) {
      const list = driverIpFailures.get(ip);
      if (!list) return false;
      const recent = list.filter((ts) => now - ts < loginWindowMs);
      if (recent.length) driverIpFailures.set(ip, recent);
      else driverIpFailures.delete(ip);
      return recent.length >= loginMaxAttempts;
    },

    async isIdentifierLockedOut(normId, now) {
      if (!normId) return { locked: false, retryAfterSeconds: 0 };
      const entry = driverIdFailures.get(normId);
      if (!entry) return { locked: false, retryAfterSeconds: 0 };

      if (entry.lockedUntil && now < entry.lockedUntil) {
        return {
          locked: true,
          retryAfterSeconds: Math.max(1, Math.ceil((entry.lockedUntil - now) / 1000)),
        };
      }

      const recent = entry.timestamps.filter((ts) => now - ts < idLockoutMs);
      if (!recent.length) {
        driverIdFailures.delete(normId);
        return { locked: false, retryAfterSeconds: 0 };
      }
      entry.timestamps = recent;
      return { locked: false, retryAfterSeconds: 0 };
    },

    async recordAuthFailure(ip, normId, now) {
      const ipList = (driverIpFailures.get(ip) || []).filter((ts) => now - ts < loginWindowMs);
      ipList.push(now);
      driverIpFailures.set(ip, ipList);

      if (normId) {
        const entry = driverIdFailures.get(normId) || {
          timestamps: [],
          lockedUntil: 0,
          lockCount: 0,
        };
        const recent = entry.timestamps.filter((ts) => now - ts < idLockoutMs);
        recent.push(now);
        entry.timestamps = recent;
        if (recent.length >= idMaxAttempts) {
          entry.lockCount = Math.min(entry.lockCount + 1, 5);
          const cooldownMs = Math.min(idLockoutMs, 60000 * Math.pow(2, entry.lockCount - 1));
          entry.lockedUntil = now + cooldownMs;
          entry.timestamps = [];
        }
        driverIdFailures.set(normId, entry);
      }
    },

    async clearAuthFailures(ip, ...keys) {
      driverIpFailures.delete(ip);
      for (const k of keys) {
        if (k) driverIdFailures.delete(k);
      }
    },
  };
}

module.exports = {
  createInMemoryRateLimiter,
};
