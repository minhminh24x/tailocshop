// File: backend/server/lib/cache.js
// In-memory TTL cache + session revocation / rate-tracking helpers

class MemoryCache {
  constructor() {
    this.cache = new Map();
    this.timers = new Map();
  }

  /**
   * Get cached value
   * @param {string} key
   * @returns {any|null}
   */
  get(key) {
    const item = this.cache.get(key);
    if (!item) return null;

    if (item.expiry && Date.now() > item.expiry) {
      this.del(key);
      return null;
    }

    return item.value;
  }

  /**
   * Set cached value
   * @param {string} key
   * @param {any} value
   * @param {number} ttlSeconds
   */
  set(key, value, ttlSeconds = 300) {
    if (this.timers.has(key)) {
      clearTimeout(this.timers.get(key));
    }

    const ttlMs = Math.max(1, ttlSeconds) * 1000;
    const expiry = Date.now() + ttlMs;
    this.cache.set(key, { value, expiry });

    const timer = setTimeout(() => {
      this.del(key);
    }, ttlMs);

    // Do not keep Node.js event loop / test runners alive for cache cleanup timers
    if (typeof timer.unref === 'function') {
      timer.unref();
    }

    this.timers.set(key, timer);
    return true;
  }

  /**
   * Delete cached value
   * @param {string} key
   */
  del(key) {
    this.cache.delete(key);
    if (this.timers.has(key)) {
      clearTimeout(this.timers.get(key));
      this.timers.delete(key);
    }
    return true;
  }

  /**
   * Delete all keys matching a wildcard pattern (* = any characters)
   * @param {string} pattern
   */
  delPattern(pattern) {
    const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    const regex = new RegExp(`^${escaped}$`);
    let count = 0;

    for (const key of this.cache.keys()) {
      if (regex.test(key)) {
        this.del(key);
        count++;
      }
    }

    return count;
  }

  /**
   * Check if key exists and is not expired
   * @param {string} key
   */
  has(key) {
    return this.get(key) !== null;
  }

  /**
   * Clear all cache entries and timers
   */
  flush() {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.cache.clear();
    this.timers.clear();
    return true;
  }

  /**
   * Get cache stats
   */
  stats() {
    return {
      keys: this.cache.size,
      memoryUsage: process.memoryUsage().heapUsed,
    };
  }
}

const cache = new MemoryCache();

/**
 * Cache wrapper function for async operations
 */
export const cacheWrapper = async (key, fn, ttl = 300) => {
  const cached = cache.get(key);
  if (cached !== null) {
    return cached;
  }

  const result = await fn();
  cache.set(key, result, ttl);
  return result;
};

// ======================================================
// Session / Token Revocation Helpers (in-memory single-node)
// ======================================================

const JTI_PREFIX = 'revoked_jti:';
const USER_REVOKED_PREFIX = 'revoked_user_before:';

export const revokeTokenJti = (jti, ttlSeconds = 7 * 24 * 60 * 60) => {
  if (!jti) return;
  cache.set(`${JTI_PREFIX}${jti}`, true, ttlSeconds);
};

export const isTokenJtiRevoked = (jti) => {
  if (!jti) return false;
  return cache.has(`${JTI_PREFIX}${jti}`);
};

/**
 * Invalidate all JWTs issued for userId before `now` (used on password change/reset/ban/token reuse).
 */
export const revokeUserSessionsBefore = (userId, ttlSeconds = 7 * 24 * 60 * 60) => {
  if (!userId) return;
  const revokedAtSec = Math.floor(Date.now() / 1000);
  cache.set(`${USER_REVOKED_PREFIX}${userId}`, revokedAtSec, ttlSeconds);
};

export const isUserSessionRevoked = (userId, tokenIatSec) => {
  if (!userId || !tokenIatSec) return false;
  const revokedAtSec = cache.get(`${USER_REVOKED_PREFIX}${userId}`);
  if (revokedAtSec === null) return false;
  return tokenIatSec < revokedAtSec;
};

export default cache;
